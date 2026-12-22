import type { Lang, Product, Roundup } from "~/lib/compare/types";

import { compareCopy } from "./copy";

const isOwnSite = (url: string): boolean => {
  try {
    return new URL(url).hostname.endsWith("licensemeter.com");
  } catch {
    return false;
  }
};

/** The page that backs a product's price, falling back to its website. */
const priceSource = (p: Product): string =>
  p.features.publicPricing?.source ?? p.url;

/**
 * What each tool in a roundup costs, one row per product, read from the
 * product files. Nothing is typed here, so a changed price is one edit.
 */
export const RoundupPricingTable = ({
  roundup,
  products,
  lang,
}: {
  roundup: Roundup;
  products: readonly Product[];
  lang: Lang;
}) => {
  const table = roundup.pricingTable;
  if (!table) return null;
  const t = compareCopy(lang);
  const showLicense = table.showLicense === true;

  return (
    <section className="mt-8" aria-labelledby="pricing-table-heading">
      <h2
        id="pricing-table-heading"
        className="font-display text-2xl tracking-tight"
      >
        {table.title[lang]}
      </h2>
      <div className="border-line mt-4 overflow-x-auto border">
        <table
          className="w-full border-collapse text-sm"
          style={{ minWidth: showLicense ? "680px" : "560px" }}
        >
          <thead>
            <tr className="border-line bg-card border-b text-left">
              <th
                scope="col"
                className="text-ink-faint px-4 py-3 text-xs font-medium tracking-[0.18em] uppercase"
              >
                {t.tool}
              </th>
              {showLicense && (
                <th
                  scope="col"
                  className="text-ink-faint px-4 py-3 text-xs font-medium tracking-[0.18em] uppercase"
                >
                  {t.license}
                </th>
              )}
              <th
                scope="col"
                className="text-ink-faint px-4 py-3 text-xs font-medium tracking-[0.18em] uppercase"
              >
                {t.priceColumn}
              </th>
              <th
                scope="col"
                className="text-ink-faint px-4 py-3 text-xs font-medium tracking-[0.18em] uppercase"
              >
                {t.source}
              </th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => {
              const src = priceSource(p);
              return (
                <tr
                  key={p.slug}
                  className={`border-line border-b align-top last:border-b-0 ${
                    p.slug === "licensemeter" ? "bg-card" : ""
                  }`}
                >
                  <th
                    scope="row"
                    className="text-ink px-4 py-3 text-left font-medium"
                  >
                    {p.name}
                  </th>
                  {showLicense && (
                    <td className="text-ink-soft px-4 py-3">
                      {p.repo?.license ?? "n/a"}
                    </td>
                  )}
                  <td className="text-ink-soft max-w-md px-4 py-3 leading-relaxed">
                    {p.pricing[lang]}
                  </td>
                  <td className="px-4 py-3">
                    <a
                      href={src}
                      rel={isOwnSite(src) ? undefined : "nofollow noopener"}
                      className="text-ink hover:text-brand-text underline underline-offset-4"
                    >
                      {t.source}
                    </a>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-ink-faint mt-3 max-w-3xl text-xs leading-relaxed">
        {table.note[lang]}
      </p>
    </section>
  );
};
