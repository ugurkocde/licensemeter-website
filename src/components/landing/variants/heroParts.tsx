import Link from "next/link";
import { ArrowUpRight, Check } from "lucide-react";
import {
  ConnectorLogo,
  CONNECTOR_BRANDS,
  type ConnectorBrand,
} from "~/components/ConnectorLogo";
import { SignInButtons } from "~/components/SignInButtons";
import type { LandingActionProps } from "~/components/landing/LandingSections";
import { DEMO_FIGURES, demoEuros } from "~/lib/demoFigures";

import { sampleRows } from "./sampleRows";

export function HeroActions({
  action,
  layout = "default",
}: {
  action: LandingActionProps;
  layout?: "default" | "stacked" | "pill";
}) {
  return (
    <div className="hp-actions">
      <SignInButtons
        {...action}
        layout={layout}
        centered={layout === "pill"}
        primaryLabel="Run my free scan"
        showNote={false}
      />
    </div>
  );
}

export function TrustLine() {
  return (
    <ul className="hp-trust" aria-label="Scan details">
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

export function SampleLink({
  children = "See the full sample report",
}: {
  children?: React.ReactNode;
}) {
  return (
    <Link href="/sample-report" className="hp-report-link">
      {children}
      <ArrowUpRight size={15} aria-hidden="true" />
    </Link>
  );
}

export function SampleTotal({ currency = "€" }: { currency?: string }) {
  return (
    <>
      {currency} {demoEuros(DEMO_FIGURES.monthlyWasteCents)}
    </>
  );
}

export function FindingsTable() {
  return (
    <table className="hp-findings">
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

export function ConnectorBand() {
  return (
    <div className="hp-connectors">
      <p>Connects to the tools you already pay for</p>
      <ul>
        {CONNECTOR_BRANDS.filter(({ id }) => displayBrands.has(id)).map(
          ({ id, name }) => (
            <li key={id}>
              <Link href={`/connectors/${id}`}>
                <span className="hp-logo-tile">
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
