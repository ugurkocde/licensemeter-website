import { and, eq, exists, isNotNull, isNull } from "drizzle-orm";
import { siteUrl } from "~/env";
import {
  emailFooterLink,
  emailHeading,
  emailRows,
  emailShell,
  emailText,
} from "~/lib/emailLayout";
import { escapeHtml } from "~/lib/html";
import { savingsReportCopy } from "~/lib/savingsReportCopy";
import { db } from "~/server/db";
import { reportRecipients, tenants, type TenantRow } from "~/server/db/schema";
import { withTenant } from "~/server/db/tenant";
import { deliverOnce } from "~/server/emailDelivery";
import { reportMonthKey } from "~/server/emailPeriods";
import { hasFeature } from "~/server/entitlement";
import { loadEntitlement } from "~/server/entitlementStore";
import { withoutQueryParams } from "~/server/opsError";
import {
  JOB_BUDGET_MS,
  type JobOptions,
  type JobTotals,
} from "~/server/scheduledEmails";
import { reportFilename } from "./filename";
import { deliverableRecipients, recipientUnsubscribeUrl } from "./recipients";
import { renderSavingsReportPdf } from "./pdf/SavingsReport";
import { loadSavingsReport, type SavingsReportData } from "./savingsReport";

export async function savingsReportAttachment(
  report: SavingsReportData,
  tenant: TenantRow,
) {
  const pdf = await renderSavingsReportPdf(report);
  return {
    filename: reportFilename(
      tenant,
      new Date(`${report.month}-01T00:00:00Z`),
      "savings-report",
    ),
    content: pdf.toString("base64"),
  };
}

export function savingsReportMessage(
  report: SavingsReportData,
  attachment: Awaited<ReturnType<typeof savingsReportAttachment>>,
  unsubscribeUrl?: string,
) {
  const copy = savingsReportCopy(report);
  const title = `${copy.headline} | ${report.branding?.name ?? report.workspace}`;
  return {
    subject: unsubscribeUrl ? title : `[Test] ${title}`,
    html: emailShell({
      baseUrl: siteUrl(),
      title,
      preheader: copy.headline,
      body: `${emailHeading(escapeHtml(copy.headline))}
${emailText(escapeHtml(copy.explanation))}
${emailRows(copy.metrics.map(({ label, amount }) => ({ label, value: amount })))}
${emailText("Your savings report is attached as a PDF.")}`,
      footer: unsubscribeUrl
        ? emailFooterLink(
            escapeHtml(unsubscribeUrl),
            "Unsubscribe from the monthly savings report",
          )
        : "You requested this test from your workspace.",
    }),
    ...(unsubscribeUrl && {
      headers: {
        "List-Unsubscribe": `<${unsubscribeUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    }),
    attachments: [attachment],
  };
}

export type SavingsReportJobTotals = JobTotals & {
  skippedNoPlan: number;
  skippedNoSavings: number;
  failedTenants: number;
};

export async function runSavingsReportJob(
  opts: JobOptions = {},
): Promise<SavingsReportJobTotals> {
  const clock = opts.clock ?? Date.now;
  const start = clock();
  const budgetMs = opts.budgetMs ?? JOB_BUDGET_MS;
  const now = opts.now ?? new Date();
  const periodKey = reportMonthKey(now);
  // Global discovery only. Each tenant's report and recipient list are read in its own session.
  const candidates = await db
    .select({ id: tenants.id })
    .from(tenants)
    .where(
      and(
        eq(tenants.isDemo, false),
        exists(
          db
            .select({ id: reportRecipients.id })
            .from(reportRecipients)
            .where(
              and(
                eq(reportRecipients.tenantId, tenants.id),
                eq(reportRecipients.kind, "client"),
                isNotNull(reportRecipients.verifiedAt),
                isNull(reportRecipients.unsubscribedAt),
              ),
            ),
        ),
      ),
    )
    .orderBy(tenants.id);
  const totals: SavingsReportJobTotals = {
    tenants: candidates.length,
    sent: 0,
    skippedAlreadySent: 0,
    skippedOptedOut: 0,
    skippedBlocked: 0,
    failed: 0,
    unprocessedTenants: 0,
    skippedNoPlan: 0,
    skippedNoSavings: 0,
    failedTenants: 0,
  };

  for (const [index, { id }] of candidates.entries()) {
    if (clock() - start > budgetMs) {
      totals.unprocessedTenants = candidates.length - index;
      break;
    }
    try {
      const prepared = await withTenant(db, id, async () => {
        const tenant = await db.query.tenants.findFirst({
          where: eq(tenants.id, id),
        });
        if (!tenant || tenant.isDemo) return null;
        const entitlement = await loadEntitlement(tenant, now);
        if (!hasFeature(entitlement, "savingsLedger")) {
          totals.skippedNoPlan++;
          return null;
        }
        const recipients = await deliverableRecipients(id, "client");
        if (!recipients.length) return null;
        const report = await loadSavingsReport(
          tenant,
          periodKey,
          entitlement,
          now,
        );
        if (report.monthCents === 0 && report.toDateCents === 0) {
          totals.skippedNoSavings++;
          return null;
        }
        return { tenant, report, recipients };
      });
      if (!prepared) continue;
      const { tenant, report, recipients } = prepared;
      let attachment: ReturnType<typeof savingsReportAttachment> | undefined;
      // The ledger claim commits before sending, independently of the read transaction.
      for (const recipient of recipients) {
        const outcome = await deliverOnce(
          {
            tenantId: id,
            job: "savings_report",
            periodKey,
            recipient: recipient.email,
          },
          async () =>
            savingsReportMessage(
              report,
              await (attachment ??= savingsReportAttachment(report, tenant)),
              recipientUnsubscribeUrl(recipient.id, "client"),
            ),
          now,
        );
        totals[outcome]++;
      }
    } catch (error) {
      totals.failedTenants++;
      console.error(
        "[savings-report] workspace report failed",
        id,
        withoutQueryParams(error),
      );
    }
  }
  return totals;
}
