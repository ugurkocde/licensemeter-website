import { and, count, eq, inArray } from "drizzle-orm";

import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { meteringConnections, reclaimBatches } from "~/server/db/schema";
import type { DowngradeSetup } from "~/server/downgrade";
import { listTokens } from "~/server/mcp/tokens";
import { loadReclaimConnection } from "~/server/reclaim/connection";
import { listUndoable } from "~/server/reclaim/undo";
import { deliverableRecipients } from "~/server/report/recipients";
import { listShareLinks } from "~/server/report/shareLinks";
import { loadSavingsTotals } from "~/server/savings/ledger";

type Tenant = { id: string; currency: string };

/** Reads what downgradeChanges needs for one workspace. Read-only. */
export async function loadDowngradeSetup(
  tenant: Tenant,
  now = new Date(),
): Promise<DowngradeSetup> {
  const [
    connection,
    batches,
    undoable,
    ledger,
    links,
    recipients,
    tokens,
    metering,
  ] = await Promise.all([
    loadReclaimConnection(tenant.id),
    withTenant(db, tenant.id, (session) =>
      session
        .select({ status: reclaimBatches.status, n: count() })
        .from(reclaimBatches)
        .where(
          and(
            eq(reclaimBatches.tenantId, tenant.id),
            inArray(reclaimBatches.status, [
              "pending_approval",
              "approved",
              "running",
            ]),
          ),
        )
        .groupBy(reclaimBatches.status),
    ),
    listUndoable(tenant.id, now),
    loadSavingsTotals(tenant.id, tenant.currency, now),
    listShareLinks(tenant.id),
    deliverableRecipients(tenant.id, "finance"),
    listTokens(tenant.id),
    withTenant(db, tenant.id, (session) =>
      session.query.meteringConnections.findFirst({
        where: eq(meteringConnections.tenantId, tenant.id),
        columns: { tenantId: true },
      }),
    ),
  ]);
  const batchCount = (...statuses: string[]) =>
    batches
      .filter((b) => statuses.includes(b.status))
      .reduce((sum, b) => sum + Number(b.n), 0);
  const live = (rows: { expiresAt: Date }[]) =>
    rows.filter((r) => r.expiresAt.getTime() > now.getTime()).length;
  return {
    currency: tenant.currency,
    reclaimConnected: connection !== null,
    reclaimPending: batchCount("pending_approval"),
    reclaimApproved: batchCount("approved", "running"),
    reclaimUndoable: undoable.length,
    realizedMonthlyCents: ledger.runRate,
    shareLinks: live(links.filter((l) => l.mode === "live")),
    snapshotLinks: live(links.filter((l) => l.mode === "snapshot")),
    financeRecipients: recipients.length,
    mcpTokens: live(tokens),
    meteringConnected: metering !== undefined,
  };
}
