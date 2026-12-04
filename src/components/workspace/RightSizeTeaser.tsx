import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { fmtMoney } from "~/lib/format";
import { planName } from "~/lib/planLabel";
import { upgradePath } from "~/lib/upgrade";
import { planFor } from "~/server/entitlement";

export const RightSizeTeaser = ({
  heading: Heading = "h2",
  summary,
  overQuantity = false,
  children,
}: {
  heading?: "h2" | "h3";
  summary?: { count: number; impact: number; currency: string };
  overQuantity?: boolean;
  children?: ReactNode;
}) => (
  <section className="group border-line bg-brand-soft/40 shadow-card md:hover:bg-brand-soft/25 flex w-full flex-col gap-3 rounded-2xl border p-5 motion-safe:transition-colors">
    <div>
      <Heading className="text-ink text-[15px] font-medium text-balance">
        Right-sizing{" "}
        {summary && (
          <sup className="tnum text-brand-text ml-1 text-[11px]">
            {summary.count}
          </sup>
        )}
      </Heading>
      {summary && (
        <div className="tnum text-brand-deep mt-1 text-2xl font-medium tracking-tight">
          {fmtMoney(summary.impact, summary.currency)}/mo
        </div>
      )}
      {children && (
        <p className="text-ink-soft mt-2 text-[13px] leading-relaxed text-pretty">
          {children}
        </p>
      )}
    </div>
    <Link
      href={upgradePath("rightSizing")}
      aria-label={
        overQuantity
          ? "Review your plan"
          : `Upgrade to ${planName(planFor("rightSizing"))}`
      }
      className="bg-brand-deep focus-visible:outline-brand-text grid size-8 shrink-0 place-items-center self-end rounded-full text-white focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <ArrowUpRight
        aria-hidden="true"
        className="size-4 motion-safe:transition-transform motion-safe:md:group-hover:rotate-45"
      />
    </Link>
  </section>
);
