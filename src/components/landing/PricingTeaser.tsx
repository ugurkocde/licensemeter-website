import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import {
  ENTERPRISE_INCLUDED_TENANTS,
  ENTERPRISE_PRICE_YEAR,
  MSP_EXTRA_TENANT_PRICE,
  MSP_INCLUDED_TENANTS,
  PLAN_PRICES,
  TRIAL_DAYS,
} from "~/lib/pricing";
import { formatEuro } from "~/lib/pricingContent";
import { SLA_TERMS, formatPct } from "~/lib/sla";
import { PeriodSwitch } from "./PeriodSwitch";

function Price({ price }: { price: { month: number; year: number } }) {
  return (
    <>
      {(["month", "year"] as const).map((period) => (
        <span key={period} data-period={period}>
          {formatEuro(price[period], "en")} <small>/ {period}</small>
        </span>
      ))}
    </>
  );
}

const PLANS = [
  {
    id: "free",
    name: "Free",
    pitch: "Find unused seats across your tenants.",
    points: [
      "Unlimited scans and monitoring",
      "Microsoft 365 and SaaS findings with monthly costs",
      "PDF reports, CSV exports and PowerShell scripts",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    pitch: "Track the savings your team delivers.",
    points: [
      "Everything in Free, plus a savings ledger and email support",
      `Signed DPA and a ${formatPct(SLA_TERMS.availabilityTargetPct, "en")} uptime target`,
      "MCP server, white-label PDF reports and 24 months of history",
    ],
  },
  {
    id: "msp",
    name: "MSP",
    pitch: "Manage licenses for multiple clients.",
    points: [
      "Everything in Pro across your client tenants",
      <span key="tenants">
        {MSP_INCLUDED_TENANTS} client tenants included, then{" "}
        <Price price={MSP_EXTRA_TENANT_PRICE} /> per additional tenant
      </span>,
      "Branded client reports, a sub-processor DPA and an onboarding call",
    ],
  },
] as const;

export function PricingTeaser({
  signInEnabled,
  signInHref,
  reverseTrial,
}: {
  signInEnabled: boolean;
  signInHref: string;
  reverseTrial: boolean;
}) {
  return (
    <section
      id="plans"
      className="lm-wrap lm-section lm-periods"
      aria-labelledby="plans-heading"
    >
      <div className="text-center">
        <h2 id="plans-heading" className="lm-heading">
          Scanning is <em>free.</em>
        </h2>
        <p className="mt-4 mb-7 text-lg text-balance text-[var(--lm-body)]">
          Compare plans for reporting, support and client management.
        </p>
        <PeriodSwitch name="plan-period" label="Billing period" />
      </div>
      <div className="lm-plans">
        {PLANS.map((plan) => (
          <article data-plan={plan.id} key={plan.id}>
            <h3 className="text-2xl font-semibold tracking-[-0.045em]">
              {plan.name}
            </h3>
            <p className="mt-2 text-[var(--lm-body)]">{plan.pitch}</p>
            <p className="lm-price">
              {plan.id === "free" ? (
                <>
                  €0 <small>forever</small>
                </>
              ) : (
                <Price price={PLAN_PRICES[plan.id]} />
              )}
            </p>
            <ul className="mb-9 grid gap-4">
              {plan.points.map((point, index) => (
                <li
                  key={index}
                  className="flex items-start gap-3 text-[0.9375rem] leading-relaxed"
                >
                  <Check
                    className="mt-1 shrink-0 text-[var(--lm-teal)]"
                    size={16}
                    aria-hidden="true"
                  />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
            {plan.id === "free" ? (
              <Link
                href={signInEnabled ? signInHref : "/support"}
                className="lm-button mt-auto"
              >
                {signInEnabled ? "Start free" : "Request scan access"}
              </Link>
            ) : (
              <Link
                href="/pricing"
                className={`lm-button mt-auto ${plan.id === "pro" ? "lm-primary" : ""}`}
              >
                Explore {plan.name} <ArrowRight size={16} aria-hidden="true" />
              </Link>
            )}
          </article>
        ))}
      </div>
      <div className="mx-auto max-w-xl text-center text-sm leading-relaxed text-[var(--lm-body)]">
        <p>
          Yearly billing saves two months. Prices exclude VAT.{" "}
          {reverseTrial
            ? `New customers can try Pro free for 14 days without a card. MSP starts with a ${TRIAL_DAYS}-day trial.`
            : `Paid plans include a ${TRIAL_DAYS}-day trial.`}
        </p>
        <p className="mt-3">
          Several tenants of your own? Enterprise covers{" "}
          {ENTERPRISE_INCLUDED_TENANTS} company tenants from{" "}
          {formatEuro(ENTERPRISE_PRICE_YEAR, "en")} per year, with one shared
          team and priority support.
        </p>
        <Link href="/pricing" className="lm-text-link mt-3">
          Compare every feature <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
