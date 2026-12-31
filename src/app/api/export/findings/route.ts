import { NextResponse, type NextRequest } from "next/server";

import { apiAccess } from "~/server/access";
import { audit } from "~/server/audit";
import { centsToDecimal, csvResponse, toCsv } from "~/server/csv";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { findingExportQuery } from "~/server/findingQuery";

export const GET = async (req: NextRequest) => {
  const ctx = await apiAccess("viewer");
  if (!ctx)
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const filters = findingExportQuery(ctx, req.nextUrl.searchParams, "csv");
  if (!filters)
    return NextResponse.json(
      { error: "invalid findings filter" },
      { status: 400 },
    );

  return withTenant(db, ctx.tenant.id, async () => {
    const rows = await db.query.findings.findMany({
      where: filters.listWhere,
      orderBy: filters.orderBy,
    });

    const csv = toCsv([
      [
        "Rule",
        "Title",
        "User",
        "SKU",
        `Monthly impact (${ctx.tenant.currency})`,
        "Status",
        "Remediation status",
        "Assignee membership ID",
        "Due date",
        "Ticket URL",
        "Workflow note",
        "First seen",
        "Last seen",
        "Synced from on-premises AD",
      ],
      ...rows.map((f) => {
        const detail = f.detail as {
          upn?: string;
          onPremisesSynced?: boolean;
        };
        return [
          f.rule,
          f.title,
          detail.upn ?? "",
          f.skuId ?? "",
          centsToDecimal(f.monthlyImpactCents),
          f.status,
          f.remediationStatus,
          f.assigneeMembershipId ?? "",
          f.dueDate ?? "",
          f.ticketUrl ?? "",
          f.workflowNote ?? "",
          f.firstSeenAt.toISOString().slice(0, 10),
          f.lastSeenAt.toISOString().slice(0, 10),
          detail.onPremisesSynced ? "Yes" : "",
        ];
      }),
    ]);
    await audit(ctx, "export_findings_csv", { rows: rows.length });
    return csvResponse("licensemeter-findings.csv", csv);
  });
};
