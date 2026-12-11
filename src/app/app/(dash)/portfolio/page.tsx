import type { Metadata } from "next";
import Link from "next/link";
import { Card, buttonClass } from "~/components/ui";
import { FeatureLockPanel } from "~/components/workspace/FeatureLock";
import { OpenWorkspaceButton } from "~/components/workspace/OpenWorkspaceButton";
import { PortfolioTable } from "~/components/workspace/PortfolioTable";
import { fmtDate, fmtMoney } from "~/lib/format";
import { requireAccess } from "~/server/access";
import { hasFeature } from "~/server/entitlement";
import { loadPortfolio } from "~/server/portfolio/data";

export const metadata: Metadata = { title: "Portfolio" };

export default async function PortfolioPage() {
  const ctx = await requireAccess("viewer");
  if (ctx.workspaces.length < 2) {
    return (
      <div className="mx-auto max-w-3xl pb-8">
        <header className="rise rise-1">
          <h1 className="font-display text-3xl tracking-tight">Portfolio</h1>
          <p className="text-ink-soft mt-2 max-w-2xl text-sm leading-relaxed">
            Portfolio reporting appears once you belong to two or more
            workspaces. Your current workspace is ready on the overview.
          </p>
        </header>
        <div className="rise rise-2 mt-8">
          <Card title="One workspace connected">
            <p className="text-ink-soft text-sm">
              Portfolio reporting appears once you belong to two or more
              workspaces. Ask a client to invite you to their workspace, or
              connect one client tenant per account.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link href="/app" className={buttonClass("primary")}>
                Open Overview
              </Link>
              <Link href="/app/connectors" className={buttonClass("secondary")}>
                Open Connectors
              </Link>
            </div>
          </Card>
        </div>
      </div>
    );
  }

  const now = new Date();
  const rows = await loadPortfolio(ctx, now);
  const currency = ctx.tenant.currency;
  const money = (cents: number) => fmtMoney(cents, currency);
  const totals = rows.reduce(
    (total, row) => ({
      waste: total.waste + (row.reportingWasteCents ?? 0),
      month: total.month + row.monthCents,
      toDate: total.toDate + row.toDateCents,
      healthy: total.healthy + Number(row.health === "healthy"),
    }),
    { waste: 0, month: 0, toDate: 0, healthy: 0 },
  );
  const stats = [
    { label: "Monthly waste", value: money(totals.waste) },
    { label: "Savings recovered this month", value: money(totals.month) },
    { label: "Recovered to date", value: money(totals.toDate) },
    {
      label: "Scan health",
      value: `${totals.healthy} of ${rows.length} healthy`,
    },
  ];
  const alerts = rows.flatMap((row) =>
    row.alerts.map((kind) => ({
      ws: row.ws,
      kind,
      message: {
        failed: "Last sync failed",
        stale: "Last sync was more than 48 hours ago",
        never: "No scan yet",
        wasteUp: "Monthly waste rose more than 20% in about 30 days",
        newLeaks: `${row.newLeaks} new leak ${row.newLeaks === 1 ? "finding" : "findings"} in the last 7 days`,
      }[kind],
    })),
  );

  return (
    <div className="mx-auto max-w-6xl space-y-8 pb-8">
      <header>
        <h1 className="font-display text-4xl font-medium tracking-tight text-balance">
          Portfolio
        </h1>
        <p className="text-ink-soft mt-2">
          Review {rows.length} workspaces. Totals are shown in {currency}.
        </p>
      </header>
      <dl className="border-line bg-card grid sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="border-line flex flex-col gap-2 border-t p-4 sm:odd:border-r lg:border-r lg:last:border-r-0"
          >
            <dt className="text-ink-soft flex-1 text-sm">{stat.label}</dt>
            <dd className="font-display mt-3 text-2xl tracking-tight tabular-nums">
              {stat.value}
            </dd>
            <dd className="text-ink-faint text-xs">As of {fmtDate(now)}</dd>
          </div>
        ))}
      </dl>
      <section aria-labelledby="portfolio-alerts" className="space-y-3">
        <h2
          id="portfolio-alerts"
          className="font-display text-2xl font-medium tracking-tight"
        >
          Portfolio alerts
        </h2>
        {!hasFeature(ctx.entitlement, "portfolioAlerts") ? (
          <FeatureLockPanel
            feature="portfolioAlerts"
            overQuantity={ctx.entitlement.state === "overQuantity"}
          />
        ) : alerts.length === 0 ? (
          <p className="text-ink-soft">No active alerts.</p>
        ) : (
          <ul className="border-line divide-line bg-card divide-y border-y">
            {alerts.map(({ ws, kind, message }) => (
              <li
                key={`${ws.id}:${kind}`}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2"
              >
                <div className="min-w-0 wrap-anywhere">
                  <p className="font-medium">{ws.name}</p>
                  <p className="text-ink-soft text-sm">{message}</p>
                </div>
                <OpenWorkspaceButton
                  tenantId={ws.id}
                  name={ws.name}
                  label="Open workspace"
                />
              </li>
            ))}
          </ul>
        )}
      </section>
      <PortfolioTable
        rows={rows}
        currency={currency}
        activeId={ctx.tenant.id}
      />
    </div>
  );
}
