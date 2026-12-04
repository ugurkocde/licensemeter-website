import Link from "next/link";
import { ArrowUpRight, Check } from "lucide-react";
import {
  ConnectorLogo,
  CONNECTOR_BRANDS,
  type ConnectorBrand,
} from "~/components/ConnectorLogo";
import { DemoButton } from "~/components/demo/DemoBooking";
import { SignInButtons } from "~/components/SignInButtons";
import type { LandingActionProps } from "~/components/landing/LandingSections";
import { DEMO_FIGURES, demoEuros } from "~/lib/demoFigures";

function TrustLine() {
  return (
    <ul className="home-hero-trust" aria-label="Scan details">
      {["Read-only by default", "Hosted in the EU", "No credit card"].map(
        (item) => (
          <li key={item}>
            <Check size={14} aria-hidden="true" />
            {item}
          </li>
        ),
      )}
    </ul>
  );
}

function FindingsTable() {
  return (
    <table className="home-hero-findings">
      <caption className="sr-only">Sample tenant findings by category</caption>
      <thead>
        <tr>
          <th scope="col">Finding category</th>
          <th scope="col">Monthly cost</th>
        </tr>
      </thead>
      <tbody>
        {sampleRows.map((row) => (
          <tr key={row.title}>
            <th scope="row">{row.title}</th>
            <td>€ {demoEuros(row.cents)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const displayBrands = new Set<ConnectorBrand>([
  "microsoft",
  "adobe",
  "zoom",
  "atlassian",
  "salesforce",
  "github",
  "openai",
  "claude",
]);

function ConnectorBand() {
  return (
    <div className="home-hero-connectors">
      <p>Connects to the tools you already pay for</p>
      <ul>
        {CONNECTOR_BRANDS.filter(({ id }) => displayBrands.has(id)).map(
          ({ id, name }) => (
            <li key={id}>
              <Link href={`/connectors/${id}`}>
                <span className="home-hero-logo">
                  <ConnectorLogo brand={id} size={19} />
                </span>
                {name}
              </Link>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}

const category = DEMO_FIGURES.byCategory;
const sampleRows = [
  {
    title: "Former employees",
    cents: category.leavers,
  },
  {
    title: "Unassigned licenses",
    cents: category.shelfware,
  },
  {
    title: "Inactive seats",
    cents: category.idle,
  },
  {
    title: "Unused Copilot seats",
    cents: category.copilotUnused,
  },
  {
    title: "Unmatched SaaS accounts",
    cents: category.orphaned,
  },
  {
    title: "Smaller license fits",
    cents: category.rightSizing,
  },
  {
    title: "Guest licenses",
    cents: category.guests,
  },
];

export function HomeHero(action: LandingActionProps) {
  return (
    <div className="marketing-design home-hero-surface">
      <section
        id="get-started"
        aria-labelledby="home-hero-heading"
        className="marketing-shell home-hero"
      >
        <div className="home-hero-lead">
          <h1 id="home-hero-heading" className="home-hero-title">
            Stop paying for
            <br className="hidden xl:block" /> licenses nobody uses.
          </h1>
          <div>
            <p className="home-hero-description mb-5">
              Find unused Microsoft 365 licenses and SaaS seats, and see what
              they cost in euros per month alongside your AI spend.
            </p>
            <div className="home-hero-actions">
              <SignInButtons
                {...action}
                primaryLabel="Run my free scan"
                showNote={false}
                afterPrimary={
                  <DemoButton
                    placement="hero"
                    size="hero"
                    className="w-full sm:w-auto"
                  />
                }
              />
            </div>
            <TrustLine />
          </div>
        </div>
        <section
          id="sample-tenant"
          aria-labelledby="home-hero-sample-heading"
          className="home-hero-panel"
        >
          <div className="home-hero-savings">
            <h2 id="home-hero-sample-heading">
              Unused licenses in the sample tenant
            </h2>
            <p className="home-hero-total">
              € {demoEuros(DEMO_FIGURES.monthlyWasteCents)}
            </p>
            <p className="text-ink-soft">per month</p>
            <p className="text-ink-soft mt-4">
              {DEMO_FIGURES.users} users · {DEMO_FIGURES.findingsCount} findings
            </p>
            <Link href="/sample-report" className="home-hero-report-link">
              See the full sample report{" "}
              <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
          </div>
          <div className="home-hero-ledger">
            <span className="home-hero-sample-label">Sample tenant</span>
            <FindingsTable />
          </div>
        </section>
        <ConnectorBand />
      </section>
    </div>
  );
}
