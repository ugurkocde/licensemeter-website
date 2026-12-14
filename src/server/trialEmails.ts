import { and, eq, inArray, isNotNull, like } from "drizzle-orm";

import { reverseTrialEnabled, siteUrl } from "~/env";
import { emailAppUrl } from "~/lib/emailLayout";
import { fmtDate, workspaceLabel } from "~/lib/format";
import { BILLING_EMAIL } from "~/lib/support";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import {
  emailDeliveries,
  syncRuns,
  tenants,
  type TenantRow,
} from "~/server/db/schema";
import { trialEmailHtml, type EmailFooter } from "~/server/email";
import { deliverOnce } from "~/server/emailDelivery";
import { STALE_CLAIM_MS } from "~/server/emailLedger";
import { notifyOps } from "~/server/ops";
import { opsErrorText } from "~/server/opsError";
import {
  JOB_BUDGET_MS,
  unsubscribeUrlFor,
  type JobOptions,
  type JobTotals,
} from "~/server/scheduledEmails";
import {
  canExtendTrial,
  EXTEND_CLOSES_DAYS_AFTER_END,
  REVERSE_TRIAL_DAYS,
  type TrialRecord,
} from "~/server/trial";
import { tenantHasPaid } from "~/server/trialDigest";
import { loadTrial } from "~/server/trialStore";
import { workspaceEmailRecipients } from "~/server/workspaceEmail";

/**
 * Emails during the reverse trial: when it starts, a few days before the
 * end, on the last day, and after it ended. At most 5 per trial and never two
 * within 23 hours (one per daily run, with an hour of slack for cron jitter), so a run that catches up after downtime sends only the
 * most relevant one. None after a purchase (any entitlements row), after
 * "Use Free instead", or to someone who unsubscribed. Owners and admins of
 * workspaces that synced at least once; never a shared address.
 */

const DAY_MS = 86_400_000;
export const MAX_TRIAL_EMAILS = 5;
/**
 * One email per daily run at most. The runs are 24 hours apart; the hour of
 * slack absorbs cron start jitter, so a step due on the very next run is not
 * pushed back a day.
 */
export const TRIAL_EMAIL_GAP_MS = 23 * 60 * 60 * 1000;
/** The start email waits for a missed run this long, then it is skipped. */
const START_WINDOW_MS = 3 * DAY_MS;
/** The ending email starts this many days before the end. */
const ENDING_DAYS = 5;
/** The ended email goes out within this many days after the end. */
const ENDED_WINDOW_MS = 7 * DAY_MS;

export type TrialEmailStep = "start" | "ending" | "last_day" | "ended";

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Every email of one trial shares this prefix in the delivery ledger. */
export const trialKeyPrefix = (trial: TrialRecord): string =>
  `trial:${trial.startedAt.toISOString()}`;

/**
 * The email a trial is due for now, most relevant first, or null. The ending,
 * last-day and ended keys carry the end date, so after the one extension the
 * new end gets its own reminders (still within the cap of 5).
 */
export const dueTrialEmail = (
  trial: TrialRecord,
  now: Date,
): { step: TrialEmailStep; key: string } | null => {
  if (trial.endedEarlyAt) return null;
  const prefix = trialKeyPrefix(trial);
  const end = isoDay(trial.endsAt);
  const left = trial.endsAt.getTime() - now.getTime();
  if (left <= 0)
    return -left <= ENDED_WINDOW_MS
      ? { step: "ended", key: `${prefix}:ended:${end}` }
      : null;
  if (left <= DAY_MS)
    return { step: "last_day", key: `${prefix}:last_day:${end}` };
  if (left <= ENDING_DAYS * DAY_MS)
    return { step: "ending", key: `${prefix}:ending:${end}` };
  if (now.getTime() - trial.startedAt.getTime() <= START_WINDOW_MS)
    return { step: "start", key: `${prefix}:start` };
  return null;
};

/** The cap and the gap, from what the ledger already holds for this trial. */
export const trialEmailAllowed = (args: {
  key: string;
  step: TrialEmailStep;
  sentKeys: ReadonlySet<string>;
  lastSentAt: Date | null;
  now: Date;
}): boolean =>
  !args.sentKeys.has(args.key) &&
  // The last slot is kept for "ended", so an extended trial never ends silently.
  args.sentKeys.size <
    (args.step === "ended" ? MAX_TRIAL_EMAILS : MAX_TRIAL_EMAILS - 1) &&
  (args.lastSentAt === null ||
    args.now.getTime() - args.lastSentAt.getTime() >= TRIAL_EMAIL_GAP_MS);

/**
 * Calendar days from now to the date, in UTC like the dates the email shows,
 * so the wording does not depend on the server's time zone.
 */
const utcDaysUntil = (date: Date, now: Date): number => {
  const day = (d: Date) =>
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.round((day(date) - day(now)) / DAY_MS);
};

/** Calendar days to the end date shown in the email, never less than 1. */
const daysLeft = (trial: TrialRecord, now: Date) =>
  Math.max(1, utcDaysUntil(trial.endsAt, now));

const PAUSES =
  "one-click reclaim, the savings ledger, renewal reminders and the executive report";

export type TrialEmail = {
  subject: string;
  html: (footer: EmailFooter) => string;
};

/** Subject and body for one step. Plain, warm and factual; no promises. */
export const trialEmailMessage = (
  tenant: Pick<TenantRow, "name" | "tid">,
  trial: TrialRecord,
  step: TrialEmailStep,
  now: Date,
): TrialEmail => {
  const name = workspaceLabel(tenant);
  const ends = fmtDate(trial.endsAt);
  const extendable = !trial.extendedAt;
  const extendUntil = fmtDate(
    new Date(trial.endsAt.getTime() + EXTEND_CLOSES_DAYS_AFTER_END * DAY_MS),
  );
  const buy = { path: "/app/billing", label: "Buy Pro" };
  const extendLink = extendable
    ? { path: "/app/billing", label: "Extend the trial by 14 days" }
    : undefined;
  const extendLine = extendable
    ? "Need more time? A workspace owner can extend the trial once by 14 days on Plan and billing."
    : "The trial was already extended once, so this is the final stretch.";
  let heading: string;
  let subject: string;
  let paragraphs: string[];
  let primary = buy;
  let secondary = extendLink;
  switch (step) {
    case "start":
      subject = `Pro is on for ${name}: ${REVERSE_TRIAL_DAYS} days, no card`;
      heading = `Pro is on for ${name}`;
      paragraphs = [
        `You have Pro until ${ends}. There is no card on file and nothing to cancel. When the trial ends, the workspace goes back to Free and nothing is deleted.`,
        "Worth a look first: one-click reclaim (a second admin approves, and every removal can be undone for 14 days), the savings ledger, and the renewal plan.",
        "Near the end, a workspace owner can extend it once by 14 days. If Pro earns its place, an owner can buy it any time on Plan and billing.",
      ];
      primary = { path: "/app", label: "Open LicenseMeter" };
      secondary = buy;
      break;
    case "ending": {
      const n = daysLeft(trial, now);
      const days = `${n} ${n === 1 ? "day" : "days"}`;
      subject = `${days} left on your Pro trial`;
      heading = `${days} left on Pro`;
      paragraphs = [
        `Your Pro trial for ${name} ends on ${ends}. After that the workspace is back on Free: nothing is deleted, but ${PAUSES} pause.`,
        extendLine,
        "Want to keep Pro? A workspace owner can buy it on Plan and billing, by card or through Microsoft.",
      ];
      break;
    }
    case "last_day": {
      const when = utcDaysUntil(trial.endsAt, now) <= 0 ? "today" : "tomorrow";
      subject = `Your Pro trial ends ${when}`;
      heading = `Your Pro trial ends ${when}`;
      paragraphs = [
        `Pro for ${name} ends on ${ends}. From then on the workspace is on Free: nothing is deleted, but ${PAUSES} pause.`,
        extendLine,
        "To keep Pro without a gap, a workspace owner can buy it on Plan and billing before then.",
      ];
      break;
    }
    case "ended":
      subject = "Your Pro trial has ended";
      heading = "Your Pro trial has ended";
      paragraphs = [
        `${name} is back on Free. Nothing was deleted, and the waste scan keeps running as before. ${PAUSES[0]!.toUpperCase()}${PAUSES.slice(1)} are paused.`,
        extendable && canExtendTrial(trial, now)
          ? `A workspace owner can still extend the trial once by 14 days until ${extendUntil}, or buy Pro and pick up where you left off.`
          : "A workspace owner can buy Pro any time to pick up where you left off.",
      ];
      if (!(extendable && canExtendTrial(trial, now))) secondary = undefined;
      break;
  }
  return {
    subject,
    html: (footer) =>
      trialEmailHtml({
        heading,
        preheader: paragraphs[0]!,
        paragraphs,
        primary,
        secondary,
        supportEmail: BILLING_EMAIL,
        appUrl: siteUrl(),
        footer,
      }),
  };
};

/** What the ledger holds for this trial: its sent keys and the latest send. */
/**
 * What the ledger holds for this trial: the steps that went out (or are going
 * out right now) and the latest of them. A claim older than the ledger's
 * stale window was left by a run that died mid-send; it does not count, so
 * the next run can take it over through deliverOnce.
 */
const sentForTrial = async (
  tenantId: string,
  trial: TrialRecord,
  now: Date,
): Promise<{ sentKeys: Set<string>; lastSentAt: Date | null }> => {
  const rows = await withTenant(db, tenantId, (session) =>
    session
      .select({
        key: emailDeliveries.periodKey,
        at: emailDeliveries.claimedAt,
        status: emailDeliveries.status,
      })
      .from(emailDeliveries)
      .where(
        and(
          eq(emailDeliveries.tenantId, tenantId),
          eq(emailDeliveries.job, "trial"),
          like(emailDeliveries.periodKey, `${trialKeyPrefix(trial)}:%`),
          inArray(emailDeliveries.status, ["sent", "claimed"]),
        ),
      ),
  );
  const staleBefore = now.getTime() - STALE_CLAIM_MS;
  const live = rows.filter(
    (r) => r.status === "sent" || r.at.getTime() >= staleBefore,
  );
  let lastSentAt: Date | null = null;
  for (const r of live) if (!lastSentAt || r.at > lastSentAt) lastSentAt = r.at;
  return { sentKeys: new Set(live.map((r) => r.key)), lastSentAt };
};

const trialEmailsForTenant = async (
  tenant: TenantRow,
  now: Date,
  totals: JobTotals,
): Promise<void> => {
  const trial = await loadTrial(tenant);
  if (!trial) return;
  const due = dueTrialEmail(trial, now);
  if (!due) return;
  // None after a purchase: any entitlements row, its own or its MSP account's.
  if (await tenantHasPaid(tenant)) return;
  const sent = await sentForTrial(tenant.id, trial, now);
  // A step that already went out to someone is retried for the others (the
  // ledger skips everyone it reached); a new step needs the cap and the gap.
  if (
    !sent.sentKeys.has(due.key) &&
    !trialEmailAllowed({ key: due.key, step: due.step, ...sent, now })
  )
    return;
  const audience = await workspaceEmailRecipients(tenant.id, "trial");
  totals.skippedOptedOut += audience.optedOut;
  let built: TrialEmail | undefined;
  for (const recipient of audience.recipients) {
    const outcome = await deliverOnce(
      {
        tenantId: tenant.id,
        job: "trial",
        periodKey: due.key,
        recipient: recipient.email,
      },
      () => {
        built ??= trialEmailMessage(tenant, trial, due.step, now);
        const unsubscribeUrl = unsubscribeUrlFor(tenant.id, recipient, "trial");
        return Promise.resolve({
          subject: built.subject,
          html: built.html({
            workspaceName: workspaceLabel(tenant),
            emailLabel: "Pro trial emails",
            unsubscribeUrl,
            settingsUrl: emailAppUrl(siteUrl(), "/app/settings"),
          }),
          replyTo: BILLING_EMAIL,
          headers: {
            "List-Unsubscribe": `<${unsubscribeUrl}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
        });
      },
      now,
    );
    totals[outcome]++;
  }
};

/**
 * Daily run, behind REVERSE_TRIAL_ENABLED. Safe to repeat: the ledger holds
 * one row per trial email and recipient, and the 23-hour gap holds across
 * runs. Stops starting workspaces once the time budget is used up.
 */
export const runTrialEmailJob = async (
  opts: JobOptions = {},
): Promise<JobTotals> => {
  const clock = opts.clock ?? Date.now;
  const budgetMs = opts.budgetMs ?? JOB_BUDGET_MS;
  const start = clock();
  const now = opts.now ?? new Date();
  const totals: JobTotals = {
    tenants: 0,
    sent: 0,
    skippedAlreadySent: 0,
    skippedOptedOut: 0,
    skippedBlocked: 0,
    failed: 0,
    unprocessedTenants: 0,
  };
  if (!reverseTrialEnabled()) return totals;
  // Real Microsoft tenants that synced at least once.
  // System scope: discover trial email candidates across workspaces.
  const candidates = await db
    .selectDistinct({ tenant: tenants })
    .from(tenants)
    .innerJoin(syncRuns, eq(syncRuns.tenantId, tenants.id))
    .where(
      and(
        eq(tenants.isDemo, false),
        isNotNull(tenants.tid),
        inArray(syncRuns.status, ["success", "partial"]),
      ),
    );
  totals.tenants = candidates.length;
  for (const [i, { tenant }] of candidates.entries()) {
    if (clock() - start > budgetMs) {
      totals.unprocessedTenants = candidates.length - i;
      break;
    }
    try {
      await trialEmailsForTenant(tenant, now, totals);
    } catch (err) {
      totals.failed++;
      void notifyOps(
        `trial emails failed for workspace ${tenant.id}: ${opsErrorText(err)}`,
        { key: `trial-email:${tenant.id}`, cooldownMs: 60 * 60 * 1000 },
      );
    }
  }
  return totals;
};
