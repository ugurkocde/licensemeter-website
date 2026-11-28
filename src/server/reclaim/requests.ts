import { and, desc, eq, inArray } from "drizzle-orm";

import { exclusionMatcher } from "~/lib/findingExclusions";
import type { AccessContext } from "~/server/access";
import { db } from "~/server/db";
import { isUniqueViolation } from "~/server/db/errors";
import {
  findings,
  reclaimActions,
  reclaimBatches,
  tenantUsers,
} from "~/server/db/schema";
import { skuDisplayName } from "~/server/graph/skuCatalog";
import type { ReclaimConnectionRow } from "./connection";
import {
  MAX_RECLAIM_USERS,
  planReclaim,
  planTotals,
  type ReclaimFinding,
  type ReclaimPlan,
} from "./plan";

export type BatchRow = typeof reclaimBatches.$inferSelect;
export type ActionRow = typeof reclaimActions.$inferSelect;

export const NOTE_MAX = 500;
const OPEN_ACTIONS = ["queued", "removing", "restoring"] as const;

/** The reclaim plan for findings of this workspace, from the stored data. */
export async function loadReclaimPlan(
  tenant: AccessContext["tenant"],
  findingIds: readonly string[],
): Promise<ReclaimPlan> {
  const ids = [...new Set(findingIds)];
  if (ids.length === 0) return { candidates: [], rejected: [] };
  const rows: ReclaimFinding[] = await db
    .select({
      id: findings.id,
      rule: findings.rule,
      status: findings.status,
      graphUserId: findings.graphUserId,
      skuId: findings.skuId,
      monthlyImpactCents: findings.monthlyImpactCents,
      detail: findings.detail,
    })
    .from(findings)
    .where(and(eq(findings.tenantId, tenant.id), inArray(findings.id, ids)));
  const userIds = [
    ...new Set(rows.flatMap((f) => (f.graphUserId ? [f.graphUserId] : []))),
  ];
  const users =
    userIds.length === 0
      ? []
      : await db
          .select({
            graphId: tenantUsers.graphId,
            upn: tenantUsers.upn,
            displayName: tenantUsers.displayName,
            licenses: tenantUsers.licenses,
          })
          .from(tenantUsers)
          .where(
            and(
              eq(tenantUsers.tenantId, tenant.id),
              inArray(tenantUsers.graphId, userIds),
            ),
          );
  const open =
    userIds.length === 0
      ? []
      : await db
          .select({ graphUserId: reclaimActions.graphUserId })
          .from(reclaimActions)
          .where(
            and(
              eq(reclaimActions.tenantId, tenant.id),
              inArray(reclaimActions.graphUserId, userIds),
              inArray(reclaimActions.status, [...OPEN_ACTIONS]),
            ),
          );
  return planReclaim({
    findings: rows,
    users: new Map(users.map((u) => [u.graphId, u])),
    excluded: exclusionMatcher(tenant.findingExclusions),
    openUsers: new Set(open.map((o) => o.graphUserId)),
    skuName: (skuId) => skuDisplayName(skuId),
  });
}

export type CreateResult =
  | { ok: true; batchId: string; status: BatchRow["status"]; users: number }
  | { ok: false; error: string };

/**
 * Files a request for the reclaimable part of the selected findings. The
 * plan is recomputed here from stored data; nothing the browser sends is
 * trusted beyond the finding ids. Under one-admin approval the requester
 * confirms by typing the number of licenses, and the request is approved at
 * once; otherwise it waits for a different admin or owner.
 */
export async function createReclaimRequest(
  ctx: AccessContext,
  connection: ReclaimConnectionRow,
  input: { findingIds: string[]; note: string; confirmSeats: number | null },
): Promise<CreateResult> {
  const plan = await loadReclaimPlan(ctx.tenant, input.findingIds);
  const ready = plan.candidates.filter((c) => c.blocked === null);
  if (ready.length === 0)
    return {
      ok: false,
      error:
        "None of the selected findings has a license LicenseMeter can remove.",
    };
  if (ready.length > MAX_RECLAIM_USERS)
    return {
      ok: false,
      error: `Select at most ${MAX_RECLAIM_USERS} users per request.`,
    };
  const totals = planTotals(plan);
  const single = connection.approvalMode === "single_admin";
  if (single && input.confirmSeats !== totals.seats)
    return {
      ok: false,
      error: `Type ${totals.seats} to confirm removing ${totals.seats} license${totals.seats === 1 ? "" : "s"}.`,
    };
  const note = input.note.trim().slice(0, NOTE_MAX) || null;
  const now = new Date();
  try {
    const batch = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(reclaimBatches)
        .values({
          tenantId: ctx.tenant.id,
          status: single ? "approved" : "pending_approval",
          approvalMode: connection.approvalMode,
          requestedByOid: ctx.user.oid,
          requestedByName: ctx.user.name || ctx.user.upn,
          ...(single && {
            decidedByOid: ctx.user.oid,
            decidedByName: ctx.user.name || ctx.user.upn,
            decidedAt: now,
          }),
          note,
          seats: totals.seats,
          monthlyCents: totals.monthlyCents,
          currency: ctx.tenant.currency,
        })
        .returning();
      await tx.insert(reclaimActions).values(
        ready.map((c) => ({
          tenantId: ctx.tenant.id,
          batchId: created!.id,
          findingId: c.findingId,
          graphUserId: c.graphUserId,
          upn: c.upn,
          displayName: c.displayName,
          licenses: c.reclaimable,
          monthlyCents: c.monthlyCents,
        })),
      );
      return created!;
    });
    return {
      ok: true,
      batchId: batch.id,
      status: batch.status,
      users: ready.length,
    };
  } catch (err) {
    if (isUniqueViolation(err))
      return {
        ok: false,
        error:
          "One of these users was just added to another open request. Reload and try again.",
      };
    throw err;
  }
}

export type DecisionResult =
  { ok: true; batch: BatchRow } | { ok: false; error: string };

/**
 * Approves a pending two-person request. The approver must be a different
 * person; the conditional update makes a double click or a race a no-op,
 * and the database check refuses a self-approval even if this code did not.
 */
export async function approveReclaimRequest(
  ctx: AccessContext,
  batchId: string,
): Promise<DecisionResult> {
  const batch = await loadBatch(ctx.tenant.id, batchId);
  if (batch?.status !== "pending_approval")
    return {
      ok: false,
      error: "This request is no longer waiting for approval.",
    };
  if (batch.requestedByOid === ctx.user.oid)
    return {
      ok: false,
      error: "A different admin or owner must approve your request.",
    };
  const [updated] = await db
    .update(reclaimBatches)
    .set({
      status: "approved",
      decidedByOid: ctx.user.oid,
      decidedByName: ctx.user.name || ctx.user.upn,
      decidedAt: new Date(),
    })
    .where(
      and(
        eq(reclaimBatches.id, batchId),
        eq(reclaimBatches.tenantId, ctx.tenant.id),
        eq(reclaimBatches.status, "pending_approval"),
      ),
    )
    .returning();
  if (!updated)
    return {
      ok: false,
      error: "This request is no longer waiting for approval.",
    };
  return { ok: true, batch: updated };
}

/**
 * Ends a pending request without changing anything in Microsoft 365: the
 * requester cancels their own, anyone else who may approve rejects it.
 */
export async function closeReclaimRequest(
  ctx: AccessContext,
  batchId: string,
  note: string,
): Promise<DecisionResult> {
  const batch = await loadBatch(ctx.tenant.id, batchId);
  if (batch?.status !== "pending_approval")
    return {
      ok: false,
      error: "This request is no longer waiting for approval.",
    };
  const own = batch.requestedByOid === ctx.user.oid;
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(reclaimBatches)
      .set({
        status: own ? "cancelled" : "rejected",
        decidedByOid: ctx.user.oid,
        decidedByName: ctx.user.name || ctx.user.upn,
        decidedAt: new Date(),
        decisionNote: note.trim().slice(0, NOTE_MAX) || null,
      })
      .where(
        and(
          eq(reclaimBatches.id, batchId),
          eq(reclaimBatches.tenantId, ctx.tenant.id),
          eq(reclaimBatches.status, "pending_approval"),
        ),
      )
      .returning();
    if (!row) return null;
    await tx
      .update(reclaimActions)
      .set({ status: "cancelled" })
      .where(
        and(
          eq(reclaimActions.batchId, batchId),
          eq(reclaimActions.status, "queued"),
        ),
      );
    return row;
  });
  if (!updated)
    return {
      ok: false,
      error: "This request is no longer waiting for approval.",
    };
  return { ok: true, batch: updated };
}

export const loadBatch = async (
  tenantId: string,
  batchId: string,
): Promise<BatchRow | null> =>
  (await db.query.reclaimBatches.findFirst({
    where: and(
      eq(reclaimBatches.id, batchId),
      eq(reclaimBatches.tenantId, tenantId),
    ),
  })) ?? null;

export const loadBatchActions = (tenantId: string, batchId: string) =>
  db.query.reclaimActions.findMany({
    where: and(
      eq(reclaimActions.tenantId, tenantId),
      eq(reclaimActions.batchId, batchId),
    ),
    orderBy: [desc(reclaimActions.monthlyCents), reclaimActions.upn],
  });

export const listBatches = (tenantId: string, limit = 50) =>
  db.query.reclaimBatches.findMany({
    where: eq(reclaimBatches.tenantId, tenantId),
    orderBy: [desc(reclaimBatches.createdAt)],
    limit,
  });
