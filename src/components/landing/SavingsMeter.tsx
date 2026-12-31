import Link from "next/link";
import { ArrowUpRight, ChartNoAxesColumn, ChevronDown } from "lucide-react";
import { DEMO_FIGURES } from "~/lib/demoFigures";
import { PeriodSwitch } from "./PeriodSwitch";

const {
  byCategory: costs,
  monthlyWasteCents,
  findingsCount,
  users,
} = DEMO_FIGURES;
const other = [
  { title: "Unused Copilot seats", cents: costs.copilotUnused },
  { title: "Smaller license fits", cents: costs.rightSizing },
  { title: "Guest licenses", cents: costs.guests },
  { title: "Unmatched SaaS accounts", cents: costs.orphaned },
];
const groups = [
  { title: "Unassigned licenses", cents: costs.shelfware, color: "#076760" },
  { title: "Inactive seats", cents: costs.idle, color: "#11ac96" },
  { title: "Former employees", cents: costs.leavers, color: "#77d6b7" },
  {
    title: "Other findings",
    cents: other.reduce((sum, item) => sum + item.cents, 0),
    color: "#ffb44c",
    breakdown: other,
  },
];

// Round cumulative positions so all segments together always fill the dial.
const ticks = 84;
function Dial() {
  let total = 0;
  return (
    <svg aria-hidden="true" viewBox="0 0 360 184" className="lm-dial">
      {groups.map(({ cents, color, title }) => {
        const first = Math.round((total / monthlyWasteCents) * ticks);
        total += cents;
        const end = Math.round((total / monthlyWasteCents) * ticks);
        return (
          <g key={title} stroke={color} strokeWidth="3.6" strokeLinecap="round">
            {Array.from({ length: end - first }, (_, index) => (
              <path
                key={index}
                d="M180 6v32"
                transform={`rotate(${-90 + ((first + index) * 180) / (ticks - 1)} 180 180)`}
              />
            ))}
          </g>
        );
      })}
    </svg>
  );
}

// Match the English plan prices on this page, retaining cents for savings.
const euros = new Intl.NumberFormat("en", {
  style: "currency",
  currency: "EUR",
});

function Amount({ cents }: { cents: number }) {
  return (
    <span className="lm-amount">
      <span data-period="month">{euros.format(cents / 100)}</span>
      <span data-period="year">{euros.format((cents * 12) / 100)}</span>
    </span>
  );
}

export function SavingsMeter() {
  return (
    <section
      id="sample-tenant"
      aria-labelledby="lm-sample-heading"
      className="lm-sample lm-periods"
    >
      <div className="lm-sample-header">
        <h2 id="lm-sample-heading">
          <ChartNoAxesColumn aria-hidden="true" size={21} strokeWidth={3} />
          Sample tenant
        </h2>
        <PeriodSwitch name="sample-period" label="Savings period" />
      </div>
      <div className="lm-gauge">
        <Dial />
        <div>
          <p>Potential savings</p>
          <Amount cents={monthlyWasteCents} />
          <span data-period="month">per month</span>
          <span data-period="year">per year</span>
        </div>
      </div>
      <ul className="lm-breakdown">
        {groups.map(({ title, color, cents, breakdown }) => {
          const label = (
            <>
              <span className="lm-swatch" style={{ backgroundColor: color }} />
              {title}
            </>
          );
          return (
            <li key={title}>
              {breakdown ? (
                <details>
                  <summary>
                    {label}
                    <ChevronDown size={14} aria-hidden="true" />
                    <Amount cents={cents} />
                  </summary>
                  <ul>
                    {breakdown.map((item) => (
                      <li key={item.title}>
                        {item.title}
                        <Amount cents={item.cents} />
                      </li>
                    ))}
                  </ul>
                </details>
              ) : (
                <>
                  {label}
                  <Amount cents={cents} />
                </>
              )}
            </li>
          );
        })}
      </ul>
      <div className="lm-sample-foot">
        <span>
          {users} users · {findingsCount} findings
        </span>
        <Link href="/sample-report">
          Sample report <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
