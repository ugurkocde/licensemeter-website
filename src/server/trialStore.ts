import { createHmac, hkdfSync } from "node:crypto";

import { and, count, eq, gt, inArray, isNull, or } from "drizzle-orm";

import { env, reverseTrialEnabled } from "~/env";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { notifyOps } from "~/server/ops";
import {
  entitlements,
  memberships,
  syncRuns,
  tenants,
  workspaceTrials,
  type TenantRow,
} from "~/server/db/schema";
import {
  canExtendTrial,
  extendedTrialEnd,
  trialEnd,
  type TrialRecord,
  type TrialSource,
} from "~/server/trial";

/**
 * The key of a tenant's trial: an HMAC of the lower-cased Entra tenant ID,
 * keyed from AUTH_SECRET with its own HKDF context. The row outlives a
 * deleted workspace (one trial per tenant) without storing the tenant ID.
 * Rotating AUTH_SECRET makes every tenant look new, like the other keyed
 * hashes that derive from it. Null without a secret: no trials then.
 */
export const tenantTrialHash = (tid: string): string | null => {
  const secret = env.AUTH_SECRET;
  if (!secret) return null;
  const key = Buffer.from(
    hkdfSync("sha256", secret, "licensemeter-reverse-trial", "tenant-v1", 32),
  );
  return createHmac("sha256", key)
    .update(tid.trim().toLowerCase(), "utf8")
    .digest("hex");
};

type TrialTenant = Pick<TenantRow, "id" | "tid" | "isDemo" | "mspAccountId">;

const hashOf = (tenant: Pick<TenantRow, "tid" | "isDemo">): string | null =>
  tenant.tid && !tenant.isDemo ? tenantTrialHash(tenant.tid) : null;

const recordOf = (row: typeof workspaceTrials.$inferSelect): TrialRecord => ({
  startedAt: row.startedAt,
  endsAt: row.endsAt,
  extendedAt: row.extendedAt,
  endedEarlyAt: row.endedEarlyAt,
});

let lastReadFailureLog = 0;
const logReadFailure = (err: unknown) => {
  // At most once a minute, so a lasting problem stays visible in the logs.
  if (Date.now() - lastReadFailureLog < 60_000) return;
  lastReadFailureLog = Date.now();
  console.error(
    "[trial] workspace_trials could not be read; treating as no trial:",
    err instanceof Error ? err.message : String(err),
  );
};

/**
 * The trial of the workspace's Microsoft tenant, or null if it never had one.
 * Fails safe: if the table cannot be read (for example, the release deployed
 * before scripts/db-add-workspace-trials.sql ran), it reports no trial, so
 * every workspace keeps its paid plan or Free instead of an error page.
 */
// System scope: trials are keyed by directory hash and can outlive a workspace.
export async function loadTrial(
  tenant: Pick<TenantRow, "tid" | "isDemo">,
): Promise<TrialRecord | null> {
  const hash = hashOf(tenant);
  if (!hash) return null;
  try {
    const row = await db.query.workspaceTrials.findFirst({
      where: eq(workspaceTrials.tenantHash, hash),
    });
    return row ? recordOf(row) : null;
  } catch (err) {
    logReadFailure(err);
    return null;
  }
}

/**
 * Whether the kill switch is on, it is a real Microsoft tenant, and it never
 * had a paid plan of its own or through an MSP account (any entitlements
 * row, current or ended). Required to start a trial and to extend one.
 */
async function mayStart(tenant: TrialTenant): Promise<boolean> {
  if (!reverseTrialEnabled() || tenant.isDemo || !tenant.tid) return false;
  return neverPaid(tenant);
}

/** No entitlements row, current or ended, for the workspace or its MSP account. */
async function neverPaid(tenant: TrialTenant): Promise<boolean> {
  const [paid] = await db
    .select({ n: count() })
    .from(entitlements)
    .where(
      tenant.mspAccountId
        ? or(
            eq(entitlements.tenantId, tenant.id),
            eq(entitlements.mspAccountId, tenant.mspAccountId),
          )
        : eq(entitlements.tenantId, tenant.id),
    );
  return (paid?.n ?? 0) === 0;
}

/**
 * Starts the tenant's trial if it may and never had one. One row per
 * tenant hash, so a second start (another workspace, a race) does nothing.
 * Returns true when this call started it.
 */
// System scope: register one trial per directory, across workspaces.
export async function startTrial(
  tenant: TrialTenant,
  source: TrialSource,
  now = new Date(),
  /** How it started, for the founder notice only; defaults from the source. */
  how?: string,
): Promise<boolean> {
  if (!(await mayStart(tenant))) return false;
  const hash = hashOf(tenant);
  if (!hash) return false;
  const rows = await db
    .insert(workspaceTrials)
    .values({ tenantHash: hash, source, startedAt: now, endsAt: trialEnd(now) })
    .onConflictDoNothing({ target: workspaceTrials.tenantHash })
    .returning({ hash: workspaceTrials.tenantHash });
  if (rows.length === 0) return false;
  // Every new trial is a founder signal: one notice per trial, no names.
  void notifyOps(
    `new reverse trial: workspace ${tenant.id} started at ${how ?? (source === "first_sync" ? "its first sync" : "an owner or admin sign-in")}, Pro until ${trialEnd(now).toISOString().slice(0, 10)}`,
    { logLevel: "info", subject: "New LicenseMeter reverse trial" },
  );
  return true;
}

/** Successful (or partly successful) syncs a workspace has finished. */
const finishedSyncs = async (tenantId: string): Promise<number> => {
  const [row] = await withTenant(db, tenantId, (session) =>
    session
      .select({ n: count() })
      .from(syncRuns)
      .where(
        and(
          eq(syncRuns.tenantId, tenantId),
          inArray(syncRuns.status, ["success", "partial"]),
        ),
      ),
  );
  return row?.n ?? 0;
};

/**
 * A new workspace starts its trial when its first sync succeeds, so Pro
 * opens on real data. Later syncs never start one: an existing workspace
 * waits for its next owner or admin sign-in instead.
 */
export async function startTrialAfterFirstSync(
  tenant: TrialTenant,
  now = new Date(),
): Promise<boolean> {
  if (!reverseTrialEnabled()) return false;
  if ((await finishedSyncs(tenant.id)) !== 1) return false;
  return startTrial(tenant, "first_sync", now);
}

/**
 * At sign-in, starts the trial of every workspace where this person is an
 * owner or admin and that already has synced data. Returns how many started.
 */
// System scope: consider every workspace administered by the signing-in user.
export async function startTrialsAtSignIn(
  oid: string,
  now = new Date(),
): Promise<number> {
  if (!reverseTrialEnabled()) return 0;
  const rows = await db
    .select({
      id: tenants.id,
      tid: tenants.tid,
      isDemo: tenants.isDemo,
      mspAccountId: tenants.mspAccountId,
    })
    .from(memberships)
    .innerJoin(tenants, eq(memberships.tenantId, tenants.id))
    .where(
      and(
        eq(memberships.oid, oid),
        inArray(memberships.role, ["owner", "admin"]),
        eq(tenants.isDemo, false),
      ),
    );
  // A fixed number of lookups however many workspaces the person runs: who
  // already had a trial, who has or had a paid plan, who has synced data.
  // Only the workspaces left over go through startTrial one by one.
  const hashes = new Map<string, string>();
  for (const tenant of rows) {
    const hash = tenant.tid ? tenantTrialHash(tenant.tid) : null;
    if (hash) hashes.set(tenant.id, hash);
  }
  if (hashes.size === 0) return 0;
  const ids = [...hashes.keys()];
  const mspIds = [
    ...new Set(rows.flatMap((t) => (t.mspAccountId ? [t.mspAccountId] : []))),
  ];
  const [hadRows, paidRows, syncedRows] = await Promise.all([
    db
      .select({ hash: workspaceTrials.tenantHash })
      .from(workspaceTrials)
      .where(inArray(workspaceTrials.tenantHash, [...hashes.values()])),
    db
      .select({
        tenantId: entitlements.tenantId,
        mspAccountId: entitlements.mspAccountId,
      })
      .from(entitlements)
      .where(
        mspIds.length > 0
          ? or(
              inArray(entitlements.tenantId, ids),
              inArray(entitlements.mspAccountId, mspIds),
            )
          : inArray(entitlements.tenantId, ids),
      ),
    db
      .selectDistinct({ tenantId: syncRuns.tenantId })
      .from(syncRuns)
      .where(
        and(
          inArray(syncRuns.tenantId, ids),
          inArray(syncRuns.status, ["success", "partial"]),
        ),
      ),
  ]);
  const had = new Set(hadRows.map((r) => r.hash));
  const paid = new Set(
    paidRows.flatMap((r) => [r.tenantId, r.mspAccountId].filter(Boolean)),
  );
  const synced = new Set(syncedRows.map((r) => r.tenantId));
  let started = 0;
  for (const tenant of rows) {
    const hash = hashes.get(tenant.id);
    if (!hash || had.has(hash) || !synced.has(tenant.id)) continue;
    if (paid.has(tenant.id)) continue;
    if (tenant.mspAccountId && paid.has(tenant.mspAccountId)) continue;
    if (await startTrial(tenant, "sign_in", now)) started++;
  }
  return started;
}

/**
 * An owner or admin opened the app with a session from before the trial
 * existed: start the workspace's trial now, as a sign-in would. Same checks
 * as at sign-in (switch, synced data, never paid, one per tenant).
 */
export async function startTrialOnVisit(
  tenant: TrialTenant,
  now = new Date(),
): Promise<boolean> {
  if (!reverseTrialEnabled() || tenant.isDemo || !tenant.tid) return false;
  if ((await finishedSyncs(tenant.id)) === 0) return false;
  return startTrial(tenant, "sign_in", now, "an owner or admin visit");
}

/**
 * Best-effort wrapper for page renders: logs and returns false if the trial
 * table cannot be read or written, so opening /app never fails on a trial write.
 */
export async function startTrialOnVisitSafely(
  tenant: TrialTenant,
  now = new Date(),
): Promise<boolean> {
  try {
    return await startTrialOnVisit(tenant, now);
  } catch (err) {
    console.error(
      "[trial] start on visit failed:",
      err instanceof Error ? err.message : String(err),
    );
    return false;
  }
}

export type TrialChange = "extended" | "ended" | "unavailable";

/**
 * The one 14-day extension, while canExtendTrial allows it. Like a start, it
 * needs the kill switch on and a workspace that never had a paid plan.
 */
// System scope: trial changes apply to the directory-level record.
export async function extendTrial(
  tenant: TrialTenant,
  now = new Date(),
): Promise<TrialChange> {
  const hash = hashOf(tenant);
  const trial = await loadTrial(tenant);
  if (!hash || !trial || !canExtendTrial(trial, now)) return "unavailable";
  if (!(await mayStart(tenant))) return "unavailable";
  const rows = await db
    .update(workspaceTrials)
    .set({ endsAt: extendedTrialEnd(trial, now), extendedAt: now })
    .where(
      and(
        eq(workspaceTrials.tenantHash, hash),
        isNull(workspaceTrials.extendedAt),
        isNull(workspaceTrials.endedEarlyAt),
      ),
    )
    .returning({ hash: workspaceTrials.tenantHash });
  return rows.length > 0 ? "extended" : "unavailable";
}

/** "Use Free instead": ends a running trial now. It then counts as used. */
// System scope: trial changes apply to the directory-level record.
export async function endTrialEarly(
  tenant: TrialTenant,
  now = new Date(),
): Promise<TrialChange> {
  const hash = hashOf(tenant);
  // Ending a running trial only ever reduces access, so it works with the kill
  // switch off and also for an over-quantity MSP workspace running on its trial.
  if (!hash) return "unavailable";
  const rows = await db
    .update(workspaceTrials)
    .set({ endedEarlyAt: now })
    .where(
      and(
        eq(workspaceTrials.tenantHash, hash),
        isNull(workspaceTrials.endedEarlyAt),
        gt(workspaceTrials.endsAt, now),
      ),
    )
    .returning({ hash: workspaceTrials.tenantHash });
  return rows.length > 0 ? "ended" : "unavailable";
}

/** Whether the tenant ever had a reverse trial; checkout then offers no card trial. */
// System scope: the directory trial history is shared by its workspaces.
export async function hadReverseTrial(
  tenant: Pick<TenantRow, "tid" | "isDemo">,
): Promise<boolean> {
  const hash = hashOf(tenant);
  if (!hash) return false;
  try {
    const row = await db.query.workspaceTrials.findFirst({
      where: eq(workspaceTrials.tenantHash, hash),
      columns: { tenantHash: true },
    });
    return row !== undefined;
  } catch (err) {
    // Fails closed while trials run: when it cannot tell, checkout offers no
    // card trial. With trials off (or the table not created yet) the card
    // trial stays as it was before reverse trials existed.
    logReadFailure(err);
    return reverseTrialEnabled();
  }
}
