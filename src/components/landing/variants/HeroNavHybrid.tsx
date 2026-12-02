import type { LandingActionProps } from "~/components/landing/LandingSections";
import { DEMO_FIGURES } from "~/lib/demoFigures";
import {
  ConnectorBand,
  FindingsTable,
  HeroActions,
  SampleLink,
  SampleTotal,
  TrustLine,
} from "./heroParts";

export function HeroNavHybrid(action: LandingActionProps) {
  return (
    <section
      id="get-started"
      aria-labelledby="preview-hero-heading"
      className="hp-hybrid hp-shell hp-a-hero"
    >
      <div className="hp-a-lead">
        <h1 id="preview-hero-heading" className="hp-title">
          Stop paying for
          <br className="hidden xl:block" /> licenses nobody uses.
        </h1>
        <div>
          <p className="hp-lede mb-5">
            Find unused Microsoft 365 licenses and SaaS seats, and see what they
            cost in euros per month alongside your AI spend.
          </p>
          <HeroActions action={action} />
          <TrustLine />
        </div>
      </div>
      <section
        id="sample-tenant"
        aria-labelledby="hybrid-sample-heading"
        className="hp-hybrid-panel"
      >
        <div className="hp-hybrid-savings">
          <h2 id="hybrid-sample-heading">
            Unused licenses in the sample tenant
          </h2>
          <p className="hp-total">
            <SampleTotal />
          </p>
          <p className="text-ink-soft">per month</p>
          <p className="text-ink-soft mt-4">
            {DEMO_FIGURES.users} users · {DEMO_FIGURES.findingsCount} findings
          </p>
          <SampleLink />
        </div>
        <div className="hp-hybrid-ledger">
          <span className="hp-sample-label">Sample tenant</span>
          <FindingsTable />
        </div>
      </section>
      <ConnectorBand />
    </section>
  );
}
