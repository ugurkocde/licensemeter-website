import { describe, expect, it } from "vitest";

import { blogPost } from "~/lib/blog";

import { HOME_COMPARE_GROUPS } from "./homeLinks";
import { STATUS_QUO_COMPARISONS } from ".";
import { product, ROUNDUPS, templatedCompareSlugs } from "./registry";

const knownCompareSlugs = new Set([
  ...templatedCompareSlugs(),
  ...STATUS_QUO_COMPARISONS.map((c) => c.slug),
]);

const germanCompareSlugs = new Set(templatedCompareSlugs());

/** True when a site path points at a page that is built. */
const exists = (href: string, germanEdition: boolean): boolean => {
  const m = /^(\/de)?\/(compare|blog)(?:\/([^/]+))?$/.exec(href);
  if (!m) return false;
  const [, de, section, slug] = m;
  if (Boolean(de) !== germanEdition) return false;
  if (section === "compare") {
    // Only templated pages have a German edition.
    const known = de ? germanCompareSlugs : knownCompareSlugs;
    return !slug || known.has(slug);
  }
  return !de && (slug ? blogPost(slug) !== undefined : true);
};

describe("homepage compare links", () => {
  it("only links pages that exist", () => {
    const hrefs = HOME_COMPARE_GROUPS.flatMap((g) =>
      g.links.map((l) => l.href),
    );
    expect(hrefs.length).toBeGreaterThan(0);
    expect(hrefs.filter((h) => !exists(h, false))).toEqual([]);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("covers the unindexed vendor and roundup pages", () => {
    const hrefs = HOME_COMPARE_GROUPS.flatMap((g) =>
      g.links.map((l) => l.href),
    );
    for (const slug of [
      "coreview",
      "admindroid",
      "avepoint-elements",
      "zylo",
      "excel-license-tracking",
      "unused-copilot-license-tools",
    ]) {
      expect(hrefs).toContain(`/compare/${slug}`);
    }
  });
});

describe("roundup answers, pricing tables and related links", () => {
  const hubs = ROUNDUPS.filter((r) => r.answer);

  it("covers the search hubs and the alternatives pages", () => {
    expect(hubs.map((r) => r.slug).sort()).toEqual([
      "best-microsoft-365-license-management-tools",
      "best-open-source-license-management-tools",
      "coreview-alternatives",
      "zylo-alternatives",
    ]);
  });

  it.each(hubs.map((r) => [r.slug, r] as const))(
    "%s links only pages that exist and keeps the Free plan claim",
    (_slug, r) => {
      expect(r.pricingTable).toBeDefined();
      for (const l of r.related ?? []) {
        expect(exists(l.href, false)).toBe(true);
        if (l.deHref) expect(exists(l.deHref, true)).toBe(true);
        expect(l.label.en).not.toContain("—");
        expect(l.body.de).not.toContain("—");
      }
      for (const lang of ["en", "de"] as const) {
        expect(r.answer![lang]).not.toContain("—");
      }
      expect(r.answer!.en).toContain("no seat or tenant limit");
      expect(r.answer!.en).toContain("client portfolio view");
    },
  );

  it("sends the hubs to the unindexed compare pages", () => {
    const linked = new Set(
      hubs.flatMap((r) => (r.related ?? []).map((l) => l.href)),
    );
    for (const href of [
      "/compare/unused-copilot-license-tools",
      "/compare/excel-license-tracking",
      "/compare/zylo-alternatives",
      "/compare/zylo",
      "/compare/bettercloud",
      "/compare/admindroid",
    ]) {
      expect(linked).toContain(href);
    }
  });
});

describe("competitor prices typed into the hub answers", () => {
  const cases = [
    ["best-microsoft-365-license-management-tools", "cipp", "EUR 99"],
    [
      "best-microsoft-365-license-management-tools",
      "m365-manager-plus",
      "$945",
    ],
    [
      "best-microsoft-365-license-management-tools",
      "m365-manager-plus",
      "$1,545",
    ],
    [
      "best-microsoft-365-license-management-tools",
      "syskit-point",
      "EUR 5,000",
    ],
    ["best-open-source-license-management-tools", "cipp", "EUR 99"],
    ["best-open-source-license-management-tools", "snipe-it", "39.99"],
    ["best-open-source-license-management-tools", "glpi", "EUR 19"],
  ] as const;

  it.each(cases)(
    "%s: %s %s still matches the product file",
    (slug, p, amount) => {
      const r = ROUNDUPS.find((x) => x.slug === slug)!;
      expect(r.answer!.en).toContain(amount);
      expect(product(p)!.pricing.en).toContain(amount);
    },
  );
});
