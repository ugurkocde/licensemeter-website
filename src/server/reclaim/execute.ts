import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";

import { exclusionMatcher } from "~/lib/findingExclusions";
import type { AccessContext } from "~/server/access";
import { audit } from "~/server/audit";
import { db, type Db } from "~/server/db";
import { withSystemScope, withTenant } from "~/server/db/tenant";
import {
  findings,
  reclaimActions,
  reclaimBatches,
  reclaimConnections,
  savingsLedger,
  tenants,
  tenantUsers,
} from "~/server/db/schema";
import { GraphHttpError } from "~/server/graph/types";
import { msGraphClientForTenant } from "~/server/graph/msConnection";
import type { MsGraphClient } from "~/server/graph/msGraph";
import { savingsSubjectKey } from "~/server/retention";
import { findingLicenses } from "~/server/savings/resolution";
import {
  lockTenant,
  lockTenantForWorkspaceUpdate,
} from "~/server/sync/lockTenant";
import type { RemovedLicense } from "~/server/types";
import { suiteCoversSku } from "~/server/waste/overlap";
import { vendorLabel } from "~/server/waste/spend";
import {
  reclaimCredentialOf,
  reclaimReady,
  type ReclaimConnectionRow,
} from "./connection";
import {
  assignLicense,
  reclaimToken,
  ReclaimError,
  ReclaimWriteError,
} from "./graph";
import { BLOCK_REASONS, isOpenReclaimFinding, RECLAIM_RULES } from "./plan";
import {
  loadSkuNames,
  REQUEST_TTL_DAYS,
  type ActionRow,
  type BatchRow,
} from "./requests";

export const UNDO_DAYS = 14;
const DAY_MS = 86_400_000;
/** A run holds its request this long; after that another run may take over. */
export const LEASE_MS = 10 * 60_000;
/** Leave room to record the last outcome before the route is stopped. */
const RESERVE_MS = 20_000;

type LiveUser = NonNullable<
  Awaited<ReturnType<MsGraphClient["getUserLicenses"]>>
>;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * What can be removed for one user right now, from Microsoft's live view.
 * A license that is gone, or that comes through a group (also next to a
 * direct assignment), or whose assignment path Microsoft does not report,
 * is left alone; disabledPlans are kept for undo.
 */
export function removableNow(
  requested: readonly string[],
  live: LiveUser,
): { remove: RemovedLicense[]; skipped: string[] } {
  const remove: RemovedLicense[] = [];
  const skipped: string[] = [];
  for (const skuId of requested) {
    const assigned = live.assignedLicenses.find((l) => same(l.skuId, skuId));
    const paths = (live.licenseAssignmentStates ?? []).filter((s) =>
      same(s.skuId, skuId),
    );
    const viaGroup = paths.some((s) => s.assignedByGroup);
    const direct = paths.some((s) => !s.assignedByGroup);
    if (!assigned || viaGroup || !direct) {
      skipped.push(skuId);
      continue;
    }
    remove.push({
      skuId: assigned.skuId,
      disabledPlans: [...(assigned.disabledPlans ?? [])],
    });
  }
  return { remove, skipped };
}

export type RunResult = {
  /** Another run holds the request right now. */
  busy?: boolean;
  removed: number;
  skipped: number;
  failed: number;
  /** Users not reached or to be retried; Continue picks them up. */
  remaining: number;
};

type Outcome = "removed" | "skipped" | "failed" | "remaining";

/** Errors after which Microsoft certainly changed nothing and a retry helps. */
const transient = (err: unknown) =>
  (err instanceof ReclaimWriteError && [429, 503, 504].includes(err.status)) ||
  (err instanceof GraphHttpError && [429, 503, 504].includes(err.status));

/**
 * Removes the licenses of an approved request, one user at a time. Each
 * user is claimed atomically (queued to removing), read live through the
 * read-only connector, and changed through the reclaim app only for the
 * licenses that are still directly assigned. Every outcome is saved before
 * the next user, so a partial run stays partial and can be continued. When
 * the outcome of a write is unclear, Microsoft is asked again rather than
 * guessing.
 */
export async function runReclaimBatch(
  ctx: AccessContext,
  connection: ReclaimConnectionRow,
  batch: BatchRow,
  deadline: number,
): Promise<RunResult> {
  const result: RunResult = { removed: 0, skipped: 0, failed: 0, remaining: 0 };
  if (!reclaimReady(connection, ctx.tenant.tid))
    throw new ReclaimError("consent");
  // An approval is for the licenses as they were then, not months later.
  const approvedAt = batch.decidedAt ?? batch.createdAt;
  if (Date.now() - approvedAt.getTime() > REQUEST_TTL_DAYS * DAY_MS)
    throw new ReclaimError("expired");
  // Credentials first: a refused token leaves the request free to retry,
  // instead of holding the run lease.
  const token = await reclaimToken(reclaimCredentialOf(connection));
  const reader = await msGraphClientForTenant(ctx.tenant, deadline);
  // startedAt is the run's lease: one run at a time, and a run that was cut
  // off can be taken over once its lease is stale.
  const staleBefore = new Date(Date.now() - LEASE_MS);
  // Under the workspace lock that disconnecting and filing take, so a run
  // never starts in the middle of a disconnect.
  const started = await withTenant(db, ctx.tenant.id, (session) =>
    session.transaction(async (tx) => {
      await lockTenant(tx, ctx.tenant.id);
      const [row] = await tx
        .update(reclaimBatches)
        .set({ status: "running", startedAt: new Date() })
        .where(
          and(
            eq(reclaimBatches.id, batch.id),
            eq(reclaimBatches.tenantId, ctx.tenant.id),
            or(
              eq(reclaimBatches.status, "approved"),
              and(
                eq(reclaimBatches.status, "running"),
                lt(reclaimBatches.startedAt, staleBefore),
              ),
            ),
          ),
        )
        .returning();
      return row;
    }),
  );
  if (!started) return { ...result, busy: true };

  // With the lease held, a user still marked removing belongs to a run that
  // was cut off. Ask Microsoft what happened instead of assuming.
  const orphans = await withTenant(db, ctx.tenant.id, (session) =>
    session.query.reclaimActions.findMany({
      where: and(
        eq(reclaimActions.batchId, batch.id),
        eq(reclaimActions.status, "removing"),
      ),
    }),
  );
  for (const orphan of orphans)
    result[await recoverOrphan(ctx, batch, orphan, reader)]++;

  const queued = await withTenant(db, ctx.tenant.id, (session) =>
    session.query.reclaimActions.findMany({
      where: and(
        eq(reclaimActions.batchId, batch.id),
        eq(reclaimActions.tenantId, ctx.tenant.id),
        eq(reclaimActions.status, "queued"),
      ),
    }),
  );
  for (const action of queued) {
    if (Date.now() > deadline - RESERVE_MS) {
      result.remaining++;
      continue;
    }
    result[
      await removeForUser(
        ctx,
        connection,
        batch,
        action,
        reader,
        token,
        deadline,
      )
    ]++;
  }

  const open = await withTenant(db, ctx.tenant.id, (session) =>
    session
      .select({ id: reclaimActions.id })
      .from(reclaimActions)
      .where(
        and(
          eq(reclaimActions.batchId, batch.id),
          inArray(reclaimActions.status, ["queued", "removing"]),
        ),
      ),
  );
  await withTenant(db, ctx.tenant.id, (session) =>
    session
      .update(reclaimBatches)
      .set(
        open.length === 0
          ? {
              status: "done",
              // A Stop already recorded when it was asked for.
              finishedAt: sql`coalesce(${reclaimBatches.finishedAt}, now())`,
            }
          : // Release the lease so Continue can pick up the rest at once.
            { startedAt: staleBefore },
      )
      .where(eq(reclaimBatches.id, batch.id)),
  );
  await audit(ctx, "reclaim_executed", {
    batchId: batch.id,
    removed: result.removed,
    skipped: result.skipped,
    failed: result.failed,
    remaining: result.remaining,
  });
  return result;
}

const setAction = (
  action: ActionRow,
  values: Partial<typeof reclaimActions.$inferInsert>,
) =>
  withTenant(db, action.tenantId, (session) =>
    session
      .update(reclaimActions)
      .set(values)
      .where(eq(reclaimActions.id, action.id)),
  );

/**
 * Puts a user back in the queue after a try that changed nothing, unless an
 * admin stopped the request meanwhile: then the user is cancelled, so a
 * later Continue can never remove what Stop promised to leave alone.
 */
async function requeue(action: ActionRow, error: string): Promise<Outcome> {
  // The batch row is locked first, as Stop does, so a Stop either lands
  // before this (and the user is cancelled) or after it (and Stop cancels
  // the queued user itself).
  const stopped = await withTenant(db, action.tenantId, (session) =>
    session.transaction(async (tx) => {
      const [batch] = await tx
        .select({ finishedAt: reclaimBatches.finishedAt })
        .from(reclaimBatches)
        .where(eq(reclaimBatches.id, action.batchId))
        .for("update");
      const stop = Boolean(batch?.finishedAt);
      await tx
        .update(reclaimActions)
        .set({
          status: stop ? "cancelled" : "queued",
          removed: null,
          error: stop ? null : error,
        })
        .where(eq(reclaimActions.id, action.id));
      return stop;
    }),
  );
  return stopped ? "skipped" : "remaining";
}

const BUSY =
  "Microsoft was busy, so this user was not changed yet. Continue the request to try again.";
const STOPPED = "The run stopped before this user. Continue to try again.";

/** Reclaim was disconnected or reconnected since the run started. */
class StaleConnection extends Error {}

/** An admin stopped the request since the run started. */
class StoppedRequest extends Error {}

/** A finding or the user's eligibility changed after the request was filed. */
class StaleFinding extends Error {}

async function revalidateFindings(
  tx: Db,
  tenantId: string,
  action: ActionRow,
  live: LiveUser,
  plannedRules: ReadonlyMap<string, ActionRow["licenses"][number]["rule"]>,
) {
  const primaryId = action.findingId;
  if (!primaryId) throw new StaleFinding(BLOCK_REASONS.closed);
  const ids = [
    ...new Set([primaryId, ...action.licenses.map((l) => l.findingId)]),
  ].filter((id): id is string => Boolean(id));
  const rows = await tx
    .select({
      id: findings.id,
      rule: findings.rule,
      status: findings.status,
      detail: findings.detail,
    })
    .from(findings)
    .where(
      and(
        eq(findings.tenantId, tenantId),
        eq(findings.graphUserId, action.graphUserId),
        inArray(findings.id, ids),
      ),
    )
    .for("share");
  const byId = new Map(rows.map((f) => [f.id, f]));
  if (
    rows.length !== ids.length ||
    rows.some((f) => !isOpenReclaimFinding(f.status)) ||
    action.licenses.some(
      (l) =>
        byId.get(l.findingId ?? primaryId)?.rule !==
        plannedRules.get(l.skuId.toLowerCase()),
    )
  )
    throw new StaleFinding(BLOCK_REASONS.closed);

  const [tenant] = await tx
    .select({ patterns: tenants.findingExclusions })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  const excluded = exclusionMatcher(tenant?.patterns ?? []);
  if (excluded({ upn: live.userPrincipalName, displayName: live.displayName }))
    throw new StaleFinding(BLOCK_REASONS.excluded);

  if (
    rows.some(({ detail, rule }) => {
      // Older findings omitted accountEnabled. Only the disabled-account rule
      // runs before the engine's enabled-account gate.
      const expected =
        rule === "disabled_account_with_license"
          ? false
          : typeof detail.accountEnabled === "boolean"
            ? detail.accountEnabled
            : true;
      return live.accountEnabled !== expected;
    })
  )
    throw new StaleFinding(
      "The user's Microsoft Entra account status changed since the finding.",
    );
}

/**
 * Sends one removal while holding the workspace lock that disconnect also
 * takes, after checking that this run's connection is still the current
 * one for the workspace's tenant. A disconnect therefore never commits
 * while a write under the old connection is in flight, and a write never
 * starts after it.
 */
async function fencedWrite(
  ctx: AccessContext,
  connection: ReclaimConnectionRow,
  batchId: string,
  check: (tx: Db) => Promise<void>,
  write: () => Promise<void>,
): Promise<void> {
  // System scope: the existing fence keeps the workspace and batch locks
  // until the external write returns. Tenant queries finish in a savepoint
  // on that connection, so there is no second pool checkout.
  await withSystemScope(() =>
    db.transaction(async (fence) => {
      await withTenant(fence, ctx.tenant.id, async (tx) => {
        await lockTenant(tx, ctx.tenant.id);
        // Holding the request row too: a Stop waits for this write, and a
        // write never starts after a Stop.
        const [batch] = await tx
          .select({ finishedAt: reclaimBatches.finishedAt })
          .from(reclaimBatches)
          .where(eq(reclaimBatches.id, batchId))
          .for("update");
        if (!batch || batch.finishedAt) throw new StoppedRequest();
        const [current] = await tx
          .select({
            id: reclaimConnections.id,
            consentedAt: reclaimConnections.consentedAt,
            tid: tenants.tid,
          })
          .from(reclaimConnections)
          .innerJoin(tenants, eq(tenants.id, reclaimConnections.tenantId))
          .where(eq(reclaimConnections.tenantId, ctx.tenant.id));
        if (
          current?.id !== connection.id ||
          !current.consentedAt ||
          current.tid?.toLowerCase() !== connection.tid.toLowerCase()
        )
          throw new StaleConnection();
        await check(tx);
      });
      // Releasing a savepoint retains its SET LOCAL values until the outer
      // transaction ends. Clear them before the system fence waits on Graph.
      await fence.execute(sql`reset role`);
      await fence.execute(sql`select set_config('app.tenant_id', '', true)`);
      await write();
    }),
  );
}

async function removeForUser(
  ctx: AccessContext,
  connection: ReclaimConnectionRow,
  batch: BatchRow,
  action: ActionRow,
  reader: MsGraphClient,
  token: string,
  deadline: number,
): Promise<Outcome> {
  const [claimed] = await withTenant(db, ctx.tenant.id, (session) =>
    session
      .update(reclaimActions)
      .set({ status: "removing" })
      .where(
        and(
          eq(reclaimActions.id, action.id),
          eq(reclaimActions.status, "queued"),
        ),
      )
      .returning(),
  );
  if (!claimed) return "skipped";
  const settle = (status: "skipped" | "failed", error: string) =>
    setAction(action, { status, error, removed: null }).then(() => status);

  let live: LiveUser | null;
  try {
    live = await reader.getUserLicenses(action.graphUserId);
  } catch (err) {
    console.error(
      "[reclaim] live read failed:",
      err instanceof Error ? err.message : String(err),
    );
    if (transient(err)) return requeue(action, BUSY);
    return settle(
      "failed",
      "The user's current licenses could not be read from Microsoft. Nothing was changed.",
    );
  }
  if (!live)
    return settle("skipped", "The user no longer exists in Microsoft Entra.");
  const { remove: direct, skipped } = removableNow(
    action.licenses.map((l) => l.skuId),
    live,
  );
  if (direct.length === 0)
    return settle(
      "skipped",
      "The licenses are no longer assigned directly to this user. Nothing was changed.",
    );
  const plannedRules = await getPlannedRules(ctx.tenant.id, action);
  // A suite targeted by this action cannot justify a second removal.
  const retained = live.assignedLicenses.filter(
    (suite) => !direct.some((l) => same(l.skuId, suite.skuId)),
  );
  const remove = direct.filter(
    (l) =>
      plannedRules.get(l.skuId.toLowerCase()) !== "overlapping_licenses" ||
      retained.some((suite) =>
        suiteCoversSku(
          suite.skuId,
          suite.disabledPlans,
          l.skuId,
          l.disabledPlans,
        ),
      ),
  );
  const uncovered = direct
    .filter((l) => !remove.includes(l))
    .map((l) => l.skuId);

  // Persist the exact write set for recovery if the process stops mid-write.
  if (remove.length > 0) await setAction(action, { removed: remove });

  let writeStarted = false;
  try {
    await fencedWrite(
      ctx,
      connection,
      batch.id,
      async (tx) => {
        await revalidateFindings(tx, ctx.tenant.id, action, live, plannedRules);
        if (remove.length === 0)
          throw new StaleFinding(
            "The licenses are no longer covered by another license with the required services enabled.",
          );
      },
      async () => {
        writeStarted = true;
        await assignLicense(
          token,
          action.graphUserId,
          { addLicenses: [], removeLicenses: remove.map((l) => l.skuId) },
          deadline,
        );
      },
    );
  } catch (err) {
    if (err instanceof StaleFinding)
      return settle("skipped", `${err.message} Nothing was changed.`);
    if (err instanceof StaleConnection)
      return settle(
        "skipped",
        "Reclaim was disconnected before this user. Nothing was changed.",
      );
    if (err instanceof StoppedRequest) return requeue(action, BUSY);
    if (!writeStarted)
      return requeue(
        action,
        "The request could not be rechecked. Continue the request to try again.",
      );
    // Microsoft certainly changed nothing: try again later.
    if (err instanceof ReclaimWriteError && err.unchanged)
      return requeue(action, BUSY);
    // A clear refusal, unless an earlier attempt (a 503) may have applied.
    const refusal =
      err instanceof ReclaimWriteError && !transient(err) ? err : null;
    if (refusal && !refusal.maybeApplied)
      return settle("failed", refusal.message);
    // Timed out, unavailable or the connection dropped after sending: the
    // change may or may not have been applied. Ask Microsoft.
    const verdict = await verifyRemoval(reader, action.graphUserId, remove);
    if (verdict.state === "applied" || verdict.state === "partial")
      return finalize(
        ctx,
        batch,
        action,
        verdict.gone,
        skipped,
        notGone(remove, verdict.gone),
        uncovered,
      );
    if (verdict.state === "not_applied")
      return refusal
        ? settle("failed", refusal.message)
        : requeue(action, BUSY);
    // Still unclear: it stays removing, and the next run checks again.
    return "remaining";
  }
  return finalize(ctx, batch, action, remove, skipped, [], uncovered);
}

async function getPlannedRules(tenantId: string, action: ActionRow) {
  // Older requests only stored the finding ID. The fence verifies the
  // rule for every SKU against the locked finding before using this plan.
  const legacyIds = [
    ...new Set(
      action.licenses
        .filter((l) => !l.rule)
        .map((l) => l.findingId ?? action.findingId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const legacyFindings = legacyIds.length
    ? await withTenant(db, tenantId, (session) =>
        session
          .select({ id: findings.id, rule: findings.rule })
          .from(findings)
          .where(
            and(
              eq(findings.tenantId, tenantId),
              inArray(findings.id, legacyIds),
            ),
          ),
      )
    : [];
  const legacyRules = new Map(legacyFindings.map((f) => [f.id, f.rule]));
  return new Map(
    action.licenses.map((l) => [
      l.skuId.toLowerCase(),
      l.rule ?? legacyRules.get(l.findingId ?? action.findingId ?? ""),
    ]),
  );
}

/** Licenses that were sent for removal but are still assigned. */
const notGone = (sent: RemovedLicense[], gone: RemovedLicense[]) =>
  sent
    .filter((s) => !gone.some((g) => same(g.skuId, s.skuId)))
    .map((s) => s.skuId);

type Verdict =
  | {
      state: "applied" | "partial";
      gone: RemovedLicense[];
      live: LiveUser | null;
    }
  | { state: "not_applied" | "unknown" };

/** Which of the licenses are gone now, per a fresh read. */
async function verifyRemoval(
  reader: MsGraphClient,
  graphUserId: string,
  remove: RemovedLicense[],
): Promise<Verdict> {
  try {
    const live = await reader.getUserLicenses(graphUserId);
    if (!live) return { state: "applied", gone: remove, live };
    const gone = remove.filter(
      (r) => !live.assignedLicenses.some((l) => same(l.skuId, r.skuId)),
    );
    if (gone.length === remove.length) return { state: "applied", gone, live };
    if (gone.length === 0) return { state: "not_applied" };
    return { state: "partial", gone, live };
  } catch {
    return { state: "unknown" };
  }
}

/** A user a cut-off run left as removing. */
async function recoverOrphan(
  ctx: AccessContext,
  batch: BatchRow,
  action: ActionRow,
  reader: MsGraphClient,
): Promise<Outcome> {
  const planned = action.removed ?? [];
  // Cut off before the write: nothing was sent.
  if (planned.length === 0) return requeue(action, STOPPED);
  const verdict = await verifyRemoval(reader, action.graphUserId, planned);
  if (verdict.state === "applied" || verdict.state === "partial") {
    const omitted = action.licenses
      .map((l) => l.skuId)
      .filter((skuId) => !planned.some((p) => same(p.skuId, skuId)));
    const direct = verdict.live
      ? removableNow(omitted, verdict.live).remove
      : [];
    const plannedRules = direct.length
      ? await getPlannedRules(ctx.tenant.id, action)
      : new Map();
    const uncovered = direct
      .filter(
        (l) =>
          plannedRules.get(l.skuId.toLowerCase()) === "overlapping_licenses",
      )
      .map((l) => l.skuId);
    return finalize(
      ctx,
      batch,
      action,
      verdict.gone,
      omitted.filter((skuId) => !uncovered.some((id) => same(id, skuId))),
      notGone(planned, verdict.gone),
      uncovered,
    );
  }
  if (verdict.state === "not_applied") return requeue(action, STOPPED);
  // Microsoft could not be asked: keep it as it is, with what was planned,
  // and ask again on the next run.
  return "remaining";
}

/**
 * Saves a removal Microsoft applied: the action, one ledger credit per
 * removed priced license, the resolved findings and the stored directory
 * row, in one transaction under the workspace lock the sync's analysis also
 * takes, so the two never credit the same license at once. If saving fails,
 * the user stays removing and the next run records it from Microsoft.
 */
async function finalize(
  ctx: AccessContext,
  batch: BatchRow,
  action: ActionRow,
  removed: RemovedLicense[],
  leftOut: string[],
  /** Sent for removal, but Microsoft still shows them assigned. */
  stillAssigned: string[] = [],
  uncovered: string[] = [],
): Promise<Outcome> {
  const now = new Date();
  const removedIds = new Set(removed.map((l) => l.skuId.toLowerCase()));
  const skuName = action.licenses.some((l) => !l.name)
    ? await loadSkuNames(ctx.tenant.id)
    : (skuId: string) => skuId;
  const priced = action.licenses.filter((l) =>
    removedIds.has(l.skuId.toLowerCase()),
  );
  const namesOf = (ids: string[]) =>
    action.licenses
      .filter((l) => ids.some((s) => same(s, l.skuId)))
      .map((l) => l.name ?? skuName(l.skuId));
  const leftNames = namesOf(leftOut);
  const stillNames = namesOf(stillAssigned);
  const uncoveredNames = namesOf(uncovered);
  const notes = [
    uncoveredNames.length > 0
      ? `Left in place: ${uncoveredNames.join(", ")}. No remaining license covers the required services.`
      : null,
    leftNames.length > 0
      ? `Left in place: ${leftNames.join(", ")}. It now comes through a group or is no longer assigned directly.`
      : null,
    stillNames.length > 0
      ? `Microsoft did not remove: ${stillNames.join(", ")}. File a new request to try again.`
      : null,
  ].filter(Boolean);
  try {
    await withTenant(db, ctx.tenant.id, (session) =>
      session.transaction(async (tx) => {
        await lockTenantForWorkspaceUpdate(tx, ctx.tenant.id);
        const [tenant] = await tx
          .select({ currency: tenants.currency })
          .from(tenants)
          .where(eq(tenants.id, ctx.tenant.id));
        // Prices were taken in the request's currency. After a currency
        // change the sync credits the saving in the new currency instead.
        const sameCurrency = tenant?.currency === batch.currency;
        const ledgerIds = sameCurrency
          ? await creditLedger(
              tx,
              ctx.tenant.id,
              batch,
              action,
              priced,
              now,
              skuName,
            )
          : [];
        await tx
          .update(reclaimActions)
          .set({
            status: "removed",
            error: notes.length > 0 ? notes.join(" ") : null,
            removed,
            monthlyCents: priced.reduce((n, l) => n + l.monthlyCents, 0),
            ledgerEntryIds: ledgerIds,
            executedAt: now,
            undoUntil: new Date(now.getTime() + UNDO_DAYS * DAY_MS),
          })
          .where(eq(reclaimActions.id, action.id));
        // Show the change before the next sync re-reads the directory.
        const where = and(
          eq(tenantUsers.tenantId, ctx.tenant.id),
          eq(tenantUsers.graphId, action.graphUserId),
        );
        const stored = await tx.query.tenantUsers.findFirst({
          where,
          columns: { licenses: true },
        });
        if (stored)
          await tx
            .update(tenantUsers)
            .set({
              licenses: stored.licenses.filter(
                (l) => !removedIds.has(l.skuId.toLowerCase()),
              ),
            })
            .where(where);
        if (sameCurrency)
          await resolveFindings(
            tx,
            ctx.tenant.id,
            action.graphUserId,
            removedIds,
            now,
          );
      }),
    );
    return "removed";
  } catch (err) {
    console.error(
      "[reclaim] saving a removal failed:",
      err instanceof Error ? err.message : String(err),
    );
    return "remaining";
  }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * One savings-ledger credit per removed, priced license, keyed by the same
 * pseudonymous subject as the nightly sync uses and filed under the finding
 * that priced it. The sync skips findings that are already resolved and
 * refuses a second credit for a subject it already tracks, so a reclaimed
 * license is never counted twice; and it reverses the credit if the seat
 * comes back, exactly like a license removed by hand.
 */
async function creditLedger(
  tx: Tx,
  tenantId: string,
  batch: BatchRow,
  action: ActionRow,
  priced: ActionRow["licenses"],
  now: Date,
  skuName: (skuId: string) => string,
): Promise<string[]> {
  const subjectKey = savingsSubjectKey(
    tenantId,
    "directory",
    action.graphUserId,
  );
  const vendor = vendorLabel("microsoft");
  const fallback = action.findingId
    ? await tx.query.findings.findFirst({
        where: eq(findings.id, action.findingId),
        columns: { rule: true },
      })
    : undefined;
  const active = await tx
    .select({
      skuId: savingsLedger.skuId,
      subjectKey: savingsLedger.subjectKey,
    })
    .from(savingsLedger)
    .where(
      and(
        eq(savingsLedger.tenantId, tenantId),
        eq(savingsLedger.vendor, vendor),
        isNull(savingsLedger.reversedAt),
      ),
    );
  const credited = new Set(
    active
      .filter((e) => e.subjectKey?.split(",").includes(subjectKey))
      .map((e) => e.skuId?.toLowerCase()),
  );
  // A finding named when the request was made can be gone by now (for
  // example after Microsoft 365 was disconnected); never reference it then.
  const named = [
    ...new Set(
      [action.findingId, ...priced.map((l) => l.findingId)].filter(
        (id): id is string => Boolean(id),
      ),
    ),
  ];
  const existing = new Set(
    named.length === 0
      ? []
      : (
          await tx
            .select({ id: findings.id })
            .from(findings)
            .where(
              and(eq(findings.tenantId, tenantId), inArray(findings.id, named)),
            )
        ).map((f) => f.id),
  );
  const live = (id: string | null | undefined) =>
    id && existing.has(id) ? id : null;
  const rows = priced
    .filter((l) => l.monthlyCents > 0 && !credited.has(l.skuId.toLowerCase()))
    .map((l) => ({
      tenantId,
      findingId: live(l.findingId) ?? live(action.findingId),
      rule: l.rule ?? fallback?.rule ?? ("inactive_90d" as const),
      vendor,
      skuId: l.skuId,
      product: l.name ?? skuName(l.skuId),
      seats: 1,
      subjectKey,
      reason: "license_removed" as const,
      monthlyCents: l.monthlyCents,
      currency: batch.currency,
      realizedAt: now,
    }));
  if (rows.length === 0) return [];
  const inserted = await tx
    .insert(savingsLedger)
    .values(rows)
    .returning({ id: savingsLedger.id });
  return inserted.map((r) => r.id);
}

/**
 * Resolves this user's open license findings whose licenses are all gone
 * now. A finding that still prices a license the user keeps stays open, and
 * the next sync updates it.
 */
async function resolveFindings(
  tx: Tx,
  tenantId: string,
  graphUserId: string,
  removed: ReadonlySet<string>,
  now: Date,
): Promise<void> {
  const open = await tx.query.findings.findMany({
    where: and(
      eq(findings.tenantId, tenantId),
      eq(findings.graphUserId, graphUserId),
      inArray(findings.status, ["open", "acknowledged"]),
      inArray(findings.rule, [...RECLAIM_RULES]),
    ),
  });
  const done = open
    .filter((f) => {
      const skus = [...findingLicenses(f).keys()];
      return skus.length > 0 && skus.every((s) => removed.has(s.toLowerCase()));
    })
    .map((f) => f.id);
  if (done.length === 0) return;
  await tx
    .update(findings)
    .set({
      status: "resolved",
      resolvedAt: now,
      resolutionReason: "license_removed",
    })
    .where(inArray(findings.id, done));
}
