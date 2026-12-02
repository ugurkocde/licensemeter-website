import { ScanLine } from "lucide-react";
import type { LandingActionProps } from "~/components/landing/LandingSections";
import {
  FindingsTable,
  HeroActions,
  SampleLink,
  SampleTotal,
  TrustLine,
} from "./heroParts";

export function HeroNavA(action: LandingActionProps) {
  return (
    <div className="hp-a">
      <section
        id="get-started"
        aria-labelledby="preview-hero-heading"
        className="hp-shell hp-a-hero"
      >
        <div className="hp-a-lead">
          <h1 id="preview-hero-heading" className="hp-title">
            Stop paying for
            <br className="hidden xl:block" /> licenses nobody uses.
          </h1>
          <div>
            <p className="hp-lede mb-5">
              Find unused Microsoft 365 licenses and SaaS seats, and see what
              they cost in euros per month alongside your AI spend.
            </p>
            <HeroActions action={action} />
            <TrustLine />
          </div>
        </div>
        <div className="hp-ledger" id="sample-tenant">
          <div className="hp-panel-bar">
            <span className="inline-flex items-center gap-2">
              <ScanLine size={17} aria-hidden="true" /> License findings
            </span>
            <span className="hp-sample-label">Sample tenant</span>
          </div>
          <div className="hp-ledger-content">
            <div>
              <h2 className="hp-nav-caption">Unused license cost</h2>
              <p className="hp-total">
                <SampleTotal />
              </p>
              <p className="text-ink-soft text-[13px]">
                per month in the sample tenant
              </p>
              <SampleLink />
            </div>
            <FindingsTable />
          </div>
        </div>
      </section>
    </div>
  );
}
