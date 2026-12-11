import { NextResponse } from "next/server";
import { planName } from "~/lib/planLabel";
import { apiFeatureAccess } from "~/server/access";
import { reportMonthKey } from "~/server/emailPeriods";
import { reportFilename } from "~/server/report/filename";
import { renderSavingsReportPdf } from "~/server/report/pdf/SavingsReport";
import { loadSavingsReport } from "~/server/report/savingsReport";

export const maxDuration = 60;

export async function GET(req: Request) {
  const access = await apiFeatureAccess("savingsLedger");
  const expectedWorkspace = new URL(req.url).searchParams.get("workspace");
  if (
    access.denied === "unauthorized" ||
    (expectedWorkspace !== null &&
      access.ctx &&
      access.ctx.tenant.id !== expectedWorkspace)
  ) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (access.denied === "featureRequired") {
    return NextResponse.json(
      {
        error: `The savings report is included in ${planName(access.plan)}.`,
        feature: access.feature,
        plan: access.plan,
      },
      { status: 402 },
    );
  }
  const { ctx } = access;
  const report = await loadSavingsReport(
    ctx.tenant,
    reportMonthKey(new Date()),
    ctx.entitlement,
  );
  const pdf = await renderSavingsReportPdf(report);
  const filename = reportFilename(
    ctx.tenant,
    new Date(`${report.month}-01T00:00:00Z`),
    "savings-report",
  );
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
