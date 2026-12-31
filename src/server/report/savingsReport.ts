import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { workspaceLabel } from "~/lib/format";
import { checkLogo, getBranding } from "~/server/billing/branding";
import { db } from "~/server/db";
import { findings, savingsLedger, type TenantRow } from "~/server/db/schema";
import { withTenant } from "~/server/db/tenant";
import type { Entitlement } from "~/server/entitlement";
import { SKU_CATALOG } from "~/server/graph/skuCatalog";
import {
  loadRealizedSavingsTotal,
  loadSavingsTotals,
  realizedSavingsScope,
} from "~/server/savings/ledger";

export async function loadSavingsReport(
  tenant: TenantRow,
  month: string,
  entitlement: Entitlement,
  now = new Date(),
) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
    throw new Error("Invalid savings report month");
  const start = new Date(`${month}-01T00:00:00Z`);
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);

  return withTenant(db, tenant.id, async () => {
    const [monthCents, totals, [waste], actions, branding] = await Promise.all([
      loadRealizedSavingsTotal(tenant.id, tenant.currency, start, end),
      loadSavingsTotals(tenant.id, tenant.currency, end),
      db
        .select({
          cents: sql<number>`coalesce(sum(${findings.monthlyImpactCents}), 0)::float8`,
        })
        .from(findings)
        .where(
          and(
            eq(findings.tenantId, tenant.id),
            inArray(findings.status, ["open", "acknowledged"]),
          ),
        ),
      db
        .select({
          product: savingsLedger.product,
          skuId: savingsLedger.skuId,
          vendor: savingsLedger.vendor,
          seats: savingsLedger.seats,
          monthlyCents: savingsLedger.monthlyCents,
        })
        .from(savingsLedger)
        .where(
          and(
            realizedSavingsScope(tenant.id, tenant.currency, start, end),
            gt(savingsLedger.monthlyCents, 0),
          ),
        )
        .orderBy(desc(savingsLedger.monthlyCents), desc(savingsLedger.id))
        .limit(5),
      getBranding(tenant, entitlement),
    ]);
    return {
      month,
      monthLabel: new Intl.DateTimeFormat("en-GB", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(start),
      asOf: now.toISOString().slice(0, 10),
      workspace: workspaceLabel(tenant),
      currency: tenant.currency,
      monthCents,
      toDateCents: totals.cumulative,
      annualCents: totals.runRate * 12,
      wasteCents: waste?.cents ?? 0,
      actions: actions.map(
        ({ product, skuId, vendor, seats, monthlyCents }) => ({
          product: product?.trim()
            ? product
            : (SKU_CATALOG[skuId?.toLowerCase() ?? ""]?.name ?? vendor),
          seats,
          monthlyCents,
        }),
      ),
      branding: branding && {
        ...branding,
        logo:
          branding.logo && checkLogo(branding.logo).ok ? branding.logo : null,
      },
    };
  });
}

export type SavingsReportData = Awaited<ReturnType<typeof loadSavingsReport>>;
