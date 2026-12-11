import { and, desc, eq, gt, gte, inArray, sql } from "drizzle-orm";
import { workspaceLabel } from "~/lib/format";
import { checkLogo, getBranding } from "~/server/billing/branding";
import { db } from "~/server/db";
import { findings, savingsLedger, type TenantRow } from "~/server/db/schema";
import { withTenant } from "~/server/db/tenant";
import type { Entitlement } from "~/server/entitlement";
import { savingsMeasures, savingsScope } from "./savingsMeasures";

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
    const [totals, [waste], actions, branding] = await Promise.all([
      savingsMeasures(tenant, start, end),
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
          vendor: savingsLedger.vendor,
          seats: savingsLedger.seats,
          monthlyCents: savingsLedger.monthlyCents,
        })
        .from(savingsLedger)
        .where(
          and(
            savingsScope(tenant, end),
            gte(savingsLedger.realizedAt, start),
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
      ...totals,
      annualCents: totals.toDateCents * 12,
      wasteCents: waste?.cents ?? 0,
      actions: actions.map(({ product, vendor, seats, monthlyCents }) => ({
        product: product?.trim() ? product : vendor,
        seats,
        monthlyCents,
      })),
      branding: branding && {
        ...branding,
        logo:
          branding.logo && checkLogo(branding.logo).ok ? branding.logo : null,
      },
    };
  });
}

export type SavingsReportData = Awaited<ReturnType<typeof loadSavingsReport>>;
