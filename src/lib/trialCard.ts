/** The cookie that remembers a dismissed trial card for this browser. */
export const TRIAL_CARD_COOKIE = "lm_trial_card";

/** Days the start card shows after the reverse trial began. */
export const TRIAL_START_CARD_DAYS = 3;

/** One key per trial and stage, so a dismissed card stays gone for that trial only. */
export const trialCardKey = (
  startedAt: Date,
  stage: "start" | "ended",
): string => `${startedAt.getTime()}:${stage}`;
