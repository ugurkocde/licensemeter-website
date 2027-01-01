import { describe, expect, it } from "vitest";

import {
  ENTERPRISE_PRICE_YEAR,
  enterprisePriceFor,
  MSP_INCLUDED_TENANTS,
  PLAN_PRICES,
} from "~/lib/pricing";
import {
  PLAN_IDS,
  PRICING_CONTENT,
  PRICING_LANGS,
  comparisonGroups,
  formatEuro,
  planPrice,
  pricingContent,
} from "~/lib/pricingContent";

/** The full page, as it reads once the Marketplace listing is published. */
const ALL_CHANNELS = { marketplace: true };

/** Every string anywhere in a content tree, keys excluded. */
const strings = (value: unknown): string[] => {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") {
    return Object.values(value).flatMap(strings);
  }
  return [];
};

const allStrings = (lang: (typeof PRICING_LANGS)[number]): string[] => [
  ...strings(PRICING_CONTENT[lang]),
  ...strings(comparisonGroups(lang, ALL_CHANNELS)),
];

const rowIds = (lang: (typeof PRICING_LANGS)[number]): string[] =>
  comparisonGroups(lang, ALL_CHANNELS).flatMap((g) =>
    g.rows.map((r) => `${g.id}/${r.id}`),
  );

describe("pricing content", () => {
  it("has the same plan ids in both languages", () => {
    for (const lang of PRICING_LANGS) {
      expect(Object.keys(PRICING_CONTENT[lang].plans)).toEqual([...PLAN_IDS]);
    }
  });

  it("has the same comparison rows in the same order in both languages", () => {
    expect(rowIds("de")).toEqual(rowIds("en"));
    expect(rowIds("en").length).toBeGreaterThan(20);
    for (const lang of PRICING_LANGS) {
      for (const group of comparisonGroups(lang, ALL_CHANNELS)) {
        expect(group.label).not.toBe("");
        for (const row of group.rows) {
          expect(row.label).not.toBe("");
          expect(row.cells).toHaveLength(PLAN_IDS.length);
        }
      }
    }
  });

  it("gives both languages the same cells, apart from the wording", () => {
    const kinds = (lang: (typeof PRICING_LANGS)[number]) =>
      comparisonGroups(lang, ALL_CHANNELS).map((g) =>
        g.rows.map((r) => r.cells.map((cell) => cell.kind)),
      );
    expect(kinds("de")).toEqual(kinds("en"));
  });

  it("has the same number of plan items, FAQ items and facts", () => {
    const { en, de } = PRICING_CONTENT;
    for (const id of PLAN_IDS) {
      expect(de.plans[id].items).toHaveLength(en.plans[id].items.length);
    }
    expect(de.faq.items).toHaveLength(en.faq.items.length);
    expect(de.facts.items).toHaveLength(en.facts.items.length);
    expect(de.buy.options).toHaveLength(en.buy.options.length);
    expect(de.metering.points).toHaveLength(en.metering.points.length);
  });

  it("puts Software Metering on both paid plans and nowhere in Free", () => {
    for (const lang of PRICING_LANGS) {
      const { plans } = PRICING_CONTENT[lang];
      expect(plans.free.spotlight).toBeUndefined();
      expect(plans.pro.spotlight).toMatch(/Software Metering/);
      expect(plans.msp.spotlight).toMatch(/Software Metering/);
      expect(
        plans.pro.items.some((item) => item.text.includes("Software Metering")),
      ).toBe(true);
      const row = comparisonGroups(lang, ALL_CHANNELS)
        .flatMap((g) => g.rows)
        .find((r) => r.id === "metering")!;
      expect(row.isNew).toBe(true);
      expect(row.cells.map((cell) => cell.kind)).toEqual(["no", "yes", "yes"]);
    }
  });

  it("puts white-label reports on both paid plans and nowhere in Free", () => {
    for (const lang of PRICING_LANGS) {
      const { plans } = PRICING_CONTENT[lang];
      expect(
        plans.pro.items.some((item) => /white-label/i.test(item.text)),
      ).toBe(true);
      expect(
        plans.free.items.some((item) => /white-label/i.test(item.text)),
      ).toBe(false);
      // The MSP card lists what it adds over Pro, so no duplicate line.
      expect(
        plans.msp.items.some((item) => /white-label/i.test(item.text)),
      ).toBe(false);
      const row = comparisonGroups(lang, ALL_CHANNELS)
        .flatMap((g) => g.rows)
        .find((r) => r.id === "whiteLabel")!;
      expect(row.cells.map((cell) => cell.kind)).toEqual(["no", "yes", "yes"]);
    }
  });

  it("lists the savings ledger on both paid plans and nowhere in Free", () => {
    for (const lang of PRICING_LANGS) {
      const { plans, faq } = PRICING_CONTENT[lang];
      const ledger = /savings ledger|einsparungsnachweis/i;
      expect(plans.pro.items.some((item) => ledger.test(item.text))).toBe(true);
      expect(plans.free.items.some((item) => ledger.test(item.text))).toBe(
        false,
      );
      // The MSP card lists what it adds over Pro, so no duplicate line.
      expect(plans.msp.items.some((item) => ledger.test(item.text))).toBe(
        false,
      );
      const row = comparisonGroups(lang, ALL_CHANNELS)
        .flatMap((g) => g.rows)
        .find((r) => r.id === "savingsLedger")!;
      expect(row.label).toMatch(ledger);
      expect(row.cells.map((cell) => cell.kind)).toEqual(["no", "yes", "yes"]);
      // Only confirmed reclaims count, reversals come off again, and
      // exclusions or reactivations never count.
      const answer = faq.items.find((item) => ledger.test(item.q))!.a;
      expect(answer).toMatch(/sync|synchronisierung/i);
      expect(answer).toMatch(/reversed|zurückgenommen/i);
      expect(answer).toMatch(/exclusions|ausnahmen/i);
    }
  });

  it("lists the executive report on both paid plans and nothing it does not ship", () => {
    for (const lang of PRICING_LANGS) {
      const { plans } = PRICING_CONTENT[lang];
      const report = /executive savings report|management-bericht/i;
      expect(plans.pro.items.some((item) => report.test(item.text))).toBe(true);
      expect(plans.free.items.some((item) => report.test(item.text))).toBe(
        false,
      );
      expect(plans.msp.items.some((item) => report.test(item.text))).toBe(
        false,
      );
      const row = comparisonGroups(lang, ALL_CHANNELS)
        .flatMap((g) => g.rows)
        .find((r) => r.id === "execReport")!;
      expect(row.cells.map((cell) => cell.kind)).toEqual(["no", "yes", "yes"]);
      // CFO share links and the monthly email to finance ship with it.
      const pro = plans.pro.items.find((item) => report.test(item.text))!;
      expect(pro.detail).toMatch(/share link|freigabelink/i);
      expect(pro.detail).toMatch(/email to finance|versand an die finanz/i);
      expect(row.label).toMatch(/share link|freigabelink/i);
    }
  });

  it("lists one-click reclaim on Pro only, with the read-only connector", () => {
    for (const lang of PRICING_LANGS) {
      const { plans } = PRICING_CONTENT[lang];
      const reclaim = /one-click reclaim|mit einem klick zurückholen/i;
      expect(plans.pro.items.some((item) => reclaim.test(item.text))).toBe(
        true,
      );
      expect(plans.free.items.some((item) => reclaim.test(item.text))).toBe(
        false,
      );
      const pro = plans.pro.items.find((item) => reclaim.test(item.text))!;
      expect(pro.detail).toMatch(/14/);
      expect(pro.detail).toMatch(/read-only|rein lesend/i);
      const row = comparisonGroups(lang, ALL_CHANNELS)
        .flatMap((g) => g.rows)
        .find((r) => r.id === "reclaim")!;
      expect(row.cells.map((cell) => cell.kind)).toEqual(["no", "yes", "yes"]);
    }
  });

  it("sells Free on what it does, not as the full product", () => {
    for (const lang of PRICING_LANGS) {
      const text = allStrings(lang).join("\n");
      expect(text).not.toMatch(/full product|vollständige[ns]? produkt/i);
    }
  });

  it("frames Pro by the whole tenant, not as a one-tenant limit", () => {
    for (const lang of PRICING_LANGS) {
      const { plans, faq } = PRICING_CONTENT[lang];
      const { pro } = plans;
      const text = [
        pro.audience,
        pro.pitch,
        ...pro.highlights,
        ...pro.items.flatMap((item) => [item.text, item.detail ?? ""]),
        ...faq.items.map((item) => item.a),
      ].join("\n");
      expect(text).not.toMatch(
        /for one tenant|covers (?:one|a single) tenant|für einen tenant|einen einzelnen tenant/i,
      );
      expect(text).toMatch(
        lang === "en"
          ? /unlimited users and devices/i
          : /unbegrenzte nutzer und geräte/i,
      );
    }
    const cells = (lang: (typeof PRICING_LANGS)[number]) => {
      const row = comparisonGroups(lang, ALL_CHANNELS)
        .flatMap((g) => g.rows)
        .find((r) => r.id === "tenantsCovered")!;
      return [
        row.label,
        ...row.cells.map((cell) =>
          cell.kind === "text" ? cell.text : cell.kind,
        ),
      ];
    };
    expect(cells("en")).toEqual([
      "Managed client tenants",
      "Self-serve",
      "1 workspace",
      `${MSP_INCLUDED_TENANTS}+`,
    ]);
    expect(cells("de")).toEqual([
      "Verwaltete Kunden-Tenants",
      "Selbst verwaltet",
      "1 Workspace",
      `${MSP_INCLUDED_TENANTS}+`,
    ]);
  });

  it("follows the writing rules in every string", () => {
    const banned: [string, RegExp][] = [
      ["em-dash", /\u2014/],
      ["en-dash", /\u2013/],
      ["spaced hyphen", / - /],
      // The SLA and its service credits are published at /sla and may be
      // named; promises the plans do not make stay banned. Priority support is
      // an Enterprise commitment only, checked below.
      ["Azure credit", /azure credit/i],
    ];
    for (const lang of PRICING_LANGS) {
      for (const text of allStrings(lang)) {
        for (const [name, pattern] of banned) {
          expect(pattern.test(text), `${lang}: ${name} in "${text}"`).toBe(
            false,
          );
        }
      }
    }
  });

  it("promises priority support on Enterprise only", () => {
    const priority = /priority support|bevorzugte[rn]? support/i;
    for (const lang of PRICING_LANGS) {
      const { plans, compare, facts, enterprise, faq } = PRICING_CONTENT[lang];
      expect(strings([plans, compare, facts]).join("\n")).not.toMatch(priority);
      expect(strings(enterprise).join("\n")).toMatch(priority);
      for (const { a } of faq.items.filter((i) => priority.test(i.a))) {
        expect(a).toContain("Enterprise");
      }
    }
  });

  it("sells the shared team on MSP and Enterprise, never on Pro", () => {
    for (const lang of PRICING_LANGS) {
      const { plans, enterprise } = PRICING_CONTENT[lang];
      const row = comparisonGroups(lang, ALL_CHANNELS)
        .find((g) => g.id === "msp")!
        .rows.find((r) => r.id === "mspTeam")!;
      expect(row.cells.map((cell) => cell.kind)).toEqual(["no", "no", "yes"]);
      expect(plans.msp.items.map((i) => i.text)).toContain(row.label);
      expect(plans.pro.items.map((i) => i.text)).not.toContain(row.label);
      expect(
        enterprise.items.some((i) => /one team|ein team/i.test(i.text)),
      ).toBe(true);
      const alerts = comparisonGroups(lang, ALL_CHANNELS)
        .find((g) => g.id === "msp")!
        .rows.find((r) => r.id === "portfolioAlerts")!;
      expect(plans.msp.items.map((i) => i.text)).toContain(alerts.label);
    }
  });

  it("prices Enterprise from the shared figures in both languages", () => {
    const { en, de } = PRICING_CONTENT;
    expect(de.enterprise.items).toHaveLength(en.enterprise.items.length);
    expect(ENTERPRISE_PRICE_YEAR).toBe(1990);
    expect(en.enterprise.note).toContain("3 company tenants included");
    expect(en.enterprise.note).toContain("€250");
    expect(enterprisePriceFor(1)).toBe(1990);
    expect(enterprisePriceFor(3)).toBe(1990);
    expect(enterprisePriceFor(10)).toBe(3740);
  });

  it("says every price covers unlimited users and devices", () => {
    expect(PRICING_CONTENT.en.unlimited.title).toMatch(
      /unlimited users.*unlimited devices/i,
    );
    expect(PRICING_CONTENT.de.unlimited.title).toMatch(
      /unbegrenzte nutzer.*unbegrenzte ger\u00e4te/i,
    );
  });

  it("states the limits and commitments of the model", () => {
    const row = (id: string) =>
      comparisonGroups("en", ALL_CHANNELS)
        .flatMap((g) => g.rows)
        .find((r) => r.id === id)!
        .cells.map((cell) => (cell.kind === "text" ? cell.text : cell.kind));
    expect(row("history")).toEqual(["12 months", "24 months", "24 months"]);
    expect(row("whiteLabel")).toEqual(["no", "yes", "yes"]);
    expect(row("support")).toEqual(["No support", "Email", "Email"]);
    expect(row("standardDpa")).toEqual(["yes", "yes", "yes"]);
    expect(row("signedDpa")).toEqual(["no", "yes", "yes"]);
    expect(row("subProcessorDpa")).toEqual(["no", "no", "yes"]);
    expect(row("onboarding")).toEqual(["no", "no", "yes"]);
  });

  it("takes prices from the shared figures and formats them per language", () => {
    expect(planPrice("free", "year")).toBe(0);
    expect(planPrice("pro", "month")).toBe(PLAN_PRICES.pro.month);
    expect(planPrice("msp", "year")).toBe(PLAN_PRICES.msp.year);
    expect(formatEuro(2990, "en")).toBe("€2,990");
    expect(formatEuro(2990, "de")).toBe("2.990\u00a0€");
    expect(formatEuro(99, "en")).toBe("€99");
    /* "2 months off" and "twelve months for the price of ten". */
    expect(PLAN_PRICES.pro.year).toBe(PLAN_PRICES.pro.month * 10);
    expect(PLAN_PRICES.msp.year).toBe(PLAN_PRICES.msp.month * 10);
  });

  it("describes Microsoft Marketplace only once people can buy there", () => {
    for (const lang of PRICING_LANGS) {
      const closed = { marketplace: false };
      const c = pricingContent(lang, closed);
      const shown = [
        ...c.buy.options.map((o) => o.title),
        ...c.faq.items.map((i) => i.q),
        ...comparisonGroups(lang, closed).flatMap((g) =>
          g.rows.map((r) => r.id),
        ),
      ].join(" ");
      expect(shown).not.toMatch(/marketplace/i);
      // Card checkout is still described, and nothing else went missing.
      expect(c.buy.options).toHaveLength(
        PRICING_CONTENT[lang].buy.options.length - 1,
      );
      expect(c.faq.items).toHaveLength(
        PRICING_CONTENT[lang].faq.items.length - 1,
      );
      expect(pricingContent(lang, ALL_CHANNELS)).toBe(PRICING_CONTENT[lang]);
    }
  });
});
