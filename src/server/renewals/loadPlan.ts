import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";

import type { SkuTermSetting } from "~/lib/renewalTerm";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import {
  findings,
  renewalSkuTerms,
  vendorRenewals,
  type TenantRow,
} from "~/server/db/schema";
import { vendorLabel } from "~/server/waste/spend";
import { loadLicenseSpend } from "~/server/waste/spendStore";
import { buildRenewalPlan, PLAN_RULES, type RenewalPlan } from "./plan";

type PlanTenant = Pick<
  TenantRow,
  | "id"
  | "renewalBufferPct"
  | "concealedNames"
  | "activitySignal"
  | "usageReportUnavailable"
>;

/**
 * Per-user activity is hidden or missing when report names are concealed,
 * the last sync or import had no per-user activity signal ("none", which a
 * CSV import without a usage file also records), or the usage report was
 * unavailable. Inactivity findings then undercount reclaimable seats, so the
 * cut is a floor and the plan is labeled a conservative estimate. Only a
 * workspace with no signal stored at all (null) is not.
 */
export const usageConcealedOf = (tenant: PlanTenant): boolean =>
  tenant.concealedNames === true ||
  tenant.usageReportUnavailable === true ||
  tenant.activitySignal === "none" ||
  tenant.activitySignal === "unknown";

/** Everything the plan needs for one workspace. */
export async function loadRenewalPlan(
  tenant: PlanTenant,
  now = new Date(),
  /** Inventory a page already loaded, so it is not read twice. */
  preloaded?: Awaited<ReturnType<typeof loadLicenseSpend>>,
): Promise<RenewalPlan> {
  const [{ skus, prices, spend }, contracts, terms] = await Promise.all([
    preloaded ?? loadLicenseSpend(tenant.id),
    withTenant(db, tenant.id, (session) =>
      session.query.vendorRenewals.findMany({
        where: eq(vendorRenewals.tenantId, tenant.id),
        columns: {
          id: true,
          vendor: true,
          contractName: true,
          renewalDate: true,
          noticeDays: true,
          skuIds: true,
          targetSeats: true,
        },
      }),
    ),
    withTenant(db, tenant.id, (session) =>
      session.query.renewalSkuTerms.findMany({
        where: eq(renewalSkuTerms.tenantId, tenant.id),
        columns: { skuId: true, term: true, monthlyAlerts: true },
      }),
    ),
  ]);
  // Findings are read only when some renewal can still be sized: no upcoming
  // contract and no upcoming subscription date means the plan is empty.
  const today = now.toISOString().slice(0, 10);
  const sizable =
    contracts.some((c) => c.renewalDate >= today) ||
    skus.some(
      (s) =>
        s.nextLifecycleAt !== null &&
        s.nextLifecycleAt.toISOString().slice(0, 10) >= today,
    );
  // Only the rules the plan reads (shelfware and plan hints, often the bulk
  // of a large tenant's findings, are never transferred) and only the parts
  // of each detail it reads.
  const open = sizable
    ? await withTenant(db, tenant.id, (session) =>
        session
          .select({
            rule: findings.rule,
            graphUserId: findings.graphUserId,
            skuId: findings.skuId,
            detail: sql<Record<string, unknown>>`jsonb_build_object(
          'licenses', jsonb_path_query_array(${findings.detail}, '$.licenses[*].skuId'),
          'redundantSkuIds', ${findings.detail}->'redundantSkuIds',
          'upn', ${findings.detail}->'upn',
          'products', ${findings.detail}->'products',
          'provider', ${findings.detail}->'provider'
        )`,
          })
          .from(findings)
          .where(
            and(
              eq(findings.tenantId, tenant.id),
              inArray(findings.status, ["open", "acknowledged"]),
              inArray(findings.rule, PLAN_RULES),
            ),
          ),
      )
    : [];
  const priceBySku = new Map(prices.map((p) => [p.skuId, p.monthlyPriceCents]));
  return buildRenewalPlan({
    skus,
    contracts,
    findings: open,
    priceCents: (skuId) => priceBySku.get(skuId) ?? 0,
    vendorProducts: spend.rows
      .filter((row) => row.vendor !== "microsoft")
      .map((row) => ({
        key: row.skuId,
        vendor: vendorLabel(row.vendor),
        product: row.name,
        seats: row.seats,
        priceCents: row.priceCents,
      })),
    terms: new Map<string, SkuTermSetting>(
      terms.map((t) => [
        t.skuId,
        { term: t.term, monthlyAlerts: t.monthlyAlerts },
      ]),
    ),
    bufferPct: tenant.renewalBufferPct,
    usageConcealed: usageConcealedOf(tenant),
    now,
  });
}
