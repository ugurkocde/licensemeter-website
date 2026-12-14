import {
  ArrowDownToLine,
  LockKeyhole,
  MessageSquare,
  SlidersHorizontal,
} from "lucide-react";
import Link from "next/link";

import { fmtMoney, fmtNumber } from "~/lib/format";
import type { summarizeOptimization } from "~/server/waste/optimization";

export function OptimizationSummary({
  summary,
  currency,
  canRightSize,
}: {
  summary: ReturnType<typeof summarizeOptimization>;
  currency: string;
  canRightSize: boolean;
}) {
  const tiles = [
    {
      label: "Remove unused seats",
      rule: "removal",
      value: summary.removal,
      icon: ArrowDownToLine,
    },
    {
      label: "Right-size suites (E5 → E3)",
      rule: "right_size",
      value: summary.suiteRightSize,
      icon: SlidersHorizontal,
    },
    {
      label: "Right-size Copilot seats",
      rule: "copilot_chat_only",
      value: summary.copilotRightSize,
      icon: MessageSquare,
    },
  ] as const;
  const multiple = summary.rightSizingMultiple;

  return (
    <section
      className="border-line bg-card shadow-card rounded-2xl border p-4 sm:p-5"
      aria-labelledby="optimization-heading"
    >
      <h2
        id="optimization-heading"
        className="text-ink mb-3 text-sm font-semibold"
      >
        Optimization opportunities
      </h2>
      <div className="grid gap-3 md:grid-cols-3">
        {tiles.map(({ label, rule, value, icon: Icon }) => {
          const rightSizing = rule !== "removal";
          return (
            <Link
              key={rule}
              href={`/app/findings?rule=${rule}`}
              className={`border-line hover:border-line-strong min-w-0 rounded-xl border p-3.5 focus-visible:outline-2 focus-visible:outline-offset-2 ${rightSizing ? "bg-teal-soft" : "bg-card"}`}
            >
              <div className="text-ink-soft flex items-center justify-between gap-2">
                <Icon className="size-4" aria-hidden="true" />
                {rightSizing && !canRightSize && (
                  <LockKeyhole
                    className="size-4"
                    aria-label="Details require Pro"
                  />
                )}
              </div>
              <h3 className="text-ink mt-2 text-sm font-medium">{label}</h3>
              <p className="text-ink mt-1 [overflow-wrap:anywhere]">
                <span className="text-2xl font-semibold tabular-nums">
                  {fmtMoney(value.monthlyCents, currency)}
                </span>
                <span className="text-ink-soft text-xs">/mo</span>
              </p>
              <p className="text-ink-soft mt-1 text-xs [overflow-wrap:anywhere] tabular-nums">
                {fmtMoney(value.annualCents, currency)}/yr ·{" "}
                {fmtNumber(value.seats, currency)}{" "}
                {value.seats === 1 ? "seat" : "seats"}
              </p>
            </Link>
          );
        })}
      </div>
      {multiple !== null && multiple >= 1 && (
        <p className="text-ink-soft mt-3 text-sm">
          Right-sizing is worth{" "}
          {multiple.toLocaleString("en", { maximumFractionDigits: 1 })}× the
          removal savings.
        </p>
      )}
    </section>
  );
}
