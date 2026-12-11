import { count, eq, or } from "drizzle-orm";

import { db } from "~/server/db";
import { entitlements, type TenantRow } from "~/server/db/schema";
import type { DigestTrialLine } from "~/server/email";
import {
  REVERSE_TRIAL_DAYS,
  trialRunning,
  type TrialRecord,
} from "~/server/trial";

const DAY_MS = 86_400_000;

/** Any entitlements row, current or ended, of the workspace or its MSP account. */
// System scope: the workspace can inherit a paid plan from its MSP account.
export const tenantHasPaid = async (
  tenant: Pick<TenantRow, "id" | "mspAccountId">,
): Promise<boolean> => {
  const [row] = await db
    .select({ n: count() })
    .from(entitlements)
    .where(
      tenant.mspAccountId
        ? or(
            eq(entitlements.tenantId, tenant.id),
            eq(entitlements.mspAccountId, tenant.mspAccountId),
          )
        : eq(entitlements.tenantId, tenant.id),
    );
  return (row?.n ?? 0) > 0;
};

const daysLeft = (trial: TrialRecord, now: Date) =>
  Math.max(1, Math.ceil((trial.endsAt.getTime() - now.getTime()) / DAY_MS));

/**
 * The trial's one line in the weekly digest, or null:
 * - before the trial, once per workspace: the announcement;
 * - during it: days left and the seats that could be reclaimed;
 * - for 30 days after it, unless paid: a single Buy Pro line.
 */
export const digestTrialLine = (args: {
  enabled: boolean;
  trial: TrialRecord | null;
  /** The workspace never had a paid plan (own or MSP). */
  neverPaid: boolean;
  /** The digest already announced the trial to this workspace. */
  announced: boolean;
  reclaimableSeats: number;
  now: Date;
}): DigestTrialLine | null => {
  const { enabled, trial, neverPaid, announced, now } = args;
  if (!enabled || !neverPaid) return null;
  if (!trial)
    return announced
      ? null
      : {
          text: `New: every workspace can try Pro free for ${REVERSE_TRIAL_DAYS} days, no card needed. Yours starts the next time an owner or admin opens LicenseMeter.`,
          path: "/app",
          label: "Open LicenseMeter",
        };
  // "Use Free instead" was a choice; no Buy Pro nudge after it.
  if (trial.endedEarlyAt) return null;
  if (trialRunning(trial, now)) {
    const n = daysLeft(trial, now);
    const seats =
      args.reclaimableSeats > 0
        ? `, and ${args.reclaimableSeats} ${args.reclaimableSeats === 1 ? "seat" : "seats"} you could reclaim`
        : "";
    return {
      text: `Pro trial: ${n} ${n === 1 ? "day" : "days"} left${seats}.`,
      path: args.reclaimableSeats > 0 ? "/app/findings" : "/app/billing",
      label:
        args.reclaimableSeats > 0 ? "Review and reclaim" : "Plan and billing",
    };
  }
  const since = now.getTime() - trial.endsAt.getTime();
  if (since >= 0 && since <= 30 * DAY_MS)
    return {
      text: "Your Pro trial has ended. Buy Pro to bring back reclaim, the savings ledger and renewal reminders.",
      path: "/app/billing",
      label: "Buy Pro",
    };
  return null;
};
