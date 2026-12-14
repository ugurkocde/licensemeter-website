import { enqueueChatEvent } from "~/server/chat/dispatch";
import { fmtMoney } from "~/lib/format";
import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { exclusionMatcher } from "~/lib/findingExclusions";
import type { AccessContext } from "~/server/access";
import { db, type Db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { isUniqueViolation } from "~/server/db/errors";
import {
  findings,
  memberships,
  reclaimActions,
  reclaimBatches,
  reclaimConnections,
  tenantSkus,
  tenantUsers,
} from "~/server/db/schema";
import { lockTenant } from "~/server/sync/lockTenant";
import { skuDisplayName } from "~/server/graph/skuCatalog";
import type { ReclaimConnectionRow } from "./connection";
import { groupIdsIn, loadGroupKinds } from "./licenseGroups";
import {
  assignmentCheck,
  MAX_RECLAIM_USERS,
  planReclaim,
  planTotals,
  type ReclaimFinding,
  type ReclaimPlan,
  type ReclaimUser,
} from "./plan";
import { uniqueLicenses } from "~/server/waste/engine";

export type BatchRow = typeof reclaimBatches.$inferSelect;
export type ActionRow = typeof reclaimActions.$inferSelect;

/** A request not approved and run within this many days expires. */
export const REQUEST_TTL_DAYS = 14;
const expired = (batch: BatchRow, now = Date.now()) =>
  now - batch.createdAt.getTime() > REQUEST_TTL_DAYS * 86_400_000;
const OPEN_ACTIONS = ["queued", "removing", "restoring"] as const;

/**
 * License display names for a workspace. Its synced subscriptions come first:
 * they carry the part number, so a SKU the static catalog does not know still
 * gets a readable name instead of its raw id. `stored` is the name saved with
 * an earlier request, used only when nothing better is known.
 */
export async function loadSkuNames(
  tenantId: string,
  database?: Db,
): Promise<(skuId: string, stored?: string) => string> {
  const selectNames = (session: Db) =>
    session
      .select({
        skuId: tenantSkus.skuId,
        skuPartNumber: tenantSkus.skuPartNumber,
        displayName: tenantSkus.displayName,
      })
      .from(tenantSkus)
      .where(eq(tenantSkus.tenantId, tenantId));
  const rows = database
    ? await selectNames(database)
    : await withTenant(db, tenantId, selectNames);
  const byId = new Map(
    rows.map((r) => [
      r.skuId.toLowerCase(),
      r.displayName ?? skuDisplayName(r.skuId, r.skuPartNumber),
    ]),
  );
  return (skuId, stored) => {
    const name = byId.get(skuId.toLowerCase()) ?? skuDisplayName(skuId);
    return name.toLowerCase() === skuId.toLowerCase() && stored ? stored : name;
  };
}

/** The reclaim plan for findings of this workspace, from the stored data. */
export async function loadReclaimPlan(
  tenant: AccessContext["tenant"],
  findingIds: readonly string[],
): Promise<ReclaimPlan> {
  const tenantId = tenant.id;
  const ids = [...new Set(findingIds)];
  if (ids.length === 0) return { candidates: [], rejected: [] };
  return withTenant(db, tenantId, async (session) => {
    const rows = await session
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
    return planStoredFindings(session, tenant, rows, undefined, true);
  });
}

export async function planStoredFindings(
  database: Db,
  tenant: AccessContext["tenant"],
  rows: ReclaimFinding[],
  skuIds?: ReadonlySet<string>,
  includeGroupKinds = false,
): Promise<ReclaimPlan> {
  const userIds = [
    ...new Set(rows.flatMap((f) => (f.graphUserId ? [f.graphUserId] : []))),
  ];
  const users: ReclaimUser[] = [];
  const openUsers = new Set<string>();
  // A nightly policy can match the entire directory. Keep each lookup below
  // PostgreSQL's bind-parameter limit while calculating totals for all matches.
  for (let offset = 0; offset < userIds.length; offset += 1000) {
    const ids = userIds.slice(offset, offset + 1000);
    users.push(
      ...(await database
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
            inArray(tenantUsers.graphId, ids),
          ),
        )),
    );
    const open = await database
      .select({ graphUserId: reclaimActions.graphUserId })
      .from(reclaimActions)
      .where(
        and(
          eq(reclaimActions.tenantId, tenant.id),
          inArray(reclaimActions.graphUserId, ids),
          inArray(reclaimActions.status, [...OPEN_ACTIONS]),
        ),
      );
    for (const row of open) openUsers.add(row.graphUserId);
  }
  return planReclaim({
    findings: rows,
    users: new Map(users.map((u) => [u.graphId, u])),
    excluded: exclusionMatcher(tenant.findingExclusions),
    openUsers,
    skuName: await loadSkuNames(tenant.id, database),
    skuIds,
    groupKinds: includeGroupKinds
      ? await loadGroupKinds(database, tenant.id, groupIdsIn(users))
      : undefined,
  });
}

export async function loadRequestGroupAssignments(
  tenantId: string,
  userIds: string[],
) {
  if (!userIds.length) return new Map<string, ReturnType<typeof forUser>>();
  function forUser(
    licenses: (typeof tenantUsers.$inferSelect)["licenses"],
    kinds: Awaited<ReturnType<typeof loadGroupKinds>>,
  ) {
    return uniqueLicenses(licenses).flatMap((license) => {
      const assignment = assignmentCheck(license, kinds);
      return assignment.state === "group"
        ? [{ skuId: license.skuId, ...assignment }]
        : [];
    });
  }
  return withTenant(db, tenantId, async (session) => {
    const users = await session.query.tenantUsers.findMany({
      columns: { graphId: true, licenses: true },
      where: and(
        eq(tenantUsers.tenantId, tenantId),
        inArray(tenantUsers.graphId, userIds),
      ),
    });
    const kinds = await loadGroupKinds(session, tenantId, groupIdsIn(users));
    return new Map(
      users.map((user) => [user.graphId, forUser(user.licenses, kinds)]),
    );
  });
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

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
  input: { findingIds: string[]; confirmSeats: number | null },
): Promise<CreateResult> {
  const plan = await loadReclaimPlan(ctx.tenant, input.findingIds);
  try {
    return await withTenant(db, ctx.tenant.id, (session) =>
      session.transaction(async (tx) => {
        // Serialize request creation with disconnect and policy evaluation.
        await lockTenant(tx, ctx.tenant.id);
        return insertReclaimRequest(
          tx,
          ctx,
          connection,
          plan,
          input.confirmSeats,
        );
      }),
    );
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

/** Call inside the locked workspace transaction. Policies always queue. */
export async function insertReclaimRequest(
  tx: Db,
  ctx: { tenant: AccessContext["tenant"]; user: { oid: string } },
  connection: ReclaimConnectionRow,
  plan: ReclaimPlan,
  confirmSeats: number | null,
  policyId?: string,
): Promise<CreateResult> {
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
  const [current] = await tx
    .select()
    .from(reclaimConnections)
    .where(eq(reclaimConnections.tenantId, ctx.tenant.id))
    .for("share");
  if (current?.id !== connection.id || !current.consentedAt)
    return {
      ok: false,
      error: "Reclaim was disconnected meanwhile. Nothing was requested.",
    };
  const single = !policyId && current.approvalMode === "single_admin";
  if (single && confirmSeats !== totals.seats)
    return {
      ok: false,
      error: `Type ${totals.seats} to confirm removing ${totals.seats} license${totals.seats === 1 ? "" : "s"}.`,
    };
  const now = new Date();
  const [created] = await tx
    .insert(reclaimBatches)
    .values({
      tenantId: ctx.tenant.id,
      status: single ? "approved" : "pending_approval",
      approvalMode: current.approvalMode,
      policyId,
      requestedByOid: ctx.user.oid,
      ...(single && { decidedByOid: ctx.user.oid, decidedAt: now }),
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
      licenses: c.reclaimable.map(
        ({ skuId, monthlyCents, findingId, rule }) => ({
          skuId,
          monthlyCents,
          findingId,
          rule,
        }),
      ),
      monthlyCents: c.monthlyCents,
    })),
  );
  if (!single)
    await enqueueChatEvent(
      ctx.tenant,
      {
        kind: "reclaim",
        id: created!.id,
        users: ready.length,
        seats: totals.seats,
        monthly: fmtMoney(totals.monthlyCents, ctx.tenant.currency),
      },
      now,
      tx,
    );
  return {
    ok: true,
    batchId: created!.id,
    status: created!.status,
    users: ready.length,
  };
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
  confirmSeats?: number,
): Promise<DecisionResult> {
  const batch = await loadBatch(ctx.tenant.id, batchId);
  if (batch?.status !== "pending_approval")
    return {
      ok: false,
      error: "This request is no longer waiting for approval.",
    };
  if (batch.approvalMode === "single_admin" && confirmSeats !== batch.seats)
    return {
      ok: false,
      error: `Type ${batch.seats} to confirm the number of licenses.`,
    };
  if (
    batch.approvalMode === "two_person" &&
    batch.requestedByOid === ctx.user.oid
  )
    return {
      ok: false,
      error: "A different admin or owner must approve your request.",
    };
  if (expired(batch))
    return {
      ok: false,
      error: `This request is older than ${REQUEST_TTL_DAYS} days. Reject it and file a new one from the current findings.`,
    };
  const [updated] = await withTenant(db, ctx.tenant.id, (session) =>
    session
      .update(reclaimBatches)
      .set({
        status: "approved",
        decidedByOid: ctx.user.oid,
        decidedAt: new Date(),
      })
      .where(
        and(
          eq(reclaimBatches.id, batchId),
          eq(reclaimBatches.tenantId, ctx.tenant.id),
          eq(reclaimBatches.status, "pending_approval"),
        ),
      )
      .returning(),
  );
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
): Promise<DecisionResult> {
  const batch = await loadBatch(ctx.tenant.id, batchId);
  if (batch?.status === "running") {
    // Part-way through: the users not reached yet are left as they are.
    const stopped = await withTenant(db, ctx.tenant.id, (session) =>
      session.transaction(async (tx) => {
        await stopRunning(tx, [batchId]);
        return tx.query.reclaimBatches.findFirst({
          where: eq(reclaimBatches.id, batchId),
        });
      }),
    );
    return stopped
      ? { ok: true, batch: stopped }
      : { ok: false, error: "This request can no longer be stopped." };
  }
  if (batch?.status !== "pending_approval" && batch?.status !== "approved")
    return { ok: false, error: "This request can no longer be stopped." };
  const own = batch.requestedByOid === ctx.user.oid;
  const updated = await withTenant(db, ctx.tenant.id, (session) =>
    session.transaction(async (tx) => {
      const [row] = await tx
        .update(reclaimBatches)
        .set({
          status: own ? "cancelled" : "rejected",
          decidedByOid: ctx.user.oid,
          decidedAt: new Date(),
        })
        .where(
          and(
            eq(reclaimBatches.id, batchId),
            eq(reclaimBatches.tenantId, ctx.tenant.id),
            // An approved request that has not started can still be stopped.
            inArray(reclaimBatches.status, ["pending_approval", "approved"]),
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
    }),
  );
  if (!updated)
    return { ok: false, error: "This request can no longer be stopped." };
  return { ok: true, batch: updated };
}

export const loadBatch = async (
  tenantId: string,
  batchId: string,
): Promise<BatchRow | null> =>
  (await withTenant(db, tenantId, (session) =>
    session.query.reclaimBatches.findFirst({
      where: and(
        eq(reclaimBatches.id, batchId),
        eq(reclaimBatches.tenantId, tenantId),
      ),
    }),
  )) ?? null;

export const loadBatchActions = (tenantId: string, batchId: string) =>
  withTenant(db, tenantId, (session) =>
    session.query.reclaimActions.findMany({
      where: and(
        eq(reclaimActions.tenantId, tenantId),
        eq(reclaimActions.batchId, batchId),
      ),
      orderBy: [desc(reclaimActions.monthlyCents), reclaimActions.id],
    }),
  );

/** Open requests first, so a pending one never drops off the list. */
export const listBatches = (tenantId: string, limit = 50) =>
  withTenant(db, tenantId, (session) =>
    session.query.reclaimBatches.findMany({
      where: eq(reclaimBatches.tenantId, tenantId),
      orderBy: [
        desc(
          sql`${reclaimBatches.status} in ('pending_approval', 'approved', 'running')`,
        ),
        desc(reclaimBatches.createdAt),
      ],
      limit,
    }),
  );

/**
 * Stops requests that are part-way through: users not reached yet are
 * cancelled, and a request with no user mid-change is done. A run still
 * holding the request finds nothing left to claim and finishes it.
 */
async function stopRunning(tx: Tx, batchIds: string[]): Promise<void> {
  if (batchIds.length === 0) return;
  // Request rows before user rows, the order a run's write and requeue use.
  await tx
    .select({ id: reclaimBatches.id })
    .from(reclaimBatches)
    .where(inArray(reclaimBatches.id, batchIds))
    .orderBy(reclaimBatches.id)
    .for("update");
  await tx
    .update(reclaimActions)
    .set({ status: "cancelled" })
    .where(
      and(
        inArray(reclaimActions.batchId, batchIds),
        eq(reclaimActions.status, "queued"),
      ),
    );
  // finishedAt on a running request records the stop durably: a user in
  // flight that changed nothing is cancelled instead of queued again.
  await tx
    .update(reclaimBatches)
    .set({ finishedAt: sql`coalesce(${reclaimBatches.finishedAt}, now())` })
    .where(
      and(
        inArray(reclaimBatches.id, batchIds),
        eq(reclaimBatches.status, "running"),
      ),
    );
  await tx
    .update(reclaimBatches)
    .set({ status: "done" })
    .where(
      and(
        inArray(reclaimBatches.id, batchIds),
        eq(reclaimBatches.status, "running"),
        sql`not exists (select 1 from ${reclaimActions} where ${reclaimActions.batchId} = ${reclaimBatches.id} and ${reclaimActions.status} = 'removing')`,
      ),
    );
}

/**
 * Stops every request that is still open, on disconnect and for requests
 * past their time to live.
 */
export async function cancelOpenRequests(
  tenantId: string | null,
  olderThan?: Date,
): Promise<number> {
  return withTenant(db, tenantId, (session) =>
    session.transaction((tx) => cancelOpenRequestsIn(tx, tenantId, olderThan)),
  );
}

/**
 * The same inside a caller's transaction. Requests part-way through are
 * stopped too. A system cancellation names no decider, so the request is
 * never shown as cancelled by its approver.
 */
export async function cancelOpenRequestsIn(
  tx: Tx,
  tenantId: string | null,
  olderThan?: Date,
): Promise<number> {
  // One locked read of every open request: a run claims its lease with an
  // update on the same row, so it either commits first (and the request is
  // stopped here as running) or waits and then finds it cancelled. Reading
  // running and approved requests in two statements let a request that
  // started in between escape both.
  const open = await tx
    .select({
      id: reclaimBatches.id,
      status: reclaimBatches.status,
      createdAt: reclaimBatches.createdAt,
      decidedAt: reclaimBatches.decidedAt,
    })
    .from(reclaimBatches)
    .where(
      and(
        tenantId ? eq(reclaimBatches.tenantId, tenantId) : undefined,
        inArray(reclaimBatches.status, [
          "pending_approval",
          "approved",
          "running",
        ]),
      ),
    )
    .orderBy(reclaimBatches.id)
    .for("update");
  const old = (at: Date) => !olderThan || at < olderThan;
  const running = open
    .filter((b) => b.status === "running" && old(b.decidedAt ?? b.createdAt))
    .map((b) => b.id);
  const waiting = open
    .filter((b) => b.status !== "running" && old(b.createdAt))
    .map((b) => b.id);
  await stopRunning(tx, running);
  if (waiting.length > 0) {
    await tx
      .update(reclaimBatches)
      .set({ status: "cancelled", decidedByOid: null, decidedAt: new Date() })
      .where(inArray(reclaimBatches.id, waiting));
    await tx
      .update(reclaimActions)
      .set({ status: "cancelled" })
      .where(
        and(
          inArray(reclaimActions.batchId, waiting),
          eq(reclaimActions.status, "queued"),
        ),
      );
  }
  return waiting.length + running.length;
}

/**
 * Names for display only, looked up when a page renders and never stored:
 * affected users from the synced directory, members from the member list.
 * Someone no longer there shows as a former user or member.
 */
export async function reclaimNames(
  tenantId: string,
  graphUserIds: readonly string[],
  memberOids: readonly string[],
  showMissingUserId = false,
): Promise<{
  user: (graphUserId: string) => { name: string; upn: string | null };
  member: (oid: string | null) => string | null;
}> {
  const ids = [...new Set(graphUserIds)];
  const oids = [...new Set(memberOids)];
  const users =
    ids.length === 0
      ? []
      : await withTenant(db, tenantId, (session) =>
          session
            .select({
              graphId: tenantUsers.graphId,
              upn: tenantUsers.upn,
              displayName: tenantUsers.displayName,
            })
            .from(tenantUsers)
            .where(
              and(
                eq(tenantUsers.tenantId, tenantId),
                inArray(tenantUsers.graphId, ids),
              ),
            ),
        );
  const members =
    oids.length === 0
      ? []
      : await withTenant(db, tenantId, (session) =>
          session
            .select({
              oid: memberships.oid,
              name: memberships.name,
              email: memberships.email,
            })
            .from(memberships)
            .where(
              and(
                eq(memberships.tenantId, tenantId),
                inArray(memberships.oid, oids),
              ),
            ),
        );
  const byUser = new Map(users.map((u) => [u.graphId, u]));
  const byMember = new Map(
    members.map((m) => [m.oid, m.name?.trim() ? m.name : m.email]),
  );
  return {
    user: (graphUserId) => {
      const u = byUser.get(graphUserId);
      return u
        ? { name: u.displayName ?? u.upn, upn: u.displayName ? u.upn : null }
        : { name: showMissingUserId ? graphUserId : "Former user", upn: null };
    },
    member: (oid) => (oid ? (byMember.get(oid) ?? "A former member") : null),
  };
}
