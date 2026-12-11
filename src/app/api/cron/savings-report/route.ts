import { NextResponse, type NextRequest } from "next/server";
import { requireCronAuth } from "~/server/cronAuth";
import { emailEnabled } from "~/server/email";
import { runSavingsReportJob } from "~/server/report/savingsDelivery";

export const maxDuration = 300;

export async function GET(req: NextRequest) {
  const denied = requireCronAuth(req);
  if (denied) return denied;
  if (!emailEnabled())
    return NextResponse.json({ skipped: "email not configured" });
  return NextResponse.json(await runSavingsReportJob());
}
