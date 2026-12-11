import { and, eq, inArray } from "drizzle-orm";

import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { reclaimActions, reclaimBatches, tenants } from "~/server/db/schema";
import { hasFeature, type Entitlement } from "~/server/entitlement";
import { loadEntitlement } from "~/server/entitlementStore";
import { lockTenant } from "~/server/sync/lockTenant";

type EntitlementFor = (
  tenant: typeof tenants.$inferSelect,
  now: Date,
) => Promise<Entitlement>;

/**
 * Cancels reclaim requests still waiting for approval in workspaces whose
 * plan no longer includes reclaim: they can no longer be approved, so they
 * should not sit as pending. Approved and running requests are left alone,
 * because an approval given on Pro may finish after a downgrade. A system
 * cancellation names no decider. Returns the number of requests cancelled.
 */
export async function cancelPendingWithoutReclaim(
  now = new Date(),
  entitlementFor: EntitlementFor = loadEntitlement,
): Promise<number> {
  // System scope: discover workspace candidates for the downgrade sweep.
  const pending = await db
    .select({ id: reclaimBatches.id, tenantId: reclaimBatches.tenantId })
    .from(reclaimBatches)
    .where(eq(reclaimBatches.status, "pending_approval"));
  // Requests are captured before the plan is read: one filed later, after an
  // upgrade, is not in this list and is kept.
  const byTenant = new Map<string, string[]>();
  for (const { id, tenantId } of pending)
    byTenant.set(tenantId, [...(byTenant.get(tenantId) ?? []), id]);
  let cancelled = 0;
  for (const [tenantId, batchIds] of byTenant) {
    const tenant = await withTenant(db, tenantId, (session) =>
      session.query.tenants.findFirst({
        where: eq(tenants.id, tenantId),
      }),
    );
    if (!tenant) continue;
    if (hasFeature(await entitlementFor(tenant, now), "reclaim")) continue;
    cancelled += await withTenant(db, tenantId, (session) =>
      session.transaction(async (tx) => {
        // The workspace lock that disconnecting and filing take, so this never
        // interleaves with them.
        await lockTenant(tx, tenantId);
        // Only rows still pending: an approval that committed first wins.
        const rows = await tx
          .update(reclaimBatches)
          .set({ status: "cancelled", decidedByOid: null, decidedAt: now })
          .where(
            and(
              eq(reclaimBatches.tenantId, tenantId),
              inArray(reclaimBatches.id, batchIds),
              eq(reclaimBatches.status, "pending_approval"),
            ),
          )
          .returning({ id: reclaimBatches.id });
        if (rows.length > 0)
          await tx
            .update(reclaimActions)
            .set({ status: "cancelled" })
            .where(
              and(
                inArray(
                  reclaimActions.batchId,
                  rows.map((r) => r.id),
                ),
                eq(reclaimActions.status, "queued"),
              ),
            );
        return rows.length;
      }),
    );
  }
  return cancelled;
}
