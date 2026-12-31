import { createHash, createHmac } from "node:crypto";

import {
  and,
  eq,
  isNotNull,
  isNull,
  lt,
  lte,
  notInArray,
  or,
  sql,
} from "drizzle-orm";

import { env } from "~/env";
import { RETENTION_DAYS, retentionMs } from "~/lib/retention";
import { RULE_META } from "~/lib/rules";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import {
  findings,
  rateLimits,
  reclaimActions,
  reclaimPolicyRuns,
  seenSignins,
} from "~/server/db/schema";
import { cancelPendingWithoutReclaim } from "~/server/reclaim/planEnded";
import {
  cancelOpenRequests,
  REQUEST_TTL_DAYS,
} from "~/server/reclaim/requests";
import type { WasteRuleId } from "~/server/types";

/**
 * Personal-data keys a finding's detail can carry (engine.ts userDetail, the
 * SaaS and Adobe analyzers). Licenses, dates and amounts stay: without a name
 * they no longer identify the person.
 */
export const PERSON_DETAIL_KEYS = [
  "upn",
  "personSeatKeys",
  "personSeatOwner",
  "displayName",
  "email",
  "mail",
  "name",
] as const;

/** Prefix of a dedupe key replaced by its hash (see pseudonymisedDedupeKey). */
export const PSEUDONYMISED_KEY_PREFIX = "pseudonymised:";

/**
 * The stored form of a dedupe key that embeds an email address, once its
 * finding was pseudonymised: the SHA-256 of the key. Keys without an address
 * (Microsoft findings carry the Graph object ID) are kept as they are. Must
 * match the SQL in pseudonymiseResolvedFindings; the sync uses it to reopen a
 * pseudonymised finding when the same seat shows up again.
 */
export const pseudonymisedDedupeKey = (key: string): string =>
  key.includes("@")
    ? PSEUDONYMISED_KEY_PREFIX +
      createHash("sha256").update(key, "utf8").digest("hex")
    : key;

/** A version change makes prior HMACs impossible to match against live seats. */
export const savingsSubjectVersion = () =>
  createHash("sha256")
    .update("savings-ledger-subject-version:")
    .update(env.AUTH_SECRET ?? "")
    .digest("hex")
    .slice(0, 16);

/** Pseudonymous, non-reversible identifier scoped to a workspace and identity type. */
export const savingsSubjectKey = (
  tenantId: string,
  scope: string,
  identity: string,
): string => {
  const data = JSON.stringify(["savings-ledger", tenantId, scope, identity]);
  const secret = env.AUTH_SECRET;
  const digest = (secret ? createHmac("sha256", secret) : createHash("sha256"))
    .update(data, "utf8")
    .digest("hex");
  return `${savingsSubjectVersion()}:${digest}`;
};

const hashedKeySql = sql`case when position('@' in ${findings.dedupeKey}) > 0 then '${sql.raw(PSEUDONYMISED_KEY_PREFIX)}' || encode(sha256(convert_to(${findings.dedupeKey}, 'UTF8')), 'hex') else ${findings.dedupeKey} end`;

const personKeysArray = sql.raw(
  `array[${PERSON_DETAIL_KEYS.map((k) => `'${k}'`).join(",")}]::text[]`,
);

/** Deletes sign-in tracking rows of identities not seen within the period. */
// System scope: purge stale global sign-in statistics.
export const purgeSeenSignins = async (now = new Date()): Promise<number> => {
  const cutoff = new Date(
    now.getTime() - retentionMs(RETENTION_DAYS.seenSignins),
  );
  const rows = await db
    .delete(seenSignins)
    .where(lt(seenSignins.lastSeenAt, cutoff))
    .returning({ oid: seenSignins.oid });
  return rows.length;
};

/** Deletes rate-limit rows whose window has ended. */
// System scope: purge expired global rate-limit buckets.
export const purgeRateLimits = async (now = new Date()): Promise<number> => {
  const rows = await db
    .delete(rateLimits)
    .where(lte(rateLimits.resetAt, now))
    .returning({ key: rateLimits.key });
  return rows.length;
};

/**
 * Pseudonymises person-level findings resolved longer ago than the period:
 * the title becomes the rule's category label, name and UPN keys leave the
 * detail, and a dedupe key that embeds an email address (SaaS and Adobe
 * seats) is replaced by its SHA-256 hash. A finding that recurs is matched
 * on that hash (or on the Graph object ID, which stays) and reopens the same
 * row with its plain key and title restored. Aggregate findings carry no
 * person data and are left alone. Idempotent through the `pseudonymised` flag.
 */
// System scope: bulk retention across resolved findings in all workspaces.
export const pseudonymiseResolvedFindings = async (
  now = new Date(),
): Promise<number> => {
  const cutoff = new Date(
    now.getTime() - retentionMs(RETENTION_DAYS.resolvedFindingPersonData),
  );
  let total = 0;
  for (const [rule, meta] of Object.entries(RULE_META) as [
    WasteRuleId,
    { label: string },
  ][]) {
    const rows = await db
      .update(findings)
      .set({
        title: meta.label,
        // CSV identifiers contain a UPN. Hashed dedupe keys still allow recurrence.
        graphUserId: sql`case when ${findings.graphUserId} like 'csv:%' then null else ${findings.graphUserId} end`,
        detail: sql`(${findings.detail} - ${personKeysArray}) || '{"pseudonymised":true}'::jsonb`,
        // A row that another row's hashed key would collide with keeps a
        // distinct, still non-identifying key: the hash plus its own id. The
        // sync never reopens it; the row holding the plain hash stays the
        // one it matches.
        dedupeKey: sql`case when exists (select 1 from ${findings} as other where other.tenant_id = ${findings.tenantId} and other.id <> ${findings.id} and other.dedupe_key = ${hashedKeySql}) then ${hashedKeySql} || ':' || ${findings.id}::text else ${hashedKeySql} end`,
      })
      .where(
        and(
          eq(findings.rule, rule),
          eq(findings.status, "resolved"),
          lt(findings.resolvedAt, cutoff),
          sql`(${findings.graphUserId} is not null or ${findings.detail} ?| ${personKeysArray} or position('@' in ${findings.dedupeKey}) > 0)`,
          // Also repair rows processed before CSV identifiers were cleared.
          sql`(coalesce((${findings.detail} ->> 'pseudonymised')::boolean, false) = false or ${findings.graphUserId} like 'csv:%')`,
        ),
      )
      .returning({ id: findings.id });
    total += rows.length;
  }
  return total;
};

/**
 * Clears the free-text workflow note and the ticket link of every finding
 * resolved longer ago than the period, aggregate findings and values added
 * after an earlier pseudonymisation included: a note may name anyone, and a
 * ticket URL can carry an address in its path or query.
 */
// System scope: bulk retention across resolved findings in all workspaces.
export const clearResolvedFindingNotes = async (
  now = new Date(),
): Promise<number> => {
  const cutoff = new Date(
    now.getTime() - retentionMs(RETENTION_DAYS.resolvedFindingPersonData),
  );
  const rows = await db
    .update(findings)
    .set({ workflowNote: null, ticketUrl: null })
    .where(
      and(
        eq(findings.status, "resolved"),
        lt(findings.resolvedAt, cutoff),
        or(isNotNull(findings.workflowNote), isNotNull(findings.ticketUrl)),
      ),
    )
    .returning({ id: findings.id });
  return rows.length;
};

/** Marks an object id replaced by its keyed hash. */
export const RECLAIM_HASH_PREFIX = "hash:";

/**
 * Replaces the Entra object id of settled reclaim actions with a keyed,
 * one-way hash once nothing can need the real id again: a cancelled,
 * skipped, failed or restored action at once, a removal once its 14-day
 * undo window has closed. Licenses and amounts stay, so the history still
 * adds up; the user can no longer be looked up from it.
 */
export const hashSettledReclaimUsers = async (
  now = new Date(),
): Promise<number> => {
  // System scope: identify expired reclaim records before applying tenant-scoped updates.
  const rows = await db
    .select({
      id: reclaimActions.id,
      tenantId: reclaimActions.tenantId,
      graphUserId: reclaimActions.graphUserId,
    })
    .from(reclaimActions)
    .where(
      and(
        notInArray(reclaimActions.status, ["queued", "removing", "restoring"]),
        sql`${reclaimActions.graphUserId} not like ${`${RECLAIM_HASH_PREFIX}%`}`,
        or(
          isNull(reclaimActions.undoUntil),
          lt(reclaimActions.undoUntil, now),
          notInArray(reclaimActions.status, ["removed"]),
        ),
      ),
    );
  for (const row of rows)
    await withTenant(db, row.tenantId, (session) =>
      session
        .update(reclaimActions)
        .set({
          graphUserId: `${RECLAIM_HASH_PREFIX}${savingsSubjectKey(row.tenantId, "reclaim", row.graphUserId)}`,
        })
        .where(
          and(
            eq(reclaimActions.id, row.id),
            eq(reclaimActions.graphUserId, row.graphUserId),
          ),
        ),
    );
  return rows.length;
};

/**
 * Ends reclaim requests that were neither approved and run nor stopped
 * within their time to live, so old approvals never run against today's
 * licenses.
 */
// System scope: expire over-age requests in one sweep across workspaces.
export const settleReclaimRequests = (now = new Date()): Promise<number> =>
  cancelOpenRequests(
    null,
    new Date(now.getTime() - REQUEST_TTL_DAYS * 86_400_000),
  );

/** Keep the run totals and drop user-level previews after the request window. */
export async function clearReclaimPolicyPreviews(now = new Date()) {
  const rows = await db
    .update(reclaimPolicyRuns)
    .set({ preview: [] })
    .where(
      and(
        lt(
          reclaimPolicyRuns.finishedAt,
          new Date(now.getTime() - REQUEST_TTL_DAYS * 86_400_000),
        ),
        sql`${reclaimPolicyRuns.preview} <> '[]'::jsonb`,
      ),
    )
    .returning({ id: reclaimPolicyRuns.id });
  return rows.length;
}

export type RetentionResult = {
  seenSignins: number;
  rateLimits: number;
  findingsPseudonymised: number;
  findingNotesCleared: number;
  reclaimRequestsExpired: number;
  /** Pending requests of workspaces whose plan no longer includes reclaim. */
  reclaimRequestsPlanEnded: number;
  reclaimUsersHashed: number;
  reclaimPolicyPreviewsCleared: number;
};

export const runRetention = async (
  now = new Date(),
): Promise<RetentionResult> => ({
  seenSignins: await purgeSeenSignins(now),
  rateLimits: await purgeRateLimits(now),
  findingsPseudonymised: await pseudonymiseResolvedFindings(now),
  findingNotesCleared: await clearResolvedFindingNotes(now),
  reclaimRequestsExpired: await settleReclaimRequests(now),
  reclaimRequestsPlanEnded: await cancelPendingWithoutReclaim(now),
  reclaimUsersHashed: await hashSettledReclaimUsers(now),
  reclaimPolicyPreviewsCleared: await clearReclaimPolicyPreviews(now),
});
