import { loadRecentSavings } from "~/server/savings/ledger";
import { loadLicenseSpend } from "~/server/waste/spendStore";
import { and, asc, desc, eq, gte, inArray, isNotNull } from "drizzle-orm";

import { env, reverseTrialEnabled, siteUrl } from "~/env";
import { isRightSizingRule } from "~/lib/rules";
import { emailAppUrl } from "~/lib/emailLayout";
import { exclusionMatcher } from "~/lib/findingExclusions";
import { fmtMoney, workspaceLabel } from "~/lib/format";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import {
  aiSpendDaily,
  findings,
  snapshots,
  syncRuns,
  tenants,
  tenantSkus,
  vendorRenewals,
  type TenantRow,
} from "~/server/db/schema";
import {
  computeAiSpendDelta,
  computeDigestDelta,
  DELTA_WINDOW_MS,
  renewalDigestLine,
} from "~/server/digestDelta";
import {
  type DigestTrialLine,
  allClearHtml,
  digestHtml,
  reportHtml,
  type EmailFooter,
} from "~/server/email";
import { deliverOnce } from "~/server/emailDelivery";
import { pruneDeliveries } from "~/server/emailLedger";
import { RECLAIM_RULES } from "~/server/reclaim/plan";
import { digestTrialLine, tenantHasPaid } from "~/server/trialDigest";
import { loadTrial } from "~/server/trialStore";
import { periodKeyFor, type EmailJob } from "~/server/emailPeriods";
import { notifyOps } from "~/server/ops";
import { getBranding } from "~/server/billing/branding";
import { hasFeature } from "~/server/entitlement";
import { loadEntitlement } from "~/server/entitlementStore";
import { renderWasteReportPdf } from "~/server/report/renderReport";
import { opsErrorText, withoutQueryParams } from "~/server/opsError";
import {
  makeMembershipUnsubToken,
  makeSharedUnsubToken,
  type UnsubJob,
} from "~/server/unsubToken";
import {
  workspaceEmailRecipients,
  type EmailRecipient,
} from "~/server/workspaceEmail";

/**
 * Weekly digest and monthly report, shared delivery rules:
 *  - content is built once per tenant, then every owner/admin and the
 *    workspace's shared notification address get their own message (nobody
 *    sees another recipient, one bad address affects nobody else) with an
 *    unsubscribe link of their own and List-Unsubscribe headers;
 *  - every send is claimed in the delivery ledger first (~/server/emailLedger),
 *    so running a job again only reaches people who did not get this period's
 *    email yet;
 *  - an address the provider reported as permanently failing is skipped;
 *  - no new tenant is started once the time budget is used up. The remainder
 *    is reported as unprocessedTenants and finished by simply running the job
 *    again.
 */

/** Stop starting tenants here; leaves headroom below the 300 s function limit. */
export const JOB_BUDGET_MS = 240_000;

/** Only syncs this fresh keep a zero-findings tenant in the all-clear loop. */
const RECENT_SYNC_MS = 8 * 24 * 60 * 60 * 1000;

export type JobTotals = {
  /** Tenants eligible for the job in this run. */
  tenants: number;
  sent: number;
  /** Recipients this period's email already went to, or is going to right now. */
  skippedAlreadySent: number;
  skippedOptedOut: number;
  /** Recipients left out because the provider reported a permanent failure. */
  skippedBlocked: number;
  failed: number;
  /** Tenants not started because the time budget ran out. Run the job again. */
  unprocessedTenants: number;
};

export type JobOptions = {
  now?: Date;
  budgetMs?: number;
  /** Monotonic clock for the budget; injectable for tests. */
  clock?: () => number;
};

const EMAIL_LABEL: Record<EmailJob, string> = {
  digest: "weekly digest",
  report: "monthly report",
};

/** Personal, token-signed unsubscribe link for one membership and one job. */
export const membershipUnsubscribeUrl = (
  membershipId: string,
  job: UnsubJob,
): string => {
  const t = makeMembershipUnsubToken(membershipId, job, env.AUTH_SECRET);
  return `${siteUrl()}/api/unsubscribe?m=${membershipId}&j=${job}&t=${t}`;
};

/** The shared notification address unsubscribes per workspace, not per member. */
export const sharedUnsubscribeUrl = (
  tenantId: string,
  job: UnsubJob,
): string => {
  const t = makeSharedUnsubToken(tenantId, job, env.AUTH_SECRET);
  return `${siteUrl()}/api/unsubscribe?w=${tenantId}&j=${job}&t=${t}`;
};

export const unsubscribeUrlFor = (
  tenantId: string,
  recipient: EmailRecipient,
  job: UnsubJob,
): string =>
  recipient.kind === "membership"
    ? membershipUnsubscribeUrl(recipient.membershipId, job)
    : sharedUnsubscribeUrl(tenantId, job);

type Message = {
  subject: string;
  html: (footer: EmailFooter) => string;
  attachments?: { filename: string; content: string }[];
};

/**
 * One ledger-tracked message per recipient; failures stay isolated. The
 * message is built on the first won claim and reused for everyone after, so a
 * repeated run with nothing left to send never renders a PDF.
 */
const deliver = async (
  tenant: TenantRow,
  job: EmailJob,
  periodKey: string,
  recipients: EmailRecipient[],
  build: () => Promise<Message>,
  totals: JobTotals,
): Promise<void> => {
  let built: Promise<Message> | undefined;
  for (const recipient of recipients) {
    const key = {
      tenantId: tenant.id,
      job,
      periodKey,
      recipient: recipient.email,
    };
    const outcome = await deliverOnce(key, async () => {
      const message = await (built ??= build());
      const unsubscribeUrl = unsubscribeUrlFor(tenant.id, recipient, job);
      return {
        subject: message.subject,
        html: message.html({
          workspaceName: workspaceLabel(tenant),
          emailLabel: EMAIL_LABEL[job],
          unsubscribeUrl,
          settingsUrl: emailAppUrl(siteUrl(), "/app/settings"),
          shared: recipient.kind === "shared",
        }),
        headers: {
          "List-Unsubscribe": `<${unsubscribeUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
        attachments: message.attachments,
      };
    });
    totals[outcome]++;
  }
};

/** Walk the tenants within the time budget and report what is left over. */
const runJob = async (
  job: EmailJob,
  candidates: TenantRow[],
  opts: JobOptions,
  perTenant: (
    tenant: TenantRow,
    now: Date,
    periodKey: string,
    totals: JobTotals,
  ) => Promise<void>,
): Promise<JobTotals> => {
  const clock = opts.clock ?? Date.now;
  const budgetMs = opts.budgetMs ?? JOB_BUDGET_MS;
  const start = clock();
  const now = opts.now ?? new Date();
  const periodKey = periodKeyFor(job, now);
  const totals: JobTotals = {
    tenants: candidates.length,
    sent: 0,
    skippedAlreadySent: 0,
    skippedOptedOut: 0,
    skippedBlocked: 0,
    failed: 0,
    unprocessedTenants: 0,
  };

  for (const [i, tenant] of candidates.entries()) {
    if (clock() - start > budgetMs) {
      totals.unprocessedTenants = candidates.length - i;
      break;
    }
    try {
      await perTenant(tenant, now, periodKey, totals);
    } catch (err) {
      void notifyOps(
        `${job === "digest" ? "digest" : "monthly report"} failed for workspace ${tenant.id}: ${opsErrorText(err)}`,
        { key: `${job}:${tenant.id}`, cooldownMs: 60 * 60 * 1000 },
      );
    }
  }

  if (totals.unprocessedTenants > 0 || totals.failed > 0) {
    void notifyOps(
      `${job} run for ${periodKey} is incomplete: ${totals.failed} failed send(s), ${totals.unprocessedTenants} unprocessed tenant(s). Run /api/cron/${job} again to finish; delivered emails are not sent twice.`,
      { key: `${job}:incomplete`, cooldownMs: 60 * 60 * 1000 },
    );
  }
  return totals;
};

/**
 * Weekly digest. Leads with the 7-day delta; tenants with zero open findings
 * get a short all-clear instead of silence (silence right after everything is
 * fixed reads like the product stopped working, a churn signal). A tenant
 * that is skipped because there is nothing to say writes no ledger rows.
 */
export const runDigestJob = async (
  opts: JobOptions = {},
): Promise<JobTotals> => {
  // System scope: list candidates for the scheduled email job.
  const candidates = await db.query.tenants.findMany({
    where: eq(tenants.isDemo, false),
  });
  return runJob("digest", candidates, opts, digestForTenant);
};

const digestForTenant = async (
  tenant: TenantRow,
  now: Date,
  periodKey: string,
  totals: JobTotals,
): Promise<void> => {
  // Covers both 7-day buckets of computeAiSpendDelta; UTC-pinned like the
  // yyyy-mm-dd day column it is compared against.
  const aiSpendSince = new Date(now.getTime() - 2 * DELTA_WINDOW_MS)
    .toISOString()
    .slice(0, 10);
  const [audience, open, latest, firstRightSizeSnap, aiSpendRows, renewals] =
    await Promise.all([
      workspaceEmailRecipients(tenant.id, "digest"),
      withTenant(db, tenant.id, (session) =>
        session.query.findings.findMany({
          where: and(
            eq(findings.tenantId, tenant.id),
            inArray(findings.status, ["open", "acknowledged"]),
          ),
          orderBy: desc(findings.monthlyImpactCents),
        }),
      ),
      withTenant(db, tenant.id, (session) =>
        session.query.snapshots.findFirst({
          where: eq(snapshots.tenantId, tenant.id),
          orderBy: desc(snapshots.day),
        }),
      ),
      withTenant(db, tenant.id, (session) =>
        session.query.snapshots.findFirst({
          where: and(
            eq(snapshots.tenantId, tenant.id),
            isNotNull(snapshots.rightSizeMonthlyCents),
          ),
          orderBy: asc(snapshots.day),
          columns: { day: true },
        }),
      ),
      withTenant(db, tenant.id, (session) =>
        session.query.aiSpendDaily.findMany({
          where: and(
            eq(aiSpendDaily.tenantId, tenant.id),
            gte(aiSpendDaily.day, aiSpendSince),
          ),
          columns: { day: true, amountCents: true },
        }),
      ),
      withTenant(db, tenant.id, (session) =>
        session.query.vendorRenewals.findMany({
          where: and(
            eq(vendorRenewals.tenantId, tenant.id),
            gte(vendorRenewals.renewalDate, now.toISOString().slice(0, 10)),
          ),
          columns: {
            vendor: true,
            contractName: true,
            renewalDate: true,
            noticeDays: true,
          },
        }),
      ),
    ]);

  if (audience.recipients.length === 0 && audience.optedOut === 0) return;

  const firstRightSizeSnapshotAt = firstRightSizeSnap
    ? new Date(`${firstRightSizeSnap.day}T00:00:00Z`)
    : null;
  const delta = computeDigestDelta(open, now, { firstRightSizeSnapshotAt });
  const newlyIncludedLine =
    delta.newlyIncludedRightSizeCount > 0
      ? `Newly included: right-sizing (${delta.newlyIncludedRightSizeCount} ${delta.newlyIncludedRightSizeCount === 1 ? "finding" : "findings"}, ${fmtMoney(delta.newlyIncludedRightSizeCents, tenant.currency)}/mo).`
      : undefined;
  const realized = await loadRecentSavings(
    tenant.id,
    tenant.currency,
    now,
    DELTA_WINDOW_MS / 86_400_000,
  );
  const renewalLine = renewalDigestLine(renewals, now);
  // AI API spend is metered in USD by the providers and never converted,
  // so the line is formatted in USD regardless of the workspace currency.
  let aiSpendLine: string | undefined;
  if (aiSpendRows.length > 0) {
    const { last7Cents, prior7Cents } = computeAiSpendDelta(aiSpendRows, now);
    const diff = last7Cents - prior7Cents;
    const vsPrior =
      prior7Cents > 0
        ? ` (${diff >= 0 ? "+" : "-"}${fmtMoney(Math.abs(diff), "USD")} vs prior week)`
        : "";
    aiSpendLine = `AI API spend last 7 days: ${fmtMoney(last7Cents, "USD")}${vsPrior}, billed in USD.`;
  }
  const tenantLabel = tenant.name ?? "your tenant";
  const tenantName = workspaceLabel(tenant);
  const trialLine = await trialLineFor(tenant, open, now);

  let message: Message;
  if (open.length === 0) {
    // All clear, but only for tenants that actually synced recently.
    // A stale tenant with no data would get a hollow "all clear" forever.
    const recentSync = await withTenant(db, tenant.id, (session) =>
      session.query.syncRuns.findFirst({
        where: and(
          eq(syncRuns.tenantId, tenant.id),
          // "partial" counts: connector hiccups still leave the M365 data
          // fresh, and a flaky connector must not mute the all-clear forever.
          inArray(syncRuns.status, ["success", "partial"]),
          isNotNull(syncRuns.finishedAt),
          gte(syncRuns.finishedAt, new Date(now.getTime() - RECENT_SYNC_MS)),
        ),
      }),
    );
    if (!recentSync) return;

    message = {
      subject: `LicenseMeter: all clear in ${tenantLabel}`,
      html: (footer) =>
        allClearHtml({
          tenantName,
          resolvedCount: realized.reclaimed,
          resolvedImpact: fmtMoney(realized.cents, tenant.currency),
          renewalLine: renewalLine
            ? `${renewalLine}. You go in clean.`
            : undefined,
          aiSpendLine,
          trialLine: trialLine ?? undefined,
          appUrl: siteUrl(),
          footer,
        }),
    };
  } else {
    const wasteCents = latest?.totalMonthlyWasteCents ?? 0;
    const [{ spend }, entitlement] = await Promise.all([
      loadLicenseSpend(tenant.id),
      loadEntitlement(tenant, now),
    ]);
    const showRightSizeDetails = hasFeature(entitlement, "rightSizing");
    const visibleTopFindings = (
      showRightSizeDetails
        ? open
        : open.filter((f) => !isRightSizingRule(f.rule))
    ).slice(0, 5);
    // New findings lead the subject; otherwise fall back to the standing
    // totals. With unpriced SKUs the waste is 0. Lead with the findings
    // count instead of an underwhelming zero.
    const subject =
      delta.newCount > 0
        ? `LicenseMeter: ${delta.newCount} new finding${delta.newCount === 1 ? "" : "s"}, +${fmtMoney(delta.newCents, tenant.currency)}/mo in ${tenantLabel}`
        : wasteCents > 0
          ? `LicenseMeter: ${fmtMoney(wasteCents, tenant.currency)}/mo wasted in ${tenantLabel}`
          : `LicenseMeter: ${open.length} open findings in ${tenantLabel}`;

    message = {
      subject,
      html: (footer) =>
        digestHtml({
          tenantName,
          currency: tenant.currency,
          monthlySpend: fmtMoney(spend.totalCents, tenant.currency),
          monthlyWaste: fmtMoney(
            latest?.totalMonthlyWasteCents ?? 0,
            tenant.currency,
          ),
          openFindings: open.length,
          topFindings: visibleTopFindings.map((f) => ({
            title: f.title,
            impact: fmtMoney(f.monthlyImpactCents, tenant.currency),
          })),
          delta: {
            newCount: delta.newCount,
            newImpact: fmtMoney(delta.newCents, tenant.currency),
            resolvedCount: realized.reclaimed,
            resolvedImpact: fmtMoney(realized.cents, tenant.currency),
          },
          newlyIncludedLine,
          renewalLine: renewalLine ?? undefined,
          aiSpendLine,
          trialLine: trialLine ?? undefined,
          appUrl: siteUrl(),
          footer,
        }),
    };
  }

  totals.skippedOptedOut += audience.optedOut;
  const sentBefore = totals.sent;
  await deliver(
    tenant,
    "digest",
    periodKey,
    audience.recipients,
    () => Promise.resolve(message),
    totals,
  );
  // The announcement goes out once: mark it after a digest carrying it went out.
  if (trialLine?.announcement && totals.sent > sentBefore) {
    await withTenant(db, tenant.id, (session) =>
      session
        .update(tenants)
        .set({ trialAnnouncedAt: now })
        .where(eq(tenants.id, tenant.id)),
    );
  }
};

/**
 * Exact seats reclaim could remove relative to the last sync: licenses on
 * open findings of the reclaim rules, counted once per user and license
 * however many findings name them. Excludes non-reclaim rules, findings
 * without a graphUserId, users matching workspace finding exclusions,
 * group-assigned licenses (assignedByGroup or assignedVia), and licenses
 * whose pathUnknown is not explicitly false (including legacy rows written
 * before pathUnknown was persisted).
 */
export const reclaimableSeats = (
  open: readonly {
    rule: string;
    graphUserId: string | null;
    detail: unknown;
  }[],
  excluded?: (user: { upn: string; displayName: string | null }) => boolean,
): number => {
  const seats = new Set<string>();
  for (const f of open) {
    if (!f.graphUserId || !RECLAIM_RULES.includes(f.rule as never)) continue;
    const detail = f.detail as {
      upn?: unknown;
      displayName?: unknown;
      licenses?: unknown;
    } | null;
    if (
      excluded?.({
        upn: typeof detail?.upn === "string" ? detail.upn : "",
        displayName:
          typeof detail?.displayName === "string" ? detail.displayName : null,
      })
    ) {
      continue;
    }
    const licenses = detail?.licenses;
    if (!Array.isArray(licenses)) continue;
    for (const l of licenses as {
      skuId?: unknown;
      assignedByGroup?: unknown;
      assignedVia?: unknown;
      pathUnknown?: unknown;
    }[]) {
      // Through a group (alone or next to a direct assignment) or without a
      // known assignment path: reclaim leaves those alone.
      const viaGroup =
        Boolean(l?.assignedByGroup) ||
        (Array.isArray(l?.assignedVia) &&
          l.assignedVia.some((v) => typeof v === "string"));
      if (typeof l?.skuId !== "string" || viaGroup || l?.pathUnknown !== false)
        continue;
      seats.add(`${f.graphUserId}:${l.skuId.toLowerCase()}`);
    }
  }
  return seats.size;
};

/** The reverse trial's line for this digest, behind REVERSE_TRIAL_ENABLED. */
const trialLineFor = async (
  tenant: TenantRow,
  open: { rule: string; graphUserId: string | null; detail: unknown }[],
  now: Date,
): Promise<(DigestTrialLine & { announcement: boolean }) | null> => {
  if (!reverseTrialEnabled() || tenant.isDemo || !tenant.tid) return null;
  const [trial, paid] = await Promise.all([
    loadTrial(tenant),
    tenantHasPaid(tenant),
  ]);
  const line = digestTrialLine({
    enabled: true,
    trial,
    neverPaid: !paid,
    announced: tenant.trialAnnouncedAt !== null,
    reclaimableSeats: reclaimableSeats(
      open,
      exclusionMatcher(tenant.findingExclusions),
    ),
    now,
  });
  return line ? { ...line, announcement: trial === null } : null;
};

/**
 * Monthly PDF waste report, for workspaces that opted in via Settings. Runs on
 * the 1st right after the nightly sync, so the numbers are hours old at most.
 * Imported workspaces (consentedAt null) are included: their imported data is
 * valid and the report is the retention hook. But tenants with no stored data
 * at all are skipped. The PDF is rendered once per tenant and attached to
 * every recipient's own message. Ends with the ledger housekeeping.
 */
export const runReportJob = async (
  opts: JobOptions = {},
): Promise<JobTotals> => {
  // System scope: list candidates for the scheduled email job.
  const candidates = await db.query.tenants.findMany({
    where: and(eq(tenants.isDemo, false), eq(tenants.monthlyReport, true)),
  });
  const totals = await runJob("report", candidates, opts, reportForTenant);
  try {
    await pruneDeliveries(opts.now);
  } catch (err) {
    console.error(
      "[email] ledger housekeeping failed",
      withoutQueryParams(err),
    );
  }
  return totals;
};

const reportForTenant = async (
  tenant: TenantRow,
  _now: Date,
  periodKey: string,
  totals: JobTotals,
): Promise<void> => {
  const [audience, anySku, anyFinding] = await Promise.all([
    workspaceEmailRecipients(tenant.id, "report"),
    // Cheap emptiness probes: never render a PDF of nothing but zeros.
    withTenant(db, tenant.id, (session) =>
      session.query.tenantSkus.findFirst({
        where: eq(tenantSkus.tenantId, tenant.id),
        columns: { skuId: true },
      }),
    ),
    withTenant(db, tenant.id, (session) =>
      session.query.findings.findFirst({
        where: eq(findings.tenantId, tenant.id),
        columns: { id: true },
      }),
    ),
  ]);

  if (!anySku && !anyFinding) return;
  totals.skippedOptedOut += audience.optedOut;
  if (audience.recipients.length === 0) return;

  const build = async (): Promise<Message> => {
    // White-label branding of the workspace or its MSP account. The plan
    // decides: an expired or over-quantity workspace gets the LicenseMeter
    // report, so the entitlement is loaded here even though a standalone
    // workspace's marks sit on its own row. A workspace with no marks of its
    // own and no account cannot be branded and never pays for the lookup.
    const mayBeBranded = Boolean(
      tenant.mspAccountId ?? tenant.brandName ?? tenant.brandLogo,
    );
    const entitlement = await loadEntitlement(tenant);
    const branding = mayBeBranded
      ? await getBranding(tenant, entitlement)
      : null;
    const pdf = await renderWasteReportPdf(tenant.id, branding, {
      includeRightSizeDetails: hasFeature(entitlement, "rightSizing"),
    });
    const tenantLabel = tenant.name ?? "your tenant";
    // With unpriced SKUs the waste is 0. Lead with the findings count
    // instead of an underwhelming zero (same fallback as the digest).
    const subject =
      pdf.monthlyWasteCents > 0
        ? `LicenseMeter monthly report: ${fmtMoney(pdf.monthlyWasteCents, tenant.currency)}/mo waste in ${tenantLabel}`
        : `LicenseMeter monthly report: ${pdf.openFindings} open findings in ${tenantLabel}`;
    return {
      subject,
      html: (footer) =>
        reportHtml({
          tenantName: workspaceLabel(tenant),
          monthlySpend: fmtMoney(pdf.monthlySpendCents, tenant.currency),
          monthlyWaste: fmtMoney(pdf.monthlyWasteCents, tenant.currency),
          openFindings: pdf.openFindings,
          appUrl: siteUrl(),
          footer,
        }),
      attachments: [
        { filename: pdf.filename, content: pdf.buffer.toString("base64") },
      ],
    };
  };

  await deliver(
    tenant,
    "report",
    periodKey,
    audience.recipients,
    build,
    totals,
  );
};
