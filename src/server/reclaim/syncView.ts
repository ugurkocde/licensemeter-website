import { and, eq, gte, inArray, or } from "drizzle-orm";

import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { reclaimActions } from "~/server/db/schema";
import type { GraphSubscribedSku, GraphUser } from "~/server/graph/types";

export type ReclaimChange = {
  kind: "removed" | "restored";
  graphUserId: string;
  /** With the disabled plans, for a restore. */
  licenses: { skuId: string; disabledPlans: string[] }[];
  /** When the change finished in Microsoft. */
  at: Date;
};

/**
 * License changes a reclaim made after a sync started reading Microsoft,
 * oldest first. That sync's view does not show them; without this it would
 * reopen findings a removal resolved and reverse its credit, or credit a
 * removal an undo already took back.
 */
export async function reclaimedSince(
  tenantId: string,
  since: Date,
): Promise<ReclaimChange[]> {
  const rows = await withTenant(db, tenantId, (session) =>
    session
      .select({
        graphUserId: reclaimActions.graphUserId,
        status: reclaimActions.status,
        removed: reclaimActions.removed,
        executedAt: reclaimActions.executedAt,
        undoneAt: reclaimActions.undoneAt,
      })
      .from(reclaimActions)
      .where(
        and(
          eq(reclaimActions.tenantId, tenantId),
          // A restore still in flight has not changed anything yet.
          inArray(reclaimActions.status, ["removed", "restoring", "restored"]),
          or(
            gte(reclaimActions.executedAt, since),
            gte(reclaimActions.undoneAt, since),
          ),
        ),
      ),
  );
  const changes: ReclaimChange[] = [];
  for (const r of rows) {
    const licenses = r.removed ?? [];
    if (r.executedAt && r.executedAt >= since)
      changes.push({
        kind: "removed",
        graphUserId: r.graphUserId,
        licenses,
        at: r.executedAt,
      });
    if (r.status === "restored" && r.undoneAt && r.undoneAt >= since)
      changes.push({
        kind: "restored",
        graphUserId: r.graphUserId,
        licenses,
        at: r.undoneAt,
      });
  }
  return changes.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/**
 * Applies those changes to the sync's Graph view in place, in order. A user
 * read before a removal still shows the license, so it leaves the user; a
 * user read before an undo lacks it, so it comes back. The subscriptions
 * were read once; a change that finished after that read returned is not in
 * their counts, so it moves one seat.
 */
export function applyReclaimed(
  users: GraphUser[],
  skus: GraphSubscribedSku[],
  changes: readonly ReclaimChange[],
  skusReadAt: Date,
): void {
  if (changes.length === 0) return;
  // Every change is applied on its own, in order, so a user in several
  // requests during one sync loses every license any of them removed.
  const usersById = new Map(users.map((u) => [u.id, u]));
  const skusById = new Map(skus.map((s) => [s.skuId.toLowerCase(), s]));
  for (const change of changes) {
    const ids = new Set(change.licenses.map((l) => l.skuId.toLowerCase()));
    const user = usersById.get(change.graphUserId);
    if (user && change.kind === "removed") {
      user.assignedLicenses = user.assignedLicenses.filter(
        (l) => !ids.has(l.skuId.toLowerCase()),
      );
      user.licenseAssignmentStates =
        user.licenseAssignmentStates?.filter(
          (s) => !ids.has(s.skuId.toLowerCase()),
        ) ?? null;
    }
    if (user && change.kind === "restored") {
      const held = new Set(
        user.assignedLicenses.map((l) => l.skuId.toLowerCase()),
      );
      for (const l of change.licenses) {
        if (held.has(l.skuId.toLowerCase())) continue;
        user.assignedLicenses.push({
          skuId: l.skuId,
          disabledPlans: l.disabledPlans,
        });
        user.licenseAssignmentStates = [
          ...(user.licenseAssignmentStates ?? []),
          {
            skuId: l.skuId,
            assignedByGroup: null,
            disabledPlans: l.disabledPlans,
            state: "Active",
          },
        ];
      }
    }
    if (change.at < skusReadAt) continue;
    for (const id of ids) {
      const sku = skusById.get(id);
      if (!sku) continue;
      sku.consumedUnits = Math.max(
        0,
        sku.consumedUnits + (change.kind === "removed" ? -1 : 1),
      );
    }
  }
}
