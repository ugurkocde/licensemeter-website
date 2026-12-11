import { and, desc, eq, inArray, notInArray } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";

import { apiAccess } from "~/server/access";
import { audit } from "~/server/audit";
import { db } from "~/server/db";
import { findings } from "~/server/db/schema";
import { withTenant } from "~/server/db/tenant";
import { hasFeature } from "~/server/entitlement";
import {
  isRightSizingRule,
  isWasteRule,
  MICROSOFT_REMOVAL_RULES,
  RIGHT_SIZING_RULES,
} from "~/lib/rules";
import { generateRemediationScript } from "~/server/waste/remediation";

const SKU_GUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Generated PowerShell remediation script for open findings (optionally one rule). */
export const GET = async (req: NextRequest) => {
  const ctx = await apiAccess("admin");
  if (!ctx)
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  // Validate the requested rule against the canonical allow-list (lib/rules);
  // an unknown ?rule= is ignored and the script covers every applicable rule.
  const ruleParam = req.nextUrl.searchParams.get("rule");
  const rule = ruleParam && isWasteRule(ruleParam) ? ruleParam : undefined;
  // ?sku= narrows the script to one Microsoft subscription (the renewal
  // plan's per-SKU export). Only GUID-shaped ids are accepted.
  // A malformed id is refused, never widened to the whole tenant.
  const skuParam = req.nextUrl.searchParams.get("sku");
  if (skuParam !== null && !SKU_GUID.test(skuParam))
    return NextResponse.json({ error: "invalid sku" }, { status: 400 });
  const skuId = skuParam?.toLowerCase();

  return withTenant(db, ctx.tenant.id, async () => {
    const canRightSize = hasFeature(ctx.entitlement, "rightSizing");
    const rows =
      rule && isRightSizingRule(rule) && !canRightSize
        ? []
        : await db.query.findings.findMany({
            where: and(
              eq(findings.tenantId, ctx.tenant.id),
              inArray(findings.status, ["open", "acknowledged"]),
              ruleParam === "removal"
                ? inArray(findings.rule, MICROSOFT_REMOVAL_RULES)
                : rule
                  ? eq(findings.rule, rule)
                  : undefined,
              ...(canRightSize
                ? []
                : [notInArray(findings.rule, [...RIGHT_SIZING_RULES])]),
            ),
            orderBy: desc(findings.monthlyImpactCents),
          });

    await audit(ctx, "export_remediation", {
      rows: rows.length,
      rule: ruleParam === "removal" ? "removal" : (rule ?? "all"),
      ...(skuId ? { skuId } : {}),
    });
    const script = generateRemediationScript(rows, { skuId });
    return new Response(script, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="licensemeter-remediation${rule ? `-${rule}` : ""}${skuId ? `-${skuId.slice(0, 8)}` : ""}.ps1"`,
        "Cache-Control": "private, no-store",
      },
    });
  });
};
