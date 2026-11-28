import { and, eq, inArray, isNull, lt, or } from "drizzle-orm";

import type { AccessContext } from "~/server/access";
import { audit } from "~/server/audit";
import { db } from "~/server/db";
import {
  findings,
  reclaimActions,
  reclaimBatches,
  savingsLedger,
  tenantUsers,
} from "~/server/db/schema";
import { msGraphClientForTenant } from "~/server/graph/msConnection";
import type { MsGraphClient } from "~/server/graph/msGraph";
import { savingsSubjectKey } from "~/server/retention";
import { findingLicenses } from "~/server/savings/resolution";
import type { RemovedLicense } from "~/server/types";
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
import { RECLAIM_RULES } from "./plan";
import type { ActionRow, BatchRow } from "./requests";

export const UNDO_DAYS = 14;
const DAY_MS = 86_400_000;
/** An action left in 'removing' this long was cut off mid-run. */
const STALE_MS = 10 * 60_000;
/** Leave room to record the last outcome before the route is stopped. */
const RESERVE_MS = 20_000;

type LiveUser = NonNullable<
  Awaited<ReturnType<MsGraphClient["getUserLicenses"]>>
>;

/**
 * What can be removed for one user right now, from Microsoft's live view.
 * A license that is gone, or that comes through a group (also next to a
 * direct assignment), is left alone; disabledPlans are kept for undo.
 */
export function removableNow(
  requested: readonly string[],
  live: LiveUser,
): { remove: RemovedLicense[]; skipped: string[] } {
  const remove: RemovedLicense[] = [];
  const skipped: string[] = [];
  for (const skuId of requested) {
    const assigned = live.assignedLicenses.find(
      (l) => l.skuId.toLowerCase() === skuId.toLowerCase(),
    );
    const paths = (live.licenseAssignmentStates ?? []).filter(
      (s) => s.skuId.toLowerCase() === skuId.toLowerCase(),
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
  /** Users not reached before the time limit; the request can continue. */
  remaining: number;
};

/**
 * Removes the licenses of an approved request, one user at a time. Each
 * user is claimed atomically (queued to removing), read live through the
 * read-only connector, and changed through the reclaim app only for the
 * licenses that are still directly assigned. Every outcome is saved before
 * the next user, so a partial run stays partial and can be continued.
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
  // Credentials first: a refused token leaves the request approved and free
  // to retry, instead of holding the run lease.
  const token = await reclaimToken(reclaimCredentialOf(connection));
  const reader = await msGraphClientForTenant(ctx.tenant, deadline);
  // startedAt is the run's lease: one run at a time, and a run that was cut
  // off can be taken over once its lease is stale.
  const staleBefore = new Date(Date.now() - STALE_MS);
  const [started] = await db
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
  if (!started) return { ...result, busy: true };

  // Users claimed by the run whose lease ran out: their outcome is unknown.
  if (batch.status === "running")
    await db
      .update(reclaimActions)
      .set({
        status: "failed",
        error:
          "The run stopped while this user was being changed. Check the user's licenses in Microsoft 365.",
      })
      .where(
        and(
          eq(reclaimActions.batchId, batch.id),
          eq(reclaimActions.status, "removing"),
        ),
      );

  const queued = await db.query.reclaimActions.findMany({
    where: and(
      eq(reclaimActions.batchId, batch.id),
      eq(reclaimActions.tenantId, ctx.tenant.id),
      eq(reclaimActions.status, "queued"),
    ),
  });
  if (queued.length > 0) {
    for (const action of queued) {
      if (Date.now() > deadline - RESERVE_MS) {
        result.remaining++;
        continue;
      }
      const outcome = await removeForUser(
        ctx,
        batch,
        action,
        reader,
        token,
        deadline,
      );
      result[outcome]++;
    }
  }

  const open = await db
    .select({ id: reclaimActions.id })
    .from(reclaimActions)
    .where(
      and(
        eq(reclaimActions.batchId, batch.id),
        inArray(reclaimActions.status, ["queued", "removing"]),
      ),
    );
  await db
    .update(reclaimBatches)
    .set(
      open.length === 0
        ? { status: "done", finishedAt: new Date() }
        : // Release the lease so Continue can pick up the rest at once.
          { startedAt: staleBefore },
    )
    .where(eq(reclaimBatches.id, batch.id));
  await audit(ctx, "reclaim_executed", {
    batchId: batch.id,
    removed: result.removed,
    skipped: result.skipped,
    failed: result.failed,
    remaining: result.remaining,
  });
  return result;
}

async function removeForUser(
  ctx: AccessContext,
  batch: BatchRow,
  action: ActionRow,
  reader: MsGraphClient,
  token: string,
  deadline: number,
): Promise<"removed" | "skipped" | "failed"> {
  const [claimed] = await db
    .update(reclaimActions)
    .set({ status: "removing" })
    .where(
      and(
        eq(reclaimActions.id, action.id),
        eq(reclaimActions.status, "queued"),
      ),
    )
    .returning();
  if (!claimed) return "skipped";
  const settle = (
    status: "skipped" | "failed",
    error: string,
  ): Promise<"skipped" | "failed"> =>
    db
      .update(reclaimActions)
      .set({ status, error })
      .where(eq(reclaimActions.id, action.id))
      .then(() => status);

  let live: LiveUser | null;
  try {
    live = await reader.getUserLicenses(action.graphUserId);
  } catch (err) {
    console.error(
      "[reclaim] live read failed:",
      err instanceof Error ? err.message : String(err),
    );
    return settle(
      "failed",
      "The user's current licenses could not be read from Microsoft. Nothing was changed.",
    );
  }
  if (!live)
    return settle("skipped", "The user no longer exists in Microsoft Entra.");
  const { remove } = removableNow(
    action.licenses.map((l) => l.skuId),
    live,
  );
  if (remove.length === 0)
    return settle(
      "skipped",
      "The licenses are no longer assigned directly to this user. Nothing was changed.",
    );

  try {
    await assignLicense(
      token,
      action.graphUserId,
      { addLicenses: [], removeLicenses: remove.map((l) => l.skuId) },
      deadline,
    );
  } catch (err) {
    return settle(
      "failed",
      err instanceof ReclaimWriteError
        ? err.message
        : "Microsoft could not be reached. Nothing was changed for this user.",
    );
  }

  const now = new Date();
  const removedIds = new Set(remove.map((l) => l.skuId.toLowerCase()));
  const priced = action.licenses.filter((l) =>
    removedIds.has(l.skuId.toLowerCase()),
  );
  await db.transaction(async (tx) => {
    const ledgerIds = await creditLedger(tx, ctx, batch, action, priced, now);
    await tx
      .update(reclaimActions)
      .set({
        status: "removed",
        error: null,
        removed: remove,
        monthlyCents: priced.reduce((n, l) => n + l.monthlyCents, 0),
        ledgerEntryIds: ledgerIds,
        executedAt: now,
        undoUntil: new Date(now.getTime() + UNDO_DAYS * DAY_MS),
      })
      .where(eq(reclaimActions.id, action.id));
    // Show the change before the next sync re-reads the directory.
    const stored = await tx.query.tenantUsers.findFirst({
      where: and(
        eq(tenantUsers.tenantId, ctx.tenant.id),
        eq(tenantUsers.graphId, action.graphUserId),
      ),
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
        .where(
          and(
            eq(tenantUsers.tenantId, ctx.tenant.id),
            eq(tenantUsers.graphId, action.graphUserId),
          ),
        );
    await resolveFindings(
      tx,
      ctx.tenant.id,
      action.graphUserId,
      removedIds,
      now,
    );
  });
  return "removed";
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * One savings-ledger credit per removed, priced license, keyed by the same
 * pseudonymous subject as the nightly sync uses. The sync skips findings that
 * are already resolved and refuses a second credit for a subject it already
 * tracks, so a reclaimed license is never counted twice; and it reverses the
 * credit if the seat comes back, exactly like a license removed by hand.
 */
async function creditLedger(
  tx: Tx,
  ctx: AccessContext,
  batch: BatchRow,
  action: ActionRow,
  priced: ActionRow["licenses"],
  now: Date,
): Promise<string[]> {
  const subjectKey = savingsSubjectKey(
    ctx.tenant.id,
    "directory",
    action.graphUserId,
  );
  const vendor = vendorLabel("microsoft");
  const finding = action.findingId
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
        eq(savingsLedger.tenantId, ctx.tenant.id),
        eq(savingsLedger.vendor, vendor),
        isNull(savingsLedger.reversedAt),
      ),
    );
  const credited = new Set(
    active
      .filter((e) => e.subjectKey?.split(",").includes(subjectKey))
      .map((e) => e.skuId?.toLowerCase()),
  );
  const rows = priced
    .filter((l) => l.monthlyCents > 0 && !credited.has(l.skuId.toLowerCase()))
    .map((l) => ({
      tenantId: ctx.tenant.id,
      findingId: action.findingId,
      rule: finding?.rule ?? "inactive_90d",
      vendor,
      skuId: l.skuId,
      product: l.name,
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
