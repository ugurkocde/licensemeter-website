import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { LandingActionProps } from "~/components/landing/LandingSections";
import { ConnectorBand, HeroActions, TrustLine } from "./heroParts";
import { SampleTabs } from "./SampleTabs";

export function HeroNavB(action: LandingActionProps) {
  return (
    <div className="hp-b">
      <section
        id="get-started"
        aria-labelledby="preview-hero-heading"
        className="hp-shell hp-b-hero"
      >
        <Link href="/pricing" className="hp-pricing-pill">
          Free to use, no time limit{" "}
          <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
        <h1 id="preview-hero-heading" className="hp-title">
          Stop paying for
          <br className="hidden sm:block" /> licenses nobody uses.
        </h1>
        <p className="hp-lede">
          Find unused Microsoft 365 and SaaS seats, track AI spend, and see
          where you can cut your monthly bill.
        </p>
        <HeroActions action={action} layout="pill" />
        <TrustLine />
        <ConnectorBand />
        <SampleTabs />
      </section>
    </div>
  );
}
