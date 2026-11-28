import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";

import type { AccessContext } from "~/server/access";
import { audit } from "~/server/audit";
import { db } from "~/server/db";
import {
  findings,
  reclaimActions,
  savingsLedger,
  tenantUsers,
} from "~/server/db/schema";
import { msGraphClientForTenant } from "~/server/graph/msConnection";
import { lockTenantForWorkspaceUpdate } from "~/server/sync/lockTenant";
import type { UserLicense } from "~/server/types";
import {
  loadReclaimConnection,
  reclaimCredentialOf,
  reclaimReady,
} from "./connection";
import {
  assignLicense,
  reclaimErrorText,
  reclaimToken,
  ReclaimWriteError,
} from "./graph";

export type UndoResult = { ok: true } | { ok: false; error: string };

const UNDO_BUDGET_MS = 60_000;

/** Removals of this workspace that can still be undone, newest first. */
export const listUndoable = (tenantId: string, now = new Date()) =>
  db.query.reclaimActions.findMany({
    where: and(
      eq(reclaimActions.tenantId, tenantId),
      eq(reclaimActions.status, "removed"),
      gt(reclaimActions.undoUntil, now),
    ),
    orderBy: [desc(reclaimActions.executedAt)],
    limit: 100,
  });

/**
 * Gives a user back exactly the licenses a reclaim removed, with the same
 * disabled service plans, within 14 days. It deliberately needs no paid
 * plan: a restore must never be stuck behind a downgrade. It needs the
 * reclaim connection, because only that app may write licenses.
 *
 * A failed attempt leaves the removal in place and undoable, with the
 * reason, so the admin can fix the cause (a free seat, for example) and try
 * again inside the window.
 */
export async function undoReclaimAction(
  ctx: AccessContext,
  actionId: string,
): Promise<UndoResult> {
  const now = new Date();
  const connection = await loadReclaimConnection(ctx.tenant.id);
  if (!reclaimReady(connection, ctx.tenant.tid))
    return {
      ok: false,
      error:
        "Reclaim write access is not connected, so LicenseMeter cannot restore the license. Assign it again in the Microsoft 365 admin center.",
    };
  const [action] = await db
    .update(reclaimActions)
    .set({ status: "restoring", error: null })
    .where(
      and(
        eq(reclaimActions.id, actionId),
        eq(reclaimActions.tenantId, ctx.tenant.id),
        eq(reclaimActions.status, "removed"),
        gt(reclaimActions.undoUntil, now),
      ),
    )
    .returning();
  if (!action)
    return {
      ok: false,
      error: "This removal can no longer be undone here.",
    };
  const back = async (error: string): Promise<UndoResult> => {
    await db
      .update(reclaimActions)
      .set({ status: "removed", error })
      .where(eq(reclaimActions.id, action.id));
    return { ok: false, error };
  };
  const removed = action.removed ?? [];
  if (removed.length === 0)
    return back(
      "LicenseMeter has no record of what was removed for this user.",
    );

  const deadline = Date.now() + UNDO_BUDGET_MS;
  let addLicenses = removed;
  try {
    const token = await reclaimToken(reclaimCredentialOf(connection));
    const reader = await msGraphClientForTenant(ctx.tenant, deadline);
    const live = await reader.getUserLicenses(action.graphUserId);
    if (!live) return back("The user no longer exists in Microsoft Entra.");
    const held = new Set(
      live.assignedLicenses.map((l) => l.skuId.toLowerCase()),
    );
    // A license someone assigned again by hand stays as it is.
    addLicenses = removed.filter((l) => !held.has(l.skuId.toLowerCase()));
    if (addLicenses.length > 0) {
      const skus = await reader.getSubscribedSkus();
      const full = addLicenses.find((l) => {
        const sku = skus.find(
          (s) => s.skuId.toLowerCase() === l.skuId.toLowerCase(),
        );
        // Seats in their grace period ("warning") can still be assigned.
        return (
          !sku ||
          sku.prepaidUnits.enabled +
            sku.prepaidUnits.warning -
            sku.consumedUnits <
            1
        );
      });
      if (full)
        return back(
          "No free license is available to restore. Free or buy one seat in Microsoft 365, then undo again.",
        );
      try {
        await assignLicense(
          token,
          action.graphUserId,
          { addLicenses, removeLicenses: [] },
          deadline,
        );
      } catch (err) {
        // A definite refusal stands. Otherwise the answer may have been
        // lost after Microsoft applied it: ask again.
        if (
          err instanceof ReclaimWriteError &&
          ![429, 503, 504].includes(err.status)
        )
          throw err;
        const again = await reader
          .getUserLicenses(action.graphUserId)
          .catch(() => null);
        const back = new Set(
          again?.assignedLicenses.map((l) => l.skuId.toLowerCase()),
        );
        if (!addLicenses.every((l) => back.has(l.skuId.toLowerCase())))
          throw err;
      }
    }
  } catch (err) {
    console.error(
      "[reclaim] undo failed:",
      err instanceof Error ? err.message : String(err),
    );
    return back(
      err instanceof ReclaimWriteError
        ? err.message
        : `Nothing was restored: ${reclaimErrorText(err)}`,
    );
  }

  const save = async () => {
    await db.transaction(async (tx) => {
      // The lock the sync's analysis takes, so a sync and an undo never
      // reconcile the same seat at once.
      await lockTenantForWorkspaceUpdate(tx, ctx.tenant.id);
      await tx
        .update(reclaimActions)
        .set({
          status: "restored",
          error: null,
          undoneAt: now,
          undoneByOid: ctx.user.oid,
        })
        .where(eq(reclaimActions.id, action.id));
      // The saving did not happen after all.
      if (action.ledgerEntryIds.length > 0)
        await tx
          .update(savingsLedger)
          .set({
            reversedAt: sql`greatest(${savingsLedger.realizedAt}, ${now.toISOString()}::timestamptz)`,
          })
          .where(
            and(
              eq(savingsLedger.tenantId, ctx.tenant.id),
              inArray(savingsLedger.id, action.ledgerEntryIds),
              sql`${savingsLedger.reversedAt} is null`,
            ),
          );
      // Findings this removal resolved are open again until the next sync.
      if (action.executedAt)
        await tx
          .update(findings)
          .set({ status: "open", resolvedAt: null, resolutionReason: null })
          .where(
            and(
              eq(findings.tenantId, ctx.tenant.id),
              eq(findings.graphUserId, action.graphUserId),
              eq(findings.status, "resolved"),
              eq(findings.resolutionReason, "license_removed"),
              eq(findings.resolvedAt, action.executedAt),
            ),
          );
      const stored = await tx.query.tenantUsers.findFirst({
        where: and(
          eq(tenantUsers.tenantId, ctx.tenant.id),
          eq(tenantUsers.graphId, action.graphUserId),
        ),
        columns: { licenses: true },
      });
      if (stored) {
        const has = new Set(stored.licenses.map((l) => l.skuId.toLowerCase()));
        const restored: UserLicense[] = removed
          .filter((l) => !has.has(l.skuId.toLowerCase()))
          .map((l) => ({
            skuId: l.skuId,
            assignedByGroup: null,
            assignedVia: [null],
            disabledPlans: l.disabledPlans,
            state: "Active",
          }));
        await tx
          .update(tenantUsers)
          .set({ licenses: [...stored.licenses, ...restored] })
          .where(
            and(
              eq(tenantUsers.tenantId, ctx.tenant.id),
              eq(tenantUsers.graphId, action.graphUserId),
            ),
          );
      }
    });
  };
  try {
    await save().catch(save);
  } catch (err) {
    // Microsoft has the license back. Record that much; the next sync sees
    // the returned seat and reverses the saving on its own.
    console.error(
      "[reclaim] saving an undo failed:",
      err instanceof Error ? err.message : String(err),
    );
    await db
      .update(reclaimActions)
      .set({
        status: "restored",
        error: null,
        undoneAt: now,
        undoneByOid: ctx.user.oid,
      })
      .where(eq(reclaimActions.id, action.id));
  }
  await audit(ctx, "reclaim_undone", {
    actionId: action.id,
    batchId: action.batchId,
    licenses: removed.map((l) => l.skuId),
    reassigned: addLicenses.length,
  });
  return { ok: true };
}
