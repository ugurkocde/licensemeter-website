import { createHash, createHmac } from "node:crypto";

import { and, eq, isNotNull, lt, lte, notInArray, or, sql } from "drizzle-orm";

import { env } from "~/env";
import { RETENTION_DAYS, retentionMs } from "~/lib/retention";
import { RULE_META } from "~/lib/rules";
import { db } from "~/server/db";
import {
  findings,
  rateLimits,
  reclaimActions,
  reclaimBatches,
  seenSignins,
} from "~/server/db/schema";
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
          sql`coalesce((${findings.detail} ->> 'pseudonymised')::boolean, false) = false`,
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

/**
 * Removes names and user principal names from reclaim actions that are
 * settled, the same period after they settled as for resolved findings: a
 * cancelled, rejected, failed or skipped action from its creation, a removal
 * once its undo window closed, an undo from when it ran. The Graph object id
 * and the licenses stay, so the history still adds up.
 */
export const clearSettledReclaimNames = async (
  now = new Date(),
): Promise<number> => {
  const cutoff = new Date(
    now.getTime() - retentionMs(RETENTION_DAYS.resolvedFindingPersonData),
  );
  const rows = await db
    .update(reclaimActions)
    .set({ upn: null, displayName: null })
    .where(
      and(
        notInArray(reclaimActions.status, ["queued", "removing", "restoring"]),
        or(
          isNotNull(reclaimActions.upn),
          isNotNull(reclaimActions.displayName),
        ),
        sql`coalesce(${reclaimActions.undoneAt}, ${reclaimActions.undoUntil}, ${reclaimActions.createdAt}) < ${cutoff.toISOString()}::timestamptz`,
      ),
    )
    .returning({ id: reclaimActions.id });
  return rows.length;
};

/**
 * Ends reclaim requests that were neither approved and run nor stopped
 * within their time to live, so old approvals never run against today's
 * licenses, and clears the free-text notes of requests settled longer ago
 * than the person-data period.
 */
export const settleReclaimRequests = async (
  now = new Date(),
): Promise<number> => {
  const expired = await cancelOpenRequests(
    null,
    `Expired after ${REQUEST_TTL_DAYS} days without running.`,
    new Date(now.getTime() - REQUEST_TTL_DAYS * 86_400_000),
  );
  const cutoff = new Date(
    now.getTime() - retentionMs(RETENTION_DAYS.resolvedFindingPersonData),
  );
  await db
    .update(reclaimBatches)
    .set({ note: null, decisionNote: null })
    .where(
      and(
        notInArray(reclaimBatches.status, [
          "pending_approval",
          "approved",
          "running",
        ]),
        or(
          isNotNull(reclaimBatches.note),
          isNotNull(reclaimBatches.decisionNote),
        ),
        sql`coalesce(${reclaimBatches.finishedAt}, ${reclaimBatches.decidedAt}, ${reclaimBatches.createdAt}) < ${cutoff.toISOString()}::timestamptz`,
      ),
    );
  return expired;
};

export type RetentionResult = {
  seenSignins: number;
  rateLimits: number;
  findingsPseudonymised: number;
  findingNotesCleared: number;
  reclaimNamesCleared: number;
  reclaimRequestsExpired: number;
};

export const runRetention = async (
  now = new Date(),
): Promise<RetentionResult> => ({
  seenSignins: await purgeSeenSignins(now),
  rateLimits: await purgeRateLimits(now),
  findingsPseudonymised: await pseudonymiseResolvedFindings(now),
  findingNotesCleared: await clearResolvedFindingNotes(now),
  reclaimRequestsExpired: await settleReclaimRequests(now),
  reclaimNamesCleared: await clearSettledReclaimNames(now),
});
