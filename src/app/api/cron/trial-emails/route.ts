import { NextResponse, type NextRequest } from "next/server";

import { requireCronAuth } from "~/server/cronAuth";
import { emailEnabled } from "~/server/email";
import { runTrialEmailJob } from "~/server/trialEmails";

export const maxDuration = 300;

/**
 * Daily reverse trial emails (start, a few days left, last day, ended). A
 * no-op until Resend is configured and REVERSE_TRIAL_ENABLED is set. Safe to
 * run again at any time: every email is claimed in the delivery ledger per
 * trial step and recipient before it is sent, and the 24-hour gap holds
 * across runs. The logic lives in ~/server/trialEmails.
 */
export const GET = async (req: NextRequest) => {
  const denied = requireCronAuth(req);
  if (denied) return denied;
  if (!emailEnabled()) {
    return NextResponse.json({ skipped: "email not configured" });
  }
  return NextResponse.json(await runTrialEmailJob());
};
