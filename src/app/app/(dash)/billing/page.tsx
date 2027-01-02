import { BillingRedirectButton } from "~/components/billing/BillingRedirectButton";
import {
  ConfirmationNotice,
  FeatureExplainer,
} from "~/components/billing/BillingNotices";
import { TeamSection } from "~/components/billing/TeamSection";
import { CoverageSection } from "~/components/billing/CoverageSection";
import {
  IntervalChoice,
  EnterpriseCard,
  PlanCard,
  type PlanCardStatus,
} from "~/components/billing/PlanCards";
import {
  SOURCE_LABEL,
  isRunning,
  parseBillingParams,
  planDateLine,
  stateLabel,
} from "~/components/billing/billingView";
import { Card, Pill } from "~/components/ui";
import { DowngradeList } from "~/components/workspace/Downgrade";
import { TrialActions } from "~/components/billing/TrialActions";
import { billingEnabled, env, polarEnabled, reverseTrialEnabled } from "~/env";
import { planBadge, planName } from "~/lib/planLabel";
import { TRIAL_DAYS, type PricedPlan } from "~/lib/pricing";
import { BILLING_EMAIL, INVOICE_MAILTO } from "~/lib/support";
import { hasRole, INVITE_TTL_DAYS, requireAccess } from "~/server/access";
import {
  checkoutAllowsTrial,
  mspCheckoutBlocker,
} from "~/server/billing/checkoutEligibility";
import { entitlementRowOf, polarProductId } from "~/server/billing/polar";
import { listCoverage } from "~/server/billing/mspAccount";
import { listTeam } from "~/server/billing/mspTeam";
import { downgradeChanges } from "~/server/downgrade";
import { loadDowngradeSetup } from "~/server/downgradeStore";
import { hasFeature, paidPlan } from "~/server/entitlement";
import { canExtendTrial } from "~/server/trial";
import { tenantHasPaid } from "~/server/trialDigest";
import { loadTrial } from "~/server/trialStore";
import { fmtDate } from "~/lib/format";

export const metadata = { title: "Plan and billing" };

const Shell = ({ children }: { children: React.ReactNode }) => (
  <div className="mx-auto flex max-w-4xl flex-col gap-6 pb-8">
    <header className="rise rise-1">
      <h1 className="font-display text-3xl tracking-tight">Plan and billing</h1>
    </header>
    {children}
  </div>
);

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Viewers and admins may look; every action below is owner-only.
  const ctx = await requireAccess("viewer");

  if (!billingEnabled()) {
    return (
      <Shell>
        <p className="rise rise-2 text-ink-soft text-sm">
          This install has every feature, so there is no plan to choose and
          nothing to buy.
        </p>
      </Shell>
    );
  }

  const { interval, feature, notice } = parseBillingParams(await searchParams);
  const { entitlement } = ctx;
  const isDemo = ctx.tenant.isDemo || ctx.user.isDemo;
  const isOwner = hasRole(ctx, "owner");
  const canAct = isOwner && !isDemo;

  // The caller's own MSP account, never one they merely sit under.
  const coverage = canAct ? await listCoverage(ctx) : null;
  const accountPlanRunning = (coverage?.quantity ?? 0) > 0;
  const team = coverage?.account ? await listTeam(coverage.account.id) : [];

  const badge = planBadge(entitlement);
  const dateLine = planDateLine(entitlement);
  const overQuantity = entitlement.state === "overQuantity";
  const running = isRunning(entitlement.state);

  // The provider behind whatever this owner pays for right now: the plan of
  // the active workspace, else the plan of their own MSP account.
  const payingThrough =
    running || overQuantity
      ? entitlement.source
      : accountPlanRunning
        ? (coverage?.source ?? null)
        : null;
  // One provider per owner: while a subscription runs, the other plan is only
  // offered through the same channel, so nobody ends up paying twice.
  const channelOpen = (channel: "marketplace" | "polar") =>
    payingThrough === null ||
    payingThrough === "comped" ||
    payingThrough === channel;
  const marketplaceUrl =
    env.MARKETPLACE_OFFER_URL && channelOpen("marketplace")
      ? env.MARKETPLACE_OFFER_URL
      : null;
  const cardCheckout = polarEnabled() && channelOpen("polar");

  const statusOf = (plan: PricedPlan): PlanCardStatus => {
    // A reverse trial is not a purchase: both plans stay on offer.
    const paid = paidPlan(entitlement);
    if (paid === plan) return "current";
    if (plan === "msp" && coverage?.plan === "msp") return "current";
    if (plan === "pro" && (paid === "msp" || paid === "enterprise"))
      return "included";
    return "available";
  };
  const enterpriseCurrent =
    paidPlan(entitlement) === "enterprise" || coverage?.plan === "enterprise";
  // An account has one plan at a time, so a running one has to end first.
  const accountPlanBlocks =
    accountPlanRunning && coverage?.source !== "marketplace"
      ? `You have a running ${planName(coverage?.plan ?? "msp")} plan. Email us to switch without paying twice.`
      : undefined;
  const mspBlocker =
    canAct && !accountPlanRunning && statusOf("msp") === "available"
      ? await mspCheckoutBlocker(ctx.tenant.id)
      : null;
  const blockedReason = (name: "MSP" | "Enterprise"): string | undefined => {
    switch (mspBlocker?.source) {
      case "polar":
        return mspBlocker.cancelAtPeriodEnd
          ? `You can buy ${name} by card once your Pro plan ends.`
          : `Cancel Pro in the billing portal. You can buy ${name} once Pro ends.`;
      case "comped":
        return `Contact us to move from complimentary Pro to ${name} by card.`;
      case "marketplace":
        return marketplaceUrl && name === "MSP"
          ? "MSP requires a separate Marketplace purchase. Cancel Pro in the Microsoft admin portal to avoid overlapping charges."
          : `Cancel Pro in the Microsoft admin portal. You can buy ${name} by card once Pro ends.`;
      default:
        return accountPlanBlocks;
    }
  };
  const trialFor = async (plan: PricedPlan) => {
    if (
      !canAct ||
      !cardCheckout ||
      statusOf(plan) !== "available" ||
      !polarProductId({ plan, interval }) ||
      (plan === "msp" && (mspBlocker || accountPlanRunning))
    ) {
      return false;
    }
    const owner =
      plan === "pro"
        ? { tenantId: ctx.tenant.id }
        : coverage?.account
          ? { mspAccountId: coverage.account.id }
          : null;
    const existing = owner ? await entitlementRowOf(owner) : null;
    return checkoutAllowsTrial(plan, existing, ctx.tenant);
  };
  const [proTrial, mspTrial] = await Promise.all([
    trialFor("pro"),
    trialFor("msp"),
  ]);
  const trialLine =
    proTrial && mspTrial
      ? `Both plans start with a ${TRIAL_DAYS}-day trial.`
      : proTrial
        ? `Pro starts with a ${TRIAL_DAYS}-day trial.`
        : mspTrial
          ? `MSP starts with a ${TRIAL_DAYS}-day trial.`
          : null;

  // The reverse trial of this workspace's Microsoft tenant, if it had one.
  const trial = isDemo ? null : await loadTrial(ctx.tenant);
  const hasPaid = trial ? await tenantHasPaid(ctx.tenant) : false;
  const onTrial = entitlement.state === "reverseTrial";
  // Extensions follow the kill switch and require no prior paid plan; the server checks again.
  const canExtend =
    reverseTrialEnabled() && !hasPaid && canExtendTrial(trial, new Date());
  // A trial that ran out and can still be extended once.
  const trialEnded =
    trial !== null && !onTrial && entitlement.state === "free" && canExtend;

  // What this workspace would lose when its plan ends, or what is paused now
  // that it has. A comp does not end, so it gets no list.
  const downgradeMode = isDemo
    ? null
    : running || entitlement.state === "reverseTrial"
      ? ("pro" as const)
      : entitlement.state === "free" || overQuantity
        ? ("free" as const)
        : null;
  const downgradeSetup = downgradeMode
    ? await loadDowngradeSetup(ctx.tenant)
    : null;
  // Share links and finance recipients are for owners and admins, as on the
  // executive report page.
  const downgradeItems =
    downgradeMode && downgradeSetup
      ? downgradeChanges(
          hasRole(ctx, "admin")
            ? downgradeSetup
            : {
                ...downgradeSetup,
                shareLinks: 0,
                snapshotLinks: 0,
                financeRecipients: 0,
              },
          downgradeMode,
        )
      : [];

  return (
    <Shell>
      {notice && (
        <div className="rise rise-2">
          <ConfirmationNotice notice={notice} />
        </div>
      )}
      {feature && !hasFeature(entitlement, feature) && (
        <div className="rise rise-2">
          <FeatureExplainer feature={feature} overQuantity={overQuantity} />
        </div>
      )}

      <div className="rise rise-2 flex flex-col gap-6">
        <Card title="Current plan">
          {isDemo ? (
            <p className="text-ink-soft text-sm">
              The demo workspace shows every feature. Plans apply to your own
              workspace.
            </p>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="font-display text-2xl tracking-tight">
                  {overQuantity
                    ? planName(coverage?.plan ?? "msp")
                    : planName(entitlement.plan)}
                </span>
                {badge && entitlement.state !== "free" && (
                  <Pill tone={badge.tone}>{stateLabel(entitlement.state)}</Pill>
                )}
              </div>
              <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
                {entitlement.source && (
                  <div>
                    <dt className="text-ink-faint">Paid through</dt>
                    <dd className="mt-0.5 font-medium">
                      {SOURCE_LABEL[entitlement.source]}
                    </dd>
                  </div>
                )}
                {dateLine && (
                  <div>
                    <dt className="text-ink-faint">Status</dt>
                    <dd className="mt-0.5">{dateLine}</dd>
                  </div>
                )}
              </dl>

              {onTrial && canAct && (
                <TrialActions canExtend={canExtend} canEnd />
              )}

              {trialEnded && trial && (
                <div className="flex flex-col gap-3">
                  <p className="text-ink-soft text-sm text-pretty">
                    Your free Pro trial ended on {fmtDate(trial.endsAt)}. You
                    can extend it once by 14 days.
                  </p>
                  {canAct && <TrialActions canExtend canEnd={false} />}
                </div>
              )}

              {entitlement.state === "free" && (
                <p className="text-ink-soft text-sm">
                  Free keeps every feature it has today, and your data is never
                  deleted if you go back. Features from a paid plan pause until
                  you upgrade again.
                </p>
              )}

              {overQuantity && (
                <div className="border-gold-soft bg-gold-soft text-gold-text rounded-xl border px-4 py-3 text-sm">
                  <p className="font-medium">
                    This workspace is not covered by the plan it is attached to.
                  </p>
                  <p className="mt-1">
                    The plan covers a set number of tenants, oldest first, and
                    this workspace is beyond that number, so it runs on Free.
                    Nothing is locked or deleted. To cover it, the owner of the
                    plan adds a tenant to the subscription or detaches another
                    workspace
                    {coverage?.account ? " in the list below." : "."}
                  </p>
                </div>
              )}

              {payingThrough === "polar" &&
                (canAct ? (
                  <BillingRedirectButton
                    target={{ kind: "portal" }}
                    label="Manage subscription"
                    variant="secondary"
                    className="sm:max-w-xs"
                  />
                ) : (
                  <p className="text-ink-faint text-xs">
                    A workspace owner manages the subscription.
                  </p>
                ))}
              {payingThrough === "marketplace" && (
                <p className="text-ink-soft text-sm">
                  This plan is on your Microsoft invoice. Changing the number of
                  tenants, the payment method or cancelling happens in the
                  Microsoft admin portal where the subscription was bought, not
                  here. Changes show up on this page within a few minutes.
                </p>
              )}
              {payingThrough === "comped" && (
                <p className="text-ink-soft text-sm">
                  LicenseMeter provides this plan, so there is nothing to pay or
                  manage.
                </p>
              )}
            </div>
          )}
        </Card>

        {downgradeMode && (
          <DowngradeList
            items={downgradeItems}
            mode={downgradeMode}
            planName={planName(entitlement.plan)}
          />
        )}

        <section
          aria-labelledby="plans-heading"
          className="flex flex-col gap-4"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <h2
                id="plans-heading"
                className="font-display text-xl tracking-tight"
              >
                Plans
              </h2>
              <p className="text-ink-soft mt-1 text-sm">
                Prices are in euros.{trialLine && ` ${trialLine}`}
                {!canAct &&
                  !isDemo &&
                  " Only a workspace owner can change the plan."}
              </p>
            </div>
            <IntervalChoice interval={interval} feature={feature} />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {(["pro", "msp"] as const).map((plan) => (
              <PlanCard
                key={plan}
                plan={plan}
                interval={interval}
                status={statusOf(plan)}
                canBuy={canAct}
                marketplaceUrl={marketplaceUrl}
                cardCheckout={cardCheckout}
                checkoutBlockedReason={
                  plan === "msp" ? blockedReason("MSP") : undefined
                }
              />
            ))}
            <EnterpriseCard
              current={enterpriseCurrent}
              canBuy={canAct}
              cardCheckout={
                cardCheckout &&
                polarProductId({ plan: "enterprise", interval: "year" }) !==
                  null
              }
              checkoutBlockedReason={blockedReason("Enterprise")}
            />
          </div>

          {!isDemo && (
            <div className="border-line bg-card text-ink-soft flex flex-col gap-2 rounded-xl border px-4 py-3 text-sm">
              {canAct && marketplaceUrl && (
                <p>
                  <span className="text-ink font-medium">
                    Prefer to pay through Microsoft?
                  </span>{" "}
                  Buy on{" "}
                  <a
                    href={marketplaceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-ink underline underline-offset-2"
                  >
                    Microsoft Marketplace
                    <span className="sr-only">, opens in a new tab</span>
                  </a>{" "}
                  instead of using a credit card. The plan is billed to your
                  organization&apos;s Microsoft billing account and appears on
                  your Microsoft invoice, so you can use your existing Microsoft
                  budget or credits where your agreement allows.
                </p>
              )}
              <p>
                <span className="text-ink font-medium">Need an invoice?</span>{" "}
                Email{" "}
                <a
                  href={INVOICE_MAILTO}
                  className="text-ink underline underline-offset-2"
                >
                  {BILLING_EMAIL}
                </a>{" "}
                and we will send you one.
              </p>
              {canAct && marketplaceUrl && cardCheckout && (
                <p className="text-ink-faint text-xs">
                  Card payments are handled by Polar, who is the merchant of
                  record.
                </p>
              )}
            </div>
          )}
        </section>

        {coverage?.account &&
          (accountPlanRunning || coverage.attachedCount > 0) && (
            <CoverageSection coverage={coverage} interval={interval} />
          )}
        {coverage?.account && (accountPlanRunning || team.length > 0) && (
          <TeamSection
            members={team}
            planRunning={accountPlanRunning}
            inviteTtlDays={INVITE_TTL_DAYS}
          />
        )}
        {(entitlement.plan === "msp" || entitlement.plan === "enterprise") &&
          !isDemo &&
          !coverage?.account && (
            <p className="text-ink-soft text-sm">
              This workspace is covered by{" "}
              {entitlement.plan === "msp"
                ? "an MSP plan"
                : "an Enterprise plan"}
              . The person who bought the plan manages which workspaces it
              covers and who is on its shared team.
            </p>
          )}
      </div>
    </Shell>
  );
}
