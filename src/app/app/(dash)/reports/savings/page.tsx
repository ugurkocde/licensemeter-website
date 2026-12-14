import { SavingsReportControls } from "~/components/reports/SavingsReportControls";
import { SavingsReportView } from "~/components/reports/SavingsReportView";
import { Card } from "~/components/ui";
import { FeatureLockPanel } from "~/components/workspace/FeatureLock";
import { FinanceRecipients } from "~/components/workspace/FinanceRecipients";
import { fmtDate } from "~/lib/format";
import { hasRole, requireAccess } from "~/server/access";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { emailEnabled } from "~/server/email";
import { reportMonthKey } from "~/server/emailPeriods";
import { hasFeature } from "~/server/entitlement";
import {
  listRecipients,
  MAX_RECIPIENTS_PER_KIND,
  RECIPIENT_NAME_MAX,
  recipientState,
} from "~/server/report/recipients";
import { loadSavingsReport } from "~/server/report/savingsReport";
import {
  addSavingsRecipient,
  removeSavingsRecipient,
  resendSavingsRecipient,
  sendSavingsTest,
} from "./actions";

export const metadata = { title: "Savings report" };

export default async function SavingsReportPage() {
  const ctx = await requireAccess("viewer");
  const heading = (
    <h1 className="font-display text-4xl font-medium tracking-tight text-balance">
      Savings report
    </h1>
  );
  if (!hasFeature(ctx.entitlement, "savingsLedger")) {
    return (
      <div className="mx-auto max-w-4xl space-y-6 pb-8">
        {heading}
        <FeatureLockPanel
          feature="savingsLedger"
          overQuantity={ctx.entitlement.state === "overQuantity"}
        />
      </div>
    );
  }

  const now = new Date();
  const id = ctx.tenant.id;
  const canManage =
    hasRole(ctx, "admin") && !ctx.tenant.isDemo && !ctx.user.isDemo;
  const mailReady = emailEnabled();
  const [report, recipients] = await Promise.all([
    loadSavingsReport(ctx.tenant, reportMonthKey(now), ctx.entitlement, now),
    canManage ? withTenant(db, id, () => listRecipients(id, "client")) : [],
  ]);
  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-8">
      <header className="space-y-2">
        {heading}
        <p className="text-ink-soft">Live preview for {report.monthLabel}.</p>
      </header>
      <SavingsReportControls
        pdfUrl={`/api/reports/savings/pdf?workspace=${id}`}
        sendTest={canManage ? sendSavingsTest.bind(null, id) : undefined}
        testDisabled={!mailReady}
      />
      <SavingsReportView report={report} />
      {canManage && (
        <Card title="Savings report recipients">
          <FinanceRecipients
            kind="client"
            actions={{
              add: addSavingsRecipient.bind(null, id),
              resend: resendSavingsRecipient.bind(null, id),
              remove: removeSavingsRecipient.bind(null, id),
            }}
            recipients={recipients.map((recipient) => ({
              id: recipient.id,
              email: recipient.email,
              name: recipient.name,
              state: recipientState(recipient),
              pendingExpires: recipient.verifyExpiresAt
                ? fmtDate(recipient.verifyExpiresAt)
                : null,
            }))}
            canManage
            addBlocked={
              mailReady ? null : "Email is not configured on this installation."
            }
            max={MAX_RECIPIENTS_PER_KIND}
            nameMax={RECIPIENT_NAME_MAX}
          />
        </Card>
      )}
    </div>
  );
}
