import { NextResponse, type NextRequest } from "next/server";

import { apiAccess } from "~/server/access";
import { audit } from "~/server/audit";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { findingExportQuery } from "~/server/findingQuery";
import { loadSkuNames } from "~/server/reclaim/requests";
import { generateRemediationScript } from "~/server/waste/remediation";

/** Generated PowerShell remediation script for open findings (optionally one rule). */
export const GET = async (req: NextRequest) => {
  const ctx = await apiAccess("admin");
  if (!ctx)
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const filters = findingExportQuery(ctx, req.nextUrl.searchParams, "script");
  if (!filters)
    return NextResponse.json(
      { error: "invalid remediation filter" },
      { status: 400 },
    );
  const rule = filters.ruleParam;
  const skuId = filters.skuParam ?? undefined;

  return withTenant(db, ctx.tenant.id, async () => {
    const rows = await db.query.findings.findMany({
      where: filters.listWhere,
      orderBy: filters.orderBy,
    });

    await audit(ctx, "export_remediation", {
      rows: rows.length,
      rule: filters.activeRule ?? "all",
      ...(skuId ? { skuId } : {}),
    });
    const script = generateRemediationScript(rows, {
      skuId,
      skuName: skuId && (await loadSkuNames(ctx.tenant.id))(skuId),
    });
    return new Response(script, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="licensemeter-remediation${rule ? `-${rule}` : ""}${skuId ? `-${skuId.slice(0, 8)}` : ""}.ps1"`,
        "Cache-Control": "private, no-store",
      },
    });
  });
};
