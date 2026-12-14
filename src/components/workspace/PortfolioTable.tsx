"use client";

import { useState } from "react";
import { Pill } from "~/components/ui";
import { OpenWorkspaceButton } from "~/components/workspace/OpenWorkspaceButton";
import { fmtMoney, fmtNumber } from "~/lib/format";
import type { PortfolioRow } from "~/server/portfolio/data";

export function PortfolioTable({
  rows,
  currency,
  activeId,
}: {
  rows: PortfolioRow[];
  currency: string;
  activeId: string;
}) {
  const [query, setQuery] = useState("");
  const filtered = rows.filter(({ ws }) =>
    ws.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const money = (cents: number | null) =>
    cents === null ? "—" : fmtMoney(cents, currency);
  return (
    <section aria-labelledby="portfolio-workspaces" className="space-y-3">
      <h2
        id="portfolio-workspaces"
        className="font-display text-2xl font-medium tracking-tight"
      >
        Workspaces
      </h2>
      <label className="block max-w-sm">
        <span className="sr-only">Search workspaces</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search workspaces"
          className="border-line-input bg-card w-full rounded-lg border px-3 py-2 text-sm"
        />
      </label>
      {filtered.length === 0 ? (
        <p className="text-ink-soft">No workspaces match your search.</p>
      ) : (
        <div className="border-line bg-card border-y">
          <table className="w-full text-left text-sm max-lg:block">
            <thead className="max-lg:sr-only">
              <tr className="border-line text-ink-soft border-b">
                {[
                  "Workspace",
                  "Seats",
                  "Spend / mo",
                  "Waste / mo",
                  "Findings",
                  "Scan health",
                  "Open",
                ].map((label) => (
                  <th key={label} scope="col" className="px-3 py-2 font-medium">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="max-lg:block">
              {filtered.map((row) => (
                <tr
                  key={row.ws.id}
                  className="border-line border-b last:border-b-0 max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:p-3"
                >
                  <th
                    scope="row"
                    className="min-w-0 text-left font-medium wrap-anywhere lg:px-3 lg:py-3"
                  >
                    {row.ws.name}
                    <div className="text-ink-faint mt-1 flex flex-wrap items-center gap-2 text-xs font-normal">
                      <span className="capitalize">{row.ws.role}</span>
                      {row.ws.id === activeId && <span>Current</span>}
                      {row.ws.isDemo && <Pill tone="slate">Demo</Pill>}
                    </div>
                  </th>
                  <td className="tabular-nums lg:px-3">
                    <span className="text-ink-soft lg:hidden">Seats </span>
                    {row.snapshot
                      ? fmtNumber(row.snapshot.purchasedSeats)
                      : "—"}
                  </td>
                  <td className="tabular-nums lg:px-3">
                    <span className="text-ink-soft lg:hidden">Spend / mo </span>
                    {money(row.reportingSpendCents)}
                  </td>
                  <td className="text-waste-text tabular-nums lg:px-3">
                    <span className="text-ink-soft lg:hidden">Waste / mo </span>
                    {money(row.reportingWasteCents)}
                  </td>
                  <td className="tabular-nums lg:px-3">
                    <span className="text-ink-soft lg:hidden">Findings </span>
                    {fmtNumber(row.openFindings)}
                  </td>
                  <td className="lg:px-3">
                    <Pill
                      tone={
                        row.health === "healthy"
                          ? "moss"
                          : row.health === "never"
                            ? "slate"
                            : "gold"
                      }
                    >
                      {row.health === "never"
                        ? "Never scanned"
                        : row.health[0]!.toUpperCase() + row.health.slice(1)}
                    </Pill>
                    {row.health !== "never" && (
                      <div className="text-ink-faint mt-1 text-xs">
                        {row.syncText}
                      </div>
                    )}
                  </td>
                  <td className="lg:px-3">
                    <OpenWorkspaceButton
                      tenantId={row.ws.id}
                      name={row.ws.name}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
