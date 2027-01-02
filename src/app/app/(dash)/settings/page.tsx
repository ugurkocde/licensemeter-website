import { canReplayDelivery } from "~/server/chat/eligibility";
import { chatDeliveries } from "~/server/db/schema";
import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import Link from "next/link";

import { ChatAlertsSettings } from "~/components/workspace/ChatAlertsSettings";

import { CurrencySelect } from "~/components/workspace/CurrencySelect";
import { DangerZone } from "~/components/workspace/DangerZone";
import { DomainJoinControl } from "~/components/workspace/DomainJoinControl";
import { EmailPreferenceToggle } from "~/components/workspace/EmailPreferenceToggle";
import {
  ExclusionChip,
  FindingExclusionsForm,
} from "~/components/workspace/FindingExclusionsForm";
import { InactiveDaysForm } from "~/components/workspace/InactiveDaysForm";
import { InviteForm } from "~/components/workspace/InviteForm";
import { JoinRequestActions } from "~/components/workspace/JoinRequestActions";
import { LeakAlertsToggle } from "~/components/workspace/LeakAlertsToggle";
import { TeamAccessToggle } from "~/components/billing/TeamControls";
import { MemberActions } from "~/components/workspace/MemberActions";
import { OnPremisesLogonsForm } from "~/components/workspace/OnPremisesLogonsForm";
import { MonthlyReportToggle } from "~/components/workspace/MonthlyReportToggle";
import {
  FeatureLockPanel,
  PlanBadge,
} from "~/components/workspace/FeatureLock";
import { RenewalAlertsToggle } from "~/components/workspace/RenewalAlertsToggle";
import { RightSizeStatementForm } from "~/components/workspace/RightSizeStatementForm";
import { RemoveEmailBlock } from "~/components/workspace/RemoveEmailBlock";
import { ReplayTourButton } from "~/components/workspace/ReplayTourButton";
import { RoleSelect } from "~/components/workspace/RoleSelect";
import { SendCurrentFindings } from "~/components/workspace/SendCurrentFindings";
import { SharedNotificationAddress } from "~/components/workspace/SharedNotificationAddress";
import { FinanceRecipients } from "~/components/workspace/FinanceRecipients";
import { Card, Pill } from "~/components/ui";
import { env, reverseTrialEnabled } from "~/env";
import {
  BLOCK_REASON_LABELS,
  deliveryLabel,
  EMAIL_JOB_LABELS,
} from "~/lib/emailDeliveryLabels";
import { exclusionLikePatterns } from "~/lib/findingExclusions";
import { fmtDate, fmtDateTime, workspaceLabel } from "~/lib/format";
import { ROLE_DESCRIPTION } from "~/lib/roles";
import { upgradePath } from "~/lib/upgrade";
import { loadTrial } from "~/server/trialStore";
import { hasRole, inviteExpiry, requireAccess } from "~/server/access";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import {
  auditLog,
  chatIntegrations,
  emailBlocks,
  emailDeliveries,
  memberships,
  syncRuns,
  tenantUsers,
} from "~/server/db/schema";
import { currentFindingsRecipients } from "~/server/currentFindings";
import { holdsJoinableDomain, pendingJoinRequests } from "~/server/domainJoin";
import { emailEnabled } from "~/server/email";
import { hasFeature } from "~/server/entitlement";
import { loadSharedAddress } from "~/server/notificationAddress";
import { onPremisesSyncedUser } from "~/server/onPremisesLogons";
import {
  listRecipients,
  MAX_RECIPIENTS_PER_KIND,
  RECIPIENT_NAME_MAX,
  recipientState,
} from "~/server/report/recipients";
import { SyncStepList } from "~/components/workspace/SyncStepList";

const Capability = ({
  ok,
  label,
  okText,
  warnText,
  hint,
}: {
  ok: boolean | null;
  label: string;
  okText: string;
  warnText: string;
  hint?: string;
}) => (
  <div className="flex items-start gap-3 py-2">
    <span
      aria-hidden="true"
      className={`mt-1 inline-block size-2 shrink-0 rounded-full ${
        ok === null ? "bg-line-strong" : ok ? "bg-moss" : "bg-gold"
      }`}
    />
    <div>
      <div className="text-sm font-medium">{label}</div>
      <div className="text-ink-soft text-sm">
        {ok === null ? "Unknown: run a sync" : ok ? okText : warnText}
      </div>
      {ok === false && hint && (
        <div className="text-ink-faint mt-1 max-w-xl text-xs">{hint}</div>
      )}
    </div>
  </div>
);

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const ctx = await requireAccess("viewer");
  // The trial email switch stays reachable once the workspace had a trial,
  // also after the switch is turned off, so a choice can always be undone.
  const hadTrial = ctx.tenant.isDemo
    ? false
    : (await loadTrial(ctx.tenant)) !== null;
  const isAdmin = hasRole(ctx, "admin");
  const isOwner = hasRole(ctx, "owner");
  // Workspace settings are read-only in the shared demo: an admin role there is
  // granted to every visitor, so editable controls would mutate shared state.
  const canEdit = isAdmin && !ctx.tenant.isDemo;
  const inviteEmailsActive = emailEnabled() && !ctx.tenant.isDemo;
  // Renewal reminders belong to the renewal savings plan.
  const renewalReminders = hasFeature(ctx.entitlement, "renewalPlans");
  const canRightSize = hasFeature(ctx.entitlement, "rightSizing");
  const canChat = hasFeature(ctx.entitlement, "chatAlerts");

  const [
    members,
    runs,
    activity,
    joinRequests,
    joinByDomain,
    deliveries,
    blocks,
    sharedAddress,
    findingsRecipients,
    excludedAccounts,
    financeRecipients,
    chatDestinations,
    chatHistory,
    onPremises,
  ] = await Promise.all([
    withTenant(db, ctx.tenant.id, (session) =>
      session.query.memberships.findMany({
        where: eq(memberships.tenantId, ctx.tenant.id),
      }),
    ),
    withTenant(db, ctx.tenant.id, (session) =>
      session.query.syncRuns.findMany({
        where: eq(syncRuns.tenantId, ctx.tenant.id),
        orderBy: desc(syncRuns.startedAt),
        limit: 8,
      }),
    ),
    isAdmin
      ? withTenant(db, ctx.tenant.id, (session) =>
          session.query.auditLog.findMany({
            where: eq(auditLog.tenantId, ctx.tenant.id),
            orderBy: desc(auditLog.createdAt),
            limit: 30,
          }),
        )
      : Promise.resolve([]),
    // Access requests and the "Who can join" setting are for owners and
    // admins only. Domain join runs for the one workspace colleagues are
    // matched to (connected to their Microsoft tenant, or holding their
    // company email domain); elsewhere the control would do nothing, so it
    // is not shown.
    isAdmin && !ctx.tenant.isDemo
      ? pendingJoinRequests(db, ctx.tenant.id)
      : Promise.resolve([]),
    isAdmin ? holdsJoinableDomain(db, ctx.tenant) : Promise.resolve(false),
    // Email delivery names recipients, so it is for owners and admins only.
    canEdit
      ? withTenant(db, ctx.tenant.id, (session) =>
          session.query.emailDeliveries.findMany({
            where: eq(emailDeliveries.tenantId, ctx.tenant.id),
            orderBy: desc(emailDeliveries.createdAt),
            limit: 8,
          }),
        )
      : Promise.resolve([]),
    canEdit
      ? withTenant(db, ctx.tenant.id, (session) =>
          session.query.emailBlocks.findMany({
            where: eq(emailBlocks.tenantId, ctx.tenant.id),
            orderBy: asc(emailBlocks.email),
          }),
        )
      : Promise.resolve([]),
    // The shared notification address names a mailbox, so it stays with the
    // owners and admins of a real workspace.
    canEdit ? loadSharedAddress(ctx.tenant.id) : Promise.resolve(null),
    // Who a requested send of the current findings would reach, named before
    // the admin sets one off.
    canEdit
      ? currentFindingsRecipients(ctx.tenant.id)
      : Promise.resolve([] as string[]),
    // How many synced accounts the saved exclusions match, counted in SQL.
    ctx.tenant.findingExclusions.length > 0
      ? withTenant(db, ctx.tenant.id, (session) =>
          session
            .select({ n: sql<number>`count(*)::int` })
            .from(tenantUsers)
            .where(
              and(
                eq(tenantUsers.tenantId, ctx.tenant.id),
                or(
                  ...exclusionLikePatterns(
                    ctx.tenant.findingExclusions,
                  ).flatMap((p) => [
                    ilike(tenantUsers.upn, p),
                    ilike(tenantUsers.displayName, p),
                  ]),
                ),
              ),
            )
            .then((rows) => rows[0]?.n ?? 0),
        )
      : Promise.resolve(null),
    // Finance recipients are addresses outside the workspace: owners and
    // admins of a real workspace only.
    canEdit ? listRecipients(ctx.tenant.id, "finance") : Promise.resolve([]),
    canChat && !ctx.tenant.isDemo
      ? withTenant(db, ctx.tenant.id, (session) =>
          session.query.chatIntegrations.findMany({
            where: eq(chatIntegrations.tenantId, ctx.tenant.id),
            columns: {
              provider: true,
              urlHint: true,
              enabled: true,
              wasteAlerts: true,
              reclaimApprovals: true,
              wasteMinMonthlyCents: true,
              lastDeliveryAt: true,
              lastDeliveryOk: true,
              lastDeliveryError: true,
            },
          }),
        )
      : Promise.resolve([]),
    canChat && !ctx.tenant.isDemo
      ? withTenant(db, ctx.tenant.id, (session) =>
          session
            .select({
              id: chatDeliveries.id,
              provider: chatIntegrations.provider,
              eventType: chatDeliveries.eventType,
              status: chatDeliveries.status,
              attempts: chatDeliveries.attempts,
              lastError: chatDeliveries.lastError,
              createdAt: chatDeliveries.createdAt,
              nextAttemptAt: chatDeliveries.nextAttemptAt,
              destinationVersion: chatDeliveries.destinationVersion,
              version: chatIntegrations.version,
              enabled: chatIntegrations.enabled,
              wasteAlerts: chatIntegrations.wasteAlerts,
              reclaimApprovals: chatIntegrations.reclaimApprovals,
            })
            .from(chatDeliveries)
            .innerJoin(
              chatIntegrations,
              and(
                eq(chatIntegrations.id, chatDeliveries.integrationId),
                eq(chatIntegrations.tenantId, ctx.tenant.id),
              ),
            )
            .where(eq(chatDeliveries.tenantId, ctx.tenant.id))
            .orderBy(desc(chatDeliveries.createdAt))
            .limit(20)
            .then((rows) =>
              rows.map((row) => ({
                id: row.id,
                provider: row.provider,
                eventType: row.eventType,
                status: row.status,
                attempts: row.attempts,
                lastError: row.lastError,
                createdAt: row.createdAt,
                nextAttemptAt: row.nextAttemptAt,
                canRetry: canReplayDelivery(row, row),
              })),
            ),
        )
      : Promise.resolve([]),
    canEdit
      ? withTenant(db, ctx.tenant.id, (session) =>
          session
            .select({
              synced: sql<number>`count(*)::int`,
              imported: sql<number>`count(${tenantUsers.workloadActivity} ->> 'onPremisesLastLogon')::int`,
            })
            .from(tenantUsers)
            .where(
              and(
                eq(tenantUsers.tenantId, ctx.tenant.id),
                onPremisesSyncedUser,
              ),
            )
            .then((rows) => rows[0]),
        )
      : undefined,
  ]);
  // The monthly executive report to finance belongs to the executive report.
  const execReport = hasFeature(ctx.entitlement, "execReport");
  // Without the plan nothing is sent and a switch can only be turned off, so
  // a switch is shown while it is still on and disappears once it is off.
  const sharedRenewal = sharedAddress?.renewalAlerts ?? true;

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 pb-8">
      <header className="rise rise-1">
        <h1 className="font-display text-3xl tracking-tight">Settings</h1>
      </header>

      <div className="rise rise-2 flex flex-col gap-6">
        <Card title="Workspace">
          <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-ink-faint">Organization</dt>
              <dd className="mt-0.5 font-medium">
                {ctx.tenant.name ?? "Unknown"}
              </dd>
            </div>
            <div>
              <dt className="text-ink-faint">Tenant ID</dt>
              <dd className="mt-0.5 font-mono text-xs">
                {ctx.tenant.tid ?? "Not connected to Microsoft yet"}
              </dd>
            </div>
            <div>
              <dt className="text-ink-faint">Connected since</dt>
              <dd className="mt-0.5">
                {!ctx.tenant.consentedAt && !ctx.tenant.isDemo
                  ? "Imported workspace, not connected yet"
                  : fmtDate(ctx.tenant.consentedAt)}
              </dd>
            </div>
            <div className="border-line mt-2 border-t pt-4 sm:col-span-2">
              <h3 className="text-ink-faint text-[11px] font-medium tracking-[0.16em] uppercase">
                Data &amp; detection
              </h3>
            </div>
            <div>
              <dt className="text-ink-faint">Currency</dt>
              <dd className="mt-0.5">
                {canEdit ? (
                  <CurrencySelect value={ctx.tenant.currency} />
                ) : (
                  ctx.tenant.currency
                )}
              </dd>
            </div>
            <div>
              <dt className="text-ink-faint">Inactivity threshold</dt>
              <dd className="mt-0.5">
                {canEdit ? (
                  <InactiveDaysForm value={ctx.tenant.inactiveDays} />
                ) : (
                  `${ctx.tenant.inactiveDays} days`
                )}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-ink-faint">Excluded accounts</dt>
              <dd className="mt-0.5">
                {canEdit ? (
                  <FindingExclusionsForm
                    value={ctx.tenant.findingExclusions}
                    matched={excludedAccounts}
                  />
                ) : ctx.tenant.findingExclusions.length > 0 ? (
                  <ul
                    aria-label="Excluded account patterns"
                    className="mt-1 flex flex-wrap gap-2"
                  >
                    {ctx.tenant.findingExclusions.map((p) => (
                      <li key={p}>
                        <ExclusionChip pattern={p} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  "None"
                )}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-ink-faint flex items-center gap-2">
                Features your organization does not use
                <PlanBadge feature="rightSizing" locked={!canRightSize} />
              </dt>
              <dd className="mt-1">
                {!canRightSize ? (
                  <p className="text-ink-soft text-sm">
                    Mark E5 capabilities your organization does not use to
                    surface usage-based moves from E5 to E3, on Pro.{" "}
                    <Link
                      href={upgradePath("rightSizing")}
                      className="hover:text-ink underline underline-offset-4"
                    >
                      See plans
                    </Link>
                  </p>
                ) : (
                  <RightSizeStatementForm
                    value={ctx.tenant.rightSizeUnusedFeatures}
                    readOnly={!canEdit}
                    readOnlyHint={
                      ctx.tenant.isDemo
                        ? "Read-only in the demo workspace. In a live workspace, admins can tick unused E5 capabilities here and refresh findings."
                        : "Only workspace owners and admins can change this statement."
                    }
                  />
                )}
              </dd>
            </div>
            <div>
              <dt className="text-ink-faint">Contract renewals</dt>
              <dd className="mt-0.5">
                <Link
                  href="/app/renewals"
                  className="hover:text-ink underline underline-offset-4"
                >
                  Manage renewal calendar
                </Link>
              </dd>
            </div>
            <div className="border-line mt-2 border-t pt-4 sm:col-span-2">
              <h3 className="text-ink-faint text-[11px] font-medium tracking-[0.16em] uppercase">
                Notifications &amp; product experience
              </h3>
            </div>
            <div>
              <dt className="text-ink-faint">Leak alert emails</dt>
              <dd className="mt-0.5">
                {canEdit ? (
                  <LeakAlertsToggle initial={ctx.tenant.leakAlerts} />
                ) : ctx.tenant.leakAlerts ? (
                  "On"
                ) : (
                  "Off"
                )}
              </dd>
            </div>
            <div>
              <dt className="text-ink-faint">Monthly PDF report</dt>
              <dd className="mt-0.5">
                {canEdit ? (
                  <MonthlyReportToggle initial={ctx.tenant.monthlyReport} />
                ) : ctx.tenant.monthlyReport ? (
                  "On"
                ) : (
                  "Off"
                )}
              </dd>
            </div>
            <div>
              <dt className="text-ink-faint flex items-center gap-2">
                Renewal reminders
                <PlanBadge feature="renewalPlans" locked={!renewalReminders} />
              </dt>
              <dd className="mt-0.5">
                {!renewalReminders ? (
                  <>
                    <span className="text-ink-soft text-sm">
                      Emails 90, 60 and 30 days before annual renewals, on Pro.{" "}
                      <Link
                        href={upgradePath("renewalPlans")}
                        className="hover:text-ink underline underline-offset-4"
                      >
                        See plans
                      </Link>
                    </span>
                    {canEdit && ctx.tenant.renewalAlerts && (
                      <div className="mt-1">
                        <RenewalAlertsToggle initial />
                      </div>
                    )}
                  </>
                ) : canEdit ? (
                  <RenewalAlertsToggle initial={ctx.tenant.renewalAlerts} />
                ) : ctx.tenant.renewalAlerts ? (
                  "On"
                ) : (
                  "Off"
                )}
                {renewalReminders && (
                  <p className="text-ink-faint mt-1 text-xs">
                    Monthly subscriptions get the 30 day one only when included
                    on the Renewals page. Trial-only subscriptions get none.
                  </p>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-ink-faint">Product tour</dt>
              <dd className="mt-0.5">
                <ReplayTourButton storageId={ctx.membership.id} />
              </dd>
            </div>
            {canEdit && (
              <>
                <div className="border-line mt-2 border-t pt-4 sm:col-span-2">
                  <h3 className="text-ink-faint text-[11px] font-medium tracking-[0.16em] uppercase">
                    Email me
                  </h3>
                  <p className="text-ink-soft mt-1 text-sm">
                    Your own copy for this workspace, sent to{" "}
                    {ctx.membership.email}. Other admins decide for themselves.
                  </p>
                </div>
                <div>
                  <dt className="sr-only">Weekly digest email</dt>
                  <dd>
                    <EmailPreferenceToggle
                      job="digest"
                      label="Weekly digest"
                      initial={!ctx.membership.digestOptOut}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="sr-only">Monthly report email</dt>
                  <dd>
                    <EmailPreferenceToggle
                      job="report"
                      label="Monthly report"
                      initial={!ctx.membership.reportOptOut}
                    />
                    {!ctx.tenant.monthlyReport && (
                      <p className="text-ink-faint mt-1 text-xs">
                        Applies once the monthly PDF report is on for this
                        workspace.
                      </p>
                    )}
                  </dd>
                </div>
                {(renewalReminders || !ctx.membership.renewalOptOut) && (
                  <div>
                    <dt className="sr-only">Renewal reminder emails</dt>
                    <dd>
                      <EmailPreferenceToggle
                        job="renewal"
                        label="Renewal reminders"
                        initial={!ctx.membership.renewalOptOut}
                      />
                      {!ctx.tenant.renewalAlerts && (
                        <p className="text-ink-faint mt-1 text-xs">
                          Applies once renewal reminders are on for this
                          workspace.
                        </p>
                      )}
                    </dd>
                  </div>
                )}
                {(reverseTrialEnabled() || hadTrial) && (
                  <div>
                    <dt className="sr-only">Pro trial emails</dt>
                    <dd>
                      <EmailPreferenceToggle
                        job="trial"
                        label="Pro trial emails"
                        initial={!ctx.membership.trialOptOut}
                      />
                    </dd>
                  </div>
                )}
              </>
            )}
          </dl>
        </Card>

        {onPremises && onPremises.synced > 0 && (
          <Card title="On-premises sign-in dates">
            <OnPremisesLogonsForm
              synced={onPremises.synced}
              imported={onPremises.imported}
            />
          </Card>
        )}

        <div id="chat-alerts" className="scroll-mt-6">
          {canChat ? (
            <Card title="Teams, Slack & webhook alerts">
              <ChatAlertsSettings
                key={ctx.tenant.id}
                destinations={chatDestinations}
                deliveries={chatHistory}
                canEdit={canEdit && !ctx.user.isDemo}
                currency={ctx.tenant.currency}
              />
            </Card>
          ) : (
            <FeatureLockPanel
              feature="chatAlerts"
              overQuantity={ctx.entitlement.state === "overQuantity"}
            />
          )}
        </div>

        {canEdit && (
          <Card title="Shared notification address">
            <SharedNotificationAddress
              verifiedEmail={
                sharedAddress?.verifiedAt ? sharedAddress.email : null
              }
              pendingEmail={sharedAddress?.pendingEmail ?? null}
              pendingExpires={
                sharedAddress?.tokenExpiresAt
                  ? fmtDateTime(sharedAddress.tokenExpiresAt)
                  : null
              }
              digest={sharedAddress?.digest ?? true}
              report={sharedAddress?.report ?? true}
              leakAlerts={sharedAddress?.leakAlerts ?? true}
              renewalAlerts={
                renewalReminders || sharedRenewal ? sharedRenewal : null
              }
            />
          </Card>
        )}

        {canEdit && (execReport || financeRecipients.length > 0) && (
          <div id="finance-delivery" className="scroll-mt-6">
            <Card
              title="Monthly executive report to finance"
              badge={<PlanBadge feature="execReport" locked={!execReport} />}
            >
              <FinanceRecipients
                recipients={financeRecipients.map((r) => ({
                  id: r.id,
                  email: r.email,
                  name: r.name,
                  state: recipientState(r),
                  pendingExpires:
                    r.verifyExpiresAt &&
                    r.verifyExpiresAt.getTime() > Date.now()
                      ? fmtDateTime(r.verifyExpiresAt)
                      : null,
                }))}
                canManage={canEdit}
                addBlocked={
                  execReport
                    ? null
                    : "Adding finance recipients is included in Pro. Nothing is sent without it; existing recipients can still be removed."
                }
                max={MAX_RECIPIENTS_PER_KIND}
                nameMax={RECIPIENT_NAME_MAX}
              />
            </Card>
          </div>
        )}
        {canEdit && !execReport && financeRecipients.length === 0 && (
          <div id="finance-delivery" className="scroll-mt-6">
            <Card
              title="Monthly executive report to finance"
              badge={<PlanBadge feature="execReport" locked />}
            >
              <p className="text-ink-soft text-sm">
                Email the one-page executive savings report to your CFO or
                finance team on the first of each month, on Pro.{" "}
                <Link
                  href={upgradePath("execReport")}
                  className="hover:text-ink underline underline-offset-4"
                >
                  See plans
                </Link>
              </p>
            </Card>
          </div>
        )}

        {canEdit && (
          <Card title="Email delivery">
            <p className="text-ink-soft text-sm">
              {env.RESEND_WEBHOOK_SECRET
                ? "The weekly digest, the monthly report, renewal reminders, leak alerts and the executive report to finance, with what the mail provider reported back."
                : "Delivery tracking is not available on this installation. Sent only means the mail provider accepted the message, not that it arrived."}
            </p>
            {deliveries.length === 0 ? (
              <p className="text-ink-soft mt-3 text-sm">No emails sent yet.</p>
            ) : (
              <ul className="mt-3 flex flex-col">
                {deliveries.map((d) => (
                  <li
                    key={d.id}
                    className="border-line flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b py-2 text-sm last:border-b-0"
                  >
                    <span className="min-w-0">
                      <span className="font-medium">
                        {EMAIL_JOB_LABELS[d.job]}
                      </span>
                      <span className="text-ink-faint ml-2 text-xs break-all">
                        {d.recipient}
                      </span>
                    </span>
                    <span className="text-ink-soft text-xs">
                      {deliveryLabel(d)}
                      <span className="text-ink-faint ml-2 font-mono text-[11px] whitespace-nowrap">
                        {fmtDateTime(
                          d.deliveryEventAt ?? d.sentAt ?? d.createdAt,
                        )}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {blocks.length > 0 && (
              <div className="border-line mt-4 border-t pt-4">
                <h3 className="text-sm font-medium">Blocked addresses</h3>
                <p className="text-ink-faint mt-0.5 text-xs">
                  LicenseMeter no longer sends the digest, the report, renewal
                  reminders or leak alerts to these addresses, because the mail
                  provider reported a permanent failure.
                </p>
                <ul className="mt-1 flex flex-col">
                  {blocks.map((b) => (
                    <li
                      key={b.email}
                      className="border-line flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 border-b py-2 text-sm last:border-b-0"
                    >
                      <span className="min-w-0 font-medium break-all">
                        {b.email}
                      </span>
                      <span className="flex items-center gap-3">
                        <span className="text-ink-soft text-xs">
                          {BLOCK_REASON_LABELS[b.reason]}
                          <span className="text-ink-faint ml-2 font-mono text-[11px] whitespace-nowrap">
                            {fmtDate(b.createdAt)}
                          </span>
                        </span>
                        <RemoveEmailBlock email={b.email} />
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-ink-faint mt-2 max-w-xl text-xs">
                  Clearing a block means the address is mailed again on the next
                  send. It does not repair the mailbox, and the mail provider
                  keeps a suppression list of its own, so a mailbox that is
                  still broken can stay undeliverable and be blocked again.
                </p>
              </div>
            )}
            <div className="border-line mt-4 border-t pt-4">
              <h3 className="text-sm font-medium">Send the current findings</h3>
              <div className="mt-1">
                <SendCurrentFindings
                  recipientCount={
                    findingsRecipients.filter(
                      (email) =>
                        !blocks.some(
                          (b) => b.email === email.trim().toLowerCase(),
                        ),
                    ).length
                  }
                  blockedCount={
                    findingsRecipients.filter((email) =>
                      blocks.some(
                        (b) => b.email === email.trim().toLowerCase(),
                      ),
                    ).length
                  }
                />
              </div>
            </div>
          </Card>
        )}

        <Card title="Detection capabilities">
          <Capability
            ok={ctx.tenant.hasP1}
            label="Entra ID P1 sign-in activity"
            okText="Per-user last sign-in is available."
            warnText="No Entra ID P1/P2, falling back to usage-report activity."
            hint="Without P1, inactivity detection uses workload reports only, which is slightly less precise."
          />
          <Capability
            ok={
              ctx.tenant.concealedNames === null
                ? null
                : !ctx.tenant.concealedNames
            }
            label="Identifiable usage reports"
            okText="Usage reports include user names. Per-user findings enabled."
            warnText="Report names are concealed (Microsoft default since 2021); usage-based findings are aggregate only."
            hint="A Global Administrator can change this in Microsoft 365 admin center > Settings > Org settings > Reports (the change is audit-logged)."
          />
          <Capability
            ok={
              ctx.tenant.copilotSignal === null
                ? null
                : ctx.tenant.copilotSignal !== "none"
            }
            label="Copilot usage data"
            okText="Copilot usage report is readable."
            warnText="No Copilot usage data found (no Copilot licenses, or the report is unavailable)."
          />
        </Card>

        <Card title="Sync history">
          {runs.length === 0 ? (
            <p className="text-ink-soft text-sm">No syncs yet.</p>
          ) : (
            <>
              <ul className="flex flex-col">
                {runs.map((run) => (
                  <li
                    key={run.id}
                    className="border-line flex flex-col gap-2 border-b py-3 text-sm first:pt-0 last:border-b-0 last:pb-0"
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span
                        aria-hidden="true"
                        className={`inline-block size-2 rounded-full ${
                          run.status === "success"
                            ? "bg-moss"
                            : run.status === "running"
                              ? "bg-gold motion-safe:animate-pulse"
                              : run.status === "partial"
                                ? "bg-gold"
                                : "bg-danger"
                        }`}
                      />
                      <span className="font-medium capitalize">
                        {run.status}
                      </span>
                      <span className="text-ink-faint tnum">
                        {fmtDateTime(run.startedAt)}
                      </span>
                    </div>
                    <SyncStepList steps={run.steps} error={run.error} />
                  </li>
                ))}
              </ul>
              <div className="mt-3 text-right">
                <Link
                  href="/app/settings/sync-history"
                  className="text-ink hover:text-brand-text text-xs font-medium underline-offset-4 hover:underline"
                >
                  View all runs →
                </Link>
              </div>
            </>
          )}
        </Card>

        <Card title="Members">
          <ul className="flex flex-col">
            {members.map((m) => (
              <li
                key={m.id}
                className="border-line flex items-center justify-between gap-3 border-b py-2.5 text-sm last:border-b-0"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">
                    {m.name ?? m.email}
                    {m.id === ctx.membership.id && (
                      <span className="text-ink-faint ml-2 text-xs">(you)</span>
                    )}
                    {m.mspTeamMemberId && (
                      <Pill tone="outline" className="ml-2">
                        Shared team
                      </Pill>
                    )}
                  </div>
                  <div className="text-ink-faint truncate text-xs">
                    {m.email}
                    {/* No object id and no earlier sign-in: an open invite. */}
                    {!m.oid &&
                      (inviteExpiry(m.createdAt) < new Date()
                        ? " · invite expired"
                        : ` · invited, expires ${fmtDate(inviteExpiry(m.createdAt))}`)}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  {isAdmin &&
                  !ctx.tenant.isDemo &&
                  m.id !== ctx.membership.id &&
                  !m.mspTeamMemberId &&
                  (m.role !== "owner" || isOwner) ? (
                    <RoleSelect
                      membershipId={m.id}
                      role={m.role}
                      allowOwner={isOwner}
                    />
                  ) : (
                    <Pill tone="slate" title={ROLE_DESCRIPTION[m.role]}>
                      {m.role}
                    </Pill>
                  )}
                  {isAdmin && !ctx.tenant.isDemo && !m.mspTeamMemberId && (
                    <MemberActions
                      membershipId={m.id}
                      canResend={!m.oid}
                      canRemove={m.id !== ctx.membership.id}
                    />
                  )}
                </div>
              </li>
            ))}
          </ul>

          {ctx.tenant.mspAccountId && !ctx.tenant.isDemo && (
            <div className="border-line mt-4 flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <h3 className="text-sm font-medium">Shared team access</h3>
                <p className="text-ink-faint mt-0.5 text-xs">
                  {ctx.tenant.mspTeamAccess
                    ? "The team of the MSP or Enterprise plan this workspace is attached to can open it. Turning this off removes those people at once."
                    : "The team of the MSP or Enterprise plan this workspace is attached to cannot open it."}
                </p>
              </div>
              {isOwner && (
                <TeamAccessToggle enabled={ctx.tenant.mspTeamAccess} />
              )}
            </div>
          )}

          {joinRequests.length > 0 && (
            <div
              id="access-requests"
              className="border-line mt-4 scroll-mt-24 border-t pt-4"
            >
              <h3 className="text-sm font-medium">Access requests</h3>
              <p className="text-ink-faint mt-0.5 text-xs">
                Colleagues matched by their Microsoft tenant or verified company
                email. Approve to give viewer access to dashboards, findings and
                exports. Decline to keep access closed. Requesters can check
                their status in LicenseMeter and receive an email when
                notifications are enabled.
              </p>
              <ul className="mt-1 flex flex-col">
                {joinRequests.map((r) => (
                  <li
                    key={r.id}
                    className="border-line flex flex-col items-stretch justify-between gap-3 border-b py-2.5 text-sm last:border-b-0 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">
                        {r.name ?? r.email}
                      </div>
                      <div className="text-ink-faint truncate text-xs">
                        {r.email} · asked {fmtDate(r.createdAt)}
                      </div>
                    </div>
                    <div className="min-w-0 sm:shrink-0">
                      <JoinRequestActions requestId={r.id} email={r.email} />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {joinByDomain && (
            <DomainJoinControl
              domain={ctx.tenant.domain}
              tenantConnected={Boolean(ctx.tenant.tid)}
              initial={ctx.tenant.domainJoinMode}
              canEdit={isOwner}
            />
          )}

          {isAdmin && !ctx.tenant.isDemo && (
            <InviteForm
              allowOwner={isOwner}
              inviteEmailsActive={inviteEmailsActive}
            />
          )}
          {ctx.tenant.isDemo && (
            <p className="text-ink-faint mt-3 text-xs">
              Members are fixed in the demo workspace.
            </p>
          )}
        </Card>

        {isAdmin && (
          <Card title="Activity">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-ink-soft text-sm">Recent workspace changes.</p>
              <div className="flex gap-3 text-xs">
                <Link
                  href="/app/settings/activity"
                  className="hover:text-ink underline"
                >
                  Full activity log
                </Link>
                <a
                  href="/api/export/audit"
                  className="hover:text-ink underline"
                >
                  Export CSV
                </a>
              </div>
            </div>
            {activity.length === 0 ? (
              <p className="text-ink-soft text-sm">No activity recorded yet.</p>
            ) : (
              <ul className="flex flex-col">
                {activity.map((entry) => (
                  <li
                    key={entry.id}
                    className="border-line flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b py-2 text-sm last:border-b-0"
                  >
                    <span className="min-w-0">
                      <span className="font-medium">
                        {entry.action.replaceAll("_", " ")}
                      </span>
                      <span className="text-ink-faint ml-2 text-xs break-all">
                        {entry.actorEmail ?? entry.actorOid}
                      </span>
                    </span>
                    <span className="text-ink-faint font-mono text-[11px] whitespace-nowrap">
                      {fmtDateTime(entry.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-ink-faint mt-3 text-xs">
              Exports, price changes, membership and sync actions. Kept with the
              workspace, deleted with it.
            </p>
          </Card>
        )}

        {isOwner && !ctx.tenant.isDemo && (
          <DangerZone tenantName={workspaceLabel(ctx.tenant)} />
        )}
        {ctx.tenant.isDemo && (
          <p className="text-ink-faint text-xs">
            This is the demo workspace: synthetic data, refreshed on every sync.
            Connect a real tenant from a Microsoft sign-in to see your own
            numbers.
          </p>
        )}
      </div>
    </div>
  );
}
