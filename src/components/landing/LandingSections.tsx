import Link from "next/link";
import { ArrowRight, CalendarDays } from "lucide-react";
import { DemoLink } from "~/components/demo/DemoBooking";
import { CompareLinks } from "./CompareLinks";
import { FeatureShowcase } from "./FeatureShowcase";
import { ScanLink, type ScanProps } from "./HomeHero";
import { PricingTeaser } from "./PricingTeaser";
import { Testimonial } from "./Testimonial";

export function LandingSections({
  demoEnabled,
  reverseTrial,
  ...scan
}: ScanProps & { demoEnabled: boolean; reverseTrial: boolean }) {
  return (
    <>
      <section
        id="product-tour"
        aria-labelledby="how-it-works"
        className="lm-wrap lm-section"
      >
        <div className="mb-9 flex flex-wrap items-center justify-between gap-5 lg:mb-14">
          <h2 className="lm-heading" id="how-it-works">
            How LicenseMeter <em>works.</em>
          </h2>
          {demoEnabled ? (
            <form action="/api/auth/demo" method="post">
              <button type="submit" className="lm-text-link">
                Open the sample tenant{" "}
                <ArrowRight size={17} aria-hidden="true" />
              </button>
            </form>
          ) : (
            <Link href="#sample-tenant" className="lm-text-link">
              Open the sample tenant <ArrowRight size={17} aria-hidden="true" />
            </Link>
          )}
        </div>
        <FeatureShowcase />
      </section>
      <Testimonial />
      <PricingTeaser {...scan} reverseTrial={reverseTrial} />
      <CompareLinks />
      <section className="lm-close lm-section text-center">
        <div className="lm-wrap">
          <h2 className="lm-heading">
            Find unused licenses <em>before renewal.</em>
          </h2>
          <p>
            Run your first scan and keep monitoring for free. No credit card
            required.
          </p>
          <div className="lm-actions justify-center">
            <ScanLink {...scan} />
            <DemoLink placement="landing" className="lm-button">
              <CalendarDays size={18} aria-hidden="true" />
              Book a 30-minute demo
            </DemoLink>
          </div>
          {scan.signInEnabled && (
            <p className="lm-terms">
              By signing in you agree to the <Link href="/terms">Terms</Link>,
              including the <Link href="/dpa">data processing agreement</Link>,
              and the <Link href="/privacy">privacy policy</Link>.
            </p>
          )}
        </div>
      </section>
    </>
  );
}
