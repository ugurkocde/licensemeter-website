import { and, count, eq, inArray } from "drizzle-orm";

import { hasStoredBranding } from "~/server/billing/branding";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import {
  chatIntegrations,
  meteringConnections,
  reclaimBatches,
  reclaimPolicies,
  type TenantRow,
} from "~/server/db/schema";
import type { DowngradeSetup } from "~/server/downgrade";
import { listTokens } from "~/server/mcp/tokens";
import { loadReclaimConnection } from "~/server/reclaim/connection";
import { listUndoable } from "~/server/reclaim/undo";
import { deliverableRecipients } from "~/server/report/recipients";
import { listShareLinks } from "~/server/report/shareLinks";
import { loadSavingsTotals } from "~/server/savings/ledger";

type Tenant = Pick<
  TenantRow,
  | "id"
  | "currency"
  | "mspAccountId"
  | "brandName"
  | "brandColor"
  | "brandLogo"
  | "brandFooter"
>;

/** Reads what downgradeChanges needs for one workspace. Read-only. */
export async function loadDowngradeSetup(
  tenant: Tenant,
  now = new Date(),
): Promise<DowngradeSetup> {
  const [
    connection,
    batches,
    undoable,
    policies,
    ledger,
    links,
    recipients,
    chatRows,
    brandingSet,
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
    withTenant(db, tenant.id, (session) =>
      session
        .select({ n: count() })
        .from(reclaimPolicies)
        .where(
          and(
            eq(reclaimPolicies.tenantId, tenant.id),
            eq(reclaimPolicies.enabled, true),
          ),
        ),
    ),
    loadSavingsTotals(tenant.id, tenant.currency, now),
    listShareLinks(tenant.id),
    deliverableRecipients(tenant.id, "finance"),
    withTenant(db, tenant.id, (session) =>
      session
        .select({ n: count() })
        .from(chatIntegrations)
        .where(
          and(
            eq(chatIntegrations.tenantId, tenant.id),
            eq(chatIntegrations.enabled, true),
          ),
        ),
    ),
    hasStoredBranding(tenant),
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
    reclaimPolicies: Number(policies[0]?.n ?? 0),
    realizedMonthlyCents: ledger.runRate,
    shareLinks: live(links.filter((l) => l.mode === "live")),
    snapshotLinks: live(links.filter((l) => l.mode === "snapshot")),
    financeRecipients: recipients.length,
    chatIntegrations: Number(chatRows[0]?.n ?? 0),
    brandingSet,
    mcpTokens: live(tokens),
    meteringConnected: metering !== undefined,
  };
}
