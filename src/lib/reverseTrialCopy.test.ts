import { describe, expect, it } from "vitest";

import { TRIAL_DAYS } from "~/lib/pricing";
import {
  PRICING_CONTENT,
  PRICING_LANGS,
  pricingContent,
} from "~/lib/pricingContent";
import { REVERSE_TRIAL_COPY } from "~/lib/reverseTrialCopy";
import {
  EXTEND_CLOSES_DAYS_AFTER_END,
  EXTEND_OPENS_DAYS_BEFORE_END,
  REVERSE_TRIAL_DAYS,
  REVERSE_TRIAL_EXTENSION_DAYS,
} from "~/server/trial";

const all = (lang: "en" | "de") => {
  const c = REVERSE_TRIAL_COPY[lang];
  return [
    c.band.title,
    c.band.body,
    c.proTag,
    ...c.faq.flatMap((f) => [f.q, f.a]),
  ];
};

describe("reverse trial copy", () => {
  it("stays off the pricing page until trials are on", () => {
    for (const lang of PRICING_LANGS) {
      const off = pricingContent(lang, { marketplace: true });
      expect(off.trialBand).toBeUndefined();
      expect(off).toBe(PRICING_CONTENT[lang]);
      const text = JSON.stringify(off);
      for (const item of all(lang)) expect(text).not.toContain(item);
    }
  });

  it("adds the band, the Pro tag and the FAQ once trials are on", () => {
    for (const lang of PRICING_LANGS) {
      const on = pricingContent(lang, {
        marketplace: false,
        reverseTrial: true,
      });
      const copy = REVERSE_TRIAL_COPY[lang];
      expect(on.trialBand).toEqual({ ...copy.band, proTag: copy.proTag });
      expect(on.faq.items.slice(0, copy.faq.length)).toEqual(copy.faq);
    }
  });

  it("states the terms that shipped", () => {
    expect([REVERSE_TRIAL_DAYS, REVERSE_TRIAL_EXTENSION_DAYS]).toEqual([
      14, 14,
    ]);
    expect([
      EXTEND_OPENS_DAYS_BEFORE_END,
      EXTEND_CLOSES_DAYS_AFTER_END,
    ]).toEqual([5, 14]);
    const en = all("en").join("\n");
    expect(en).toMatch(/14 days/);
    expect(en).toMatch(/once per Microsoft Entra tenant/);
    expect(en).toMatch(/extend it once by 14 days/);
    expect(en).toMatch(/Pro only, not MSP/);
    expect(en).toMatch(/at least 23 hours apart/);
    expect(en).toMatch(/signs in or opens LicenseMeter/);
    expect(en).toMatch(/read-only/);
    expect(en).toMatch(new RegExp(`${TRIAL_DAYS}-day card trial`));
  });

  it("follows the writing rules", () => {
    for (const lang of ["en", "de"] as const) {
      for (const text of all(lang)) {
        expect(text).not.toMatch(/[\u2013\u2014]| - /);
      }
    }
  });
});
