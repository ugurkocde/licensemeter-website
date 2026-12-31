import Link from "next/link";
import { ArrowRight, Check, ChevronRight } from "lucide-react";
import {
  ConnectorLogo,
  CONNECTOR_BRANDS,
  type ConnectorBrand,
} from "~/components/ConnectorLogo";
import { DemoButton } from "~/components/demo/DemoBooking";
import { ANNOUNCED_POST } from "~/lib/blog";
import { SavingsMeter } from "./SavingsMeter";

const displayBrands = new Set<ConnectorBrand>([
  "microsoft",
  "adobe",
  "zoom",
  "slack",
  "atlassian",
  "salesforce",
  "github",
  "openai",
  "claude",
]);

function ConnectorBand() {
  return (
    <div className="lm-connectors lm-wrap">
      <p>Connects to the tools you already pay for</p>
      <ul>
        {CONNECTOR_BRANDS.filter(({ id }) => displayBrands.has(id)).map(
          ({ id, name }) => (
            <li key={id}>
              <Link href={`/connectors/${id}`}>
                <ConnectorLogo brand={id} size={24} />
                {name}
              </Link>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}

export type ScanProps = { signInEnabled: boolean; signInHref: string };

export function ScanLink({ signInEnabled, signInHref }: ScanProps) {
  return (
    <Link
      href={signInEnabled ? signInHref : "/support"}
      className="lm-button lm-primary"
    >
      {signInEnabled ? "Run my free scan" : "Request scan access"}
      <ArrowRight size={18} aria-hidden="true" />
    </Link>
  );
}

export function HomeHero(action: ScanProps) {
  return (
    <section id="get-started" aria-labelledby="home-hero-heading">
      <div className="lm-hero">
        <div className="lm-hero-content lm-wrap">
          <div className="lm-copy">
            <Link href={`/blog/${ANNOUNCED_POST}`} className="lm-news">
              <span>New</span> Introducing Software Metering
              <ChevronRight size={15} aria-hidden="true" />
            </Link>
            <h1 id="home-hero-heading">
              Stop paying for <br />
              licenses <em>nobody uses.</em>
            </h1>
            <p>
              Find unused Microsoft 365 licenses and SaaS seats, see what they
              cost, and track your AI spend in one place.
            </p>
            <div className="lm-actions">
              <ScanLink {...action} />
              <DemoButton placement="hero" size="hero" className="lm-button" />
            </div>
            <ul className="lm-trust" aria-label="Scan details">
              {["Read-only scan", "EU hosted", "No credit card"].map((item) => (
                <li key={item}>
                  <Check size={15} aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
          <SavingsMeter />
        </div>
      </div>
      <ConnectorBand />
    </section>
  );
}
