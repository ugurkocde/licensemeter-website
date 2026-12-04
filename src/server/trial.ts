/**
 * The reverse trial: a workspace gets Pro for 14 days without a card, then
 * falls back to Free. One trial per Microsoft Entra tenant, extendable once
 * by 14 days. Pure rules here; the storage lives in trialStore.ts and the
 * decision of what a workspace may use stays in entitlementOf.
 */

export const REVERSE_TRIAL_DAYS = 14;
export const REVERSE_TRIAL_EXTENSION_DAYS = 14;
/** The extension is offered in the last days of a trial... */
export const EXTEND_OPENS_DAYS_BEFORE_END = 5;
/** ...and for a while after it ended, so a returning admin can still try. */
export const EXTEND_CLOSES_DAYS_AFTER_END = 14;

const DAY_MS = 86_400_000;

/** How a trial began: at the first sync of a new workspace, or at the next sign-in of an existing one. */
export type TrialSource = "first_sync" | "sign_in";

/** The columns of a trial that decide access. */
export type TrialRecord = {
  startedAt: Date;
  endsAt: Date;
  extendedAt: Date | null;
  endedEarlyAt: Date | null;
};

export const trialEnd = (start: Date): Date =>
  new Date(start.getTime() + REVERSE_TRIAL_DAYS * DAY_MS);

/** Pro is on while the trial has not ended or been ended early. */
export const trialRunning = (trial: TrialRecord | null, now: Date): boolean =>
  trial !== null &&
  trial.endedEarlyAt === null &&
  trial.endsAt.getTime() > now.getTime();

/**
 * One extension per tenant, from 5 days before the end until 14 days after
 * it. A trial ended early with "Use Free instead" is not extended.
 */
export const canExtendTrial = (
  trial: TrialRecord | null,
  now: Date,
): boolean => {
  if (!trial || trial.extendedAt || trial.endedEarlyAt) return false;
  const t = now.getTime();
  const end = trial.endsAt.getTime();
  return (
    t >= end - EXTEND_OPENS_DAYS_BEFORE_END * DAY_MS &&
    t <= end + EXTEND_CLOSES_DAYS_AFTER_END * DAY_MS
  );
};

/** 14 days from the later of the trial end and now, so a lapsed trial gets full days. */
export const extendedTrialEnd = (trial: TrialRecord, now: Date): Date =>
  new Date(
    Math.max(trial.endsAt.getTime(), now.getTime()) +
      REVERSE_TRIAL_EXTENSION_DAYS * DAY_MS,
  );
