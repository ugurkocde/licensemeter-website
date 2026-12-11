import { and, desc, eq, gte, lt } from "drizzle-orm";

import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { snapshots } from "~/server/db/schema";
import type { Entitlement } from "~/server/entitlement";
import { historyStartDay, showHistoryHint } from "~/server/history";

export type WasteHistory = {
  /** Newest first, never older than the workspace's history window. */
  rows: (typeof snapshots.$inferSelect)[];
  /**
   * True when snapshots older than the plan's window exist: the cue for the
   * "Showing the last 12 months" line. Independent of `limit`.
   */
  cutOff: boolean;
};

/**
 * The one way to read a workspace's snapshot time series for a chart, a
 * comparison or an export. It only narrows what is read: rows outside the
 * window stay in the table. Lookups of the current state (the latest snapshot)
 * and everything that writes snapshots do not belong here.
 */
export async function loadWasteHistory(
  tenantId: string,
  entitlement: Pick<Entitlement, "features">,
  options: { now?: Date; limit?: number } = {},
): Promise<WasteHistory> {
  const { now = new Date(), limit } = options;
  const startDay = historyStartDay(entitlement, now);

  const rows = await withTenant(db, tenantId, (session) =>
    session.query.snapshots.findMany({
      where: and(
        eq(snapshots.tenantId, tenantId),
        gte(snapshots.day, startDay),
      ),
      orderBy: desc(snapshots.day),
      limit,
    }),
  );

  // Plans with the full window never see the hint, so they skip the second
  // query. A short window always checks: a read that filled its limit says
  // nothing about what lies beyond the window.
  if (!showHistoryHint(entitlement, true)) return { rows, cutOff: false };

  const [older] = await withTenant(db, tenantId, (session) =>
    session
      .select({ day: snapshots.day })
      .from(snapshots)
      .where(and(eq(snapshots.tenantId, tenantId), lt(snapshots.day, startDay)))
      .limit(1),
  );
  return { rows, cutOff: showHistoryHint(entitlement, older !== undefined) };
}
