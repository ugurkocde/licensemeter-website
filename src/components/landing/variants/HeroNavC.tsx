import { Cable, LayoutDashboard, ScanLine } from "lucide-react";
import { BrandMark } from "~/components/BrandMark";
import type { LandingActionProps } from "~/components/landing/LandingSections";
import { DEMO_BOOKING_URL } from "~/lib/support";
import {
  FindingsTable,
  HeroActions,
  SampleLink,
  SampleTotal,
  TrustLine,
} from "./heroParts";

export function HeroNavC(action: LandingActionProps) {
  return (
    <div className="hp-c">
      <section
        id="get-started"
        aria-labelledby="preview-hero-heading"
        className="hp-shell hp-c-hero"
      >
        <div className="hp-c-lead">
          <div>
            <h1 id="preview-hero-heading" className="hp-title">
              Stop paying for
              <br className="hidden sm:block" /> licenses nobody uses.
            </h1>
            <p className="hp-lede mt-5">
              See which Microsoft 365 and SaaS seats you can free up before
              renewal. Price each unused seat in euros per month and track AI
              spend in the same view.
            </p>
            <TrustLine />
          </div>
          <div className="hp-c-actions">
            <HeroActions action={action} layout="stacked" />
            <a
              href={DEMO_BOOKING_URL}
              className="hp-report-link mt-1 justify-center"
            >
              Book a 30-minute demo
            </a>
          </div>
        </div>
        <figure id="sample-tenant" className="hp-app-stage">
          <figcaption className="hp-stage-caption">
            <span>Findings from the sample tenant</span>
            <SampleLink />
          </figcaption>
          <div className="hp-app" aria-hidden="true" inert>
            <aside className="hp-app-sidebar">
              <p>
                <BrandMark size={17} /> LicenseMeter
              </p>
              <span>
                <LayoutDashboard size={15} /> Overview
              </span>
              <span className="hp-app-selected">
                <ScanLine size={15} /> Findings
              </span>
              <span>
                <Cable size={15} /> Connectors
              </span>
            </aside>
            <div className="hp-app-content">
              <p className="hp-nav-caption">Sample tenant / Findings</p>
              <div className="hp-app-title">
                <h2>Unused licenses</h2>
                <p>
                  <strong>
                    <SampleTotal />
                  </strong>{" "}
                  / month
                </p>
              </div>
              <FindingsTable />
            </div>
          </div>
        </figure>
      </section>
    </div>
  );
}
