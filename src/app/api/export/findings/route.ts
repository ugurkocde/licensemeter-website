import { and, desc, eq, ne } from "drizzle-orm";
import { NextResponse } from "next/server";

import { apiAccess } from "~/server/access";
import { audit } from "~/server/audit";
import { centsToDecimal, csvResponse, toCsv } from "~/server/csv";
import { db } from "~/server/db";
import { findings } from "~/server/db/schema";
import { withTenant } from "~/server/db/tenant";
import { hasFeature } from "~/server/entitlement";

export const GET = async () => {
  const ctx = await apiAccess("viewer");
  if (!ctx)
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  return withTenant(db, ctx.tenant.id, async () => {
    const canRightSize = hasFeature(ctx.entitlement, "rightSizing");
    const rows = await db.query.findings.findMany({
      where: and(
        eq(findings.tenantId, ctx.tenant.id),
        canRightSize ? undefined : ne(findings.rule, "right_size"),
      ),
      orderBy: desc(findings.monthlyImpactCents),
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
      ],
      ...rows.map((f) => {
        const detail = f.detail as { upn?: string };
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
        ];
      }),
    ]);
    await audit(ctx, "export_findings_csv", { rows: rows.length });
    return csvResponse("licensemeter-findings.csv", csv);
  });
};
