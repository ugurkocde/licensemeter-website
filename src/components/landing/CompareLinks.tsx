import Link from "next/link";

import { HOME_COMPARE_GROUPS } from "~/lib/compare/homeLinks";

export function CompareLinks() {
  return (
    <section
      className="border-line border-t px-6 py-16 lg:py-20"
      aria-labelledby="compare-heading"
    >
      <div className="mx-auto grid max-w-6xl items-start gap-10 lg:grid-cols-[1fr_1.6fr] lg:gap-20">
        <div>
          <p className="text-brand-text text-xs font-medium tracking-[0.12em] uppercase">
            Comparing your options
          </p>
          <h2
            id="compare-heading"
            className="font-display mt-4 text-3xl font-semibold tracking-[-0.04em] text-balance sm:text-4xl"
          >
            Weigh it against the alternatives.
          </h2>
          <p className="text-ink-soft mt-5 max-w-md text-sm leading-7">
            Each comparison says where the other tool is the better choice, and
            every price and feature links its source.
          </p>
          <Link
            href="/compare"
            className="text-ink mt-5 inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4"
          >
            See all comparisons
          </Link>
        </div>
        <div className="grid gap-8 sm:grid-cols-2">
          {HOME_COMPARE_GROUPS.map((group) => (
            <div key={group.title}>
              <h3 className="text-sm font-semibold">{group.title}</h3>
              <ul className="mt-3 flex flex-col gap-1">
                {group.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="text-ink-soft hover:text-ink inline-flex min-h-11 items-center text-sm underline underline-offset-4"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
