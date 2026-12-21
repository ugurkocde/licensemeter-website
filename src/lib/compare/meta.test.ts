import { describe, expect, it } from "vitest";

import { compareSlugMetadata } from "./meta";
import { product, roundup } from "./registry";

describe("compareSlugMetadata search overrides", () => {
  it("uses the English roundup overrides and leaves German unchanged", () => {
    for (const slug of [
      "best-microsoft-365-license-management-tools",
      "best-open-source-license-management-tools",
    ]) {
      const r = roundup(slug)!;
      expect(r.seoTitle).toBeTruthy();
      const en = compareSlugMetadata("en", slug)!;
      expect(en.title).toBe(r.seoTitle);
      expect(en.description).toBe(r.seoDescription);
      const de = compareSlugMetadata("de", slug)!;
      expect(de.title).toBe(r.title.de);
      expect(de.description).toBe(r.description.de);
    }
  });

  it("uses the English vendor overrides and keeps the German template", () => {
    const p = product("cipp")!;
    const en = compareSlugMetadata("en", "cipp")!;
    expect(en.title).toBe(p.seoTitle);
    expect(en.description).toBe(p.seoDescription);
    expect(compareSlugMetadata("de", "cipp")!.title).toBe(
      "LicenseMeter vs. CIPP",
    );
  });

  it("falls back to the default English title without an override", () => {
    expect(compareSlugMetadata("en", "coreview")!.title).toBe(
      "LicenseMeter vs CoreView",
    );
  });
});
