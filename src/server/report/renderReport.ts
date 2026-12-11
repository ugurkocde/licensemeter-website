import { renderToBuffer } from "@react-pdf/renderer";
import { and, desc, eq, inArray } from "drizzle-orm";

import { fmtDate, fmtMoney, workspaceLabel } from "~/lib/format";
import { isRightSizingRule, RULE_META } from "~/lib/rules";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { findings, tenants } from "~/server/db/schema";
import type { ReportBranding } from "~/server/report/brandStyle";
import { reportFilename } from "~/server/report/filename";
import { WasteReport } from "~/server/report/WasteReport";
import type { WasteRuleId } from "~/server/types";
import { comparableWaste } from "~/server/waste/spend";
import { loadLicenseSpend } from "~/server/waste/spendStore";

export type WasteReportPdf = {
  buffer: Buffer;
  /** licensemeter-report-<workspace-slug-or-id>-<yyyy-mm>.pdf */
  filename: string;
  /** Standing totals as rendered into the PDF, reused for email subject/body. */
  monthlySpendCents: number;
  monthlyWasteCents: number;
  openFindings: number;
};

/**
 * Loads a tenant's license data and renders the branded waste-report PDF,
 * shared by the authenticated export route and the monthly report cron. The
 * caller resolves `branding` (getBranding), so the plan check lives in one
 * place; null renders the LicenseMeter report.
 */
export const renderWasteReportPdf = async (
  tenantId: string,
  branding: ReportBranding | null = null,
  options: { includeRightSizeDetails?: boolean } = {},
): Promise<WasteReportPdf> => {
  const includeRightSizeDetails = options.includeRightSizeDetails ?? false;
  const tenant = await withTenant(db, tenantId, (session) =>
    session.query.tenants.findFirst({
      where: eq(tenants.id, tenantId),
    }),
  );
  if (!tenant) throw new Error(`unknown tenant ${tenantId}`);
  const currency = tenant.currency;

  const [{ spend }, open] = await Promise.all([
    loadLicenseSpend(tenantId),
    withTenant(db, tenantId, (session) =>
      session.query.findings.findMany({
        where: and(
          eq(findings.tenantId, tenantId),
          inArray(findings.status, ["open", "acknowledged"]),
        ),
        orderBy: desc(findings.monthlyImpactCents),
      }),
    ),
  ]);

  const monthlySpend = spend.totalCents;
  const uncappedWaste = open.reduce((sum, f) => sum + f.monthlyImpactCents, 0);
  const monthlyWaste = comparableWaste(uncappedWaste, monthlySpend);
  const capAdjustment = monthlyWaste - uncappedWaste;

  const byRule = new Map<WasteRuleId, { count: number; impact: number }>();
  for (const f of open) {
    const agg = byRule.get(f.rule) ?? { count: 0, impact: 0 };
    agg.count += 1;
    agg.impact += f.monthlyImpactCents;
    byRule.set(f.rule, agg);
  }

  const buffer = await renderToBuffer(
    WasteReport({
      branding,
      data: {
        tenantName: workspaceLabel(tenant),
        generatedOn: fmtDate(new Date()),
        monthlySpend: fmtMoney(monthlySpend, currency),
        monthlyWaste: `${fmtMoney(monthlyWaste, currency)}/mo`,
        annualWaste: fmtMoney(monthlyWaste * 12, currency),
        openFindings: open.length,
        byRule: [...byRule.entries()]
          .sort((a, b) => b[1].impact - a[1].impact)
          .map(([rule, agg]) => ({
            label: RULE_META[rule].label,
            count: agg.count,
            impact:
              agg.impact > 0 ? `${fmtMoney(agg.impact, currency)}/mo` : "-",
          })),
        capAdjustment:
          capAdjustment < 0
            ? `${fmtMoney(capAdjustment, currency)}/mo`
            : undefined,
        topFindings: (includeRightSizeDetails
          ? open
          : open.filter((f) => !isRightSizingRule(f.rule))
        )
          .slice(0, 12)
          .map((f) => ({
            title: f.title,
            impact:
              f.monthlyImpactCents > 0
                ? `${fmtMoney(f.monthlyImpactCents, currency)}/mo`
                : "-",
          })),
      },
    }),
  );

  return {
    buffer,
    filename: reportFilename(tenant, new Date()),
    monthlySpendCents: monthlySpend,
    monthlyWasteCents: monthlyWaste,
    openFindings: open.length,
  };
};
