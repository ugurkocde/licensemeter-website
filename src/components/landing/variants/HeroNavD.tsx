import type { LandingActionProps } from "~/components/landing/LandingSections";
import { DEMO_FIGURES } from "~/lib/demoFigures";
import {
  ConnectorBand,
  HeroActions,
  SampleLink,
  SampleTotal,
  TrustLine,
} from "./heroParts";

export function HeroNavD(action: LandingActionProps) {
  return (
    <div className="hp-dark hp-d">
      <section id="get-started" aria-labelledby="preview-hero-heading">
        <div className="hp-d-grid">
          <div className="hp-d-copy">
            <h1 id="preview-hero-heading" className="hp-title">
              Stop paying for licenses nobody uses.
            </h1>
            <p className="hp-lede">
              Find unused Microsoft 365 licenses and SaaS seats, price them in
              euros per month, and track your AI spend.
            </p>
          </div>
          <div className="hp-d-proof" id="sample-tenant">
            <p className="hp-d-kicker">Unused licenses in the sample tenant</p>
            <div className="hp-d-number">
              <SampleTotal currency="EUR" />
            </div>
            <p className="hp-d-period">per month</p>
            <p className="hp-d-facts">
              {DEMO_FIGURES.users} users · {DEMO_FIGURES.findingsCount} findings
            </p>
            <SampleLink />
            <div className="mt-4">
              <HeroActions action={action} />
            </div>
            <TrustLine />
          </div>
        </div>
        <div className="hp-d-band">
          <ConnectorBand />
        </div>
      </section>
    </div>
  );
}
