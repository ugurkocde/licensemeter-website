import { and, eq, gte, inArray } from "drizzle-orm";

import { db } from "~/server/db";
import { reclaimActions } from "~/server/db/schema";
import type { GraphSubscribedSku, GraphUser } from "~/server/graph/types";

export type ReclaimChange = {
  graphUserId: string;
  skuIds: string[];
  executedAt: Date;
};

/**
 * Licenses a reclaim removed after a sync started reading Microsoft. That
 * sync's view still shows them, and without this it would reopen the
 * findings the reclaim resolved and treat the reclaim credit as a returned
 * seat.
 */
export async function reclaimedSince(
  tenantId: string,
  since: Date,
): Promise<ReclaimChange[]> {
  const rows = await db
    .select({
      graphUserId: reclaimActions.graphUserId,
      removed: reclaimActions.removed,
      executedAt: reclaimActions.executedAt,
    })
    .from(reclaimActions)
    .where(
      and(
        eq(reclaimActions.tenantId, tenantId),
        inArray(reclaimActions.status, ["removed"]),
        gte(reclaimActions.executedAt, since),
      ),
    );
  return rows.map((r) => ({
    graphUserId: r.graphUserId,
    skuIds: (r.removed ?? []).map((l) => l.skuId),
    executedAt: r.executedAt ?? since,
  }));
}

/**
 * Applies those removals to the sync's Graph view in place. A user read
 * before the removal still shows the license, so it leaves the user. The
 * subscriptions were read once; a removal that finished after that read
 * returned is not in their counts, so its seat counts as free.
 */
export function applyReclaimed(
  users: GraphUser[],
  skus: GraphSubscribedSku[],
  changes: readonly ReclaimChange[],
  skusReadAt: Date,
): void {
  if (changes.length === 0) return;
  // One user can be in several requests during a sync: union their SKUs.
  const byUser = new Map<string, Set<string>>();
  for (const c of changes) {
    const set = byUser.get(c.graphUserId) ?? new Set<string>();
    for (const s of c.skuIds) set.add(s.toLowerCase());
    byUser.set(c.graphUserId, set);
  }
  const freed = new Map<string, number>();
  for (const change of changes) {
    if (change.executedAt < skusReadAt) continue;
    for (const skuId of change.skuIds)
      freed.set(skuId.toLowerCase(), (freed.get(skuId.toLowerCase()) ?? 0) + 1);
  }
  for (const user of users) {
    const gone = byUser.get(user.id);
    if (!gone) continue;
    user.assignedLicenses = user.assignedLicenses.filter(
      (l) => !gone.has(l.skuId.toLowerCase()),
    );
    user.licenseAssignmentStates =
      user.licenseAssignmentStates?.filter(
        (s) => !gone.has(s.skuId.toLowerCase()),
      ) ?? null;
  }
  for (const sku of skus) {
    const n = freed.get(sku.skuId.toLowerCase());
    if (n) sku.consumedUnits = Math.max(0, sku.consumedUnits - n);
  }
}
