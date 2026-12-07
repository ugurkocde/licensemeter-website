import { readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";

import { describe, expect, it } from "vitest";

import { TRUST_CONTENT } from "~/app/(marketing)/trust-center/content";
import { PRICING_CONTENT } from "~/lib/pricingContent";
import { RETENTION_DAYS } from "~/lib/retention";
import { SLA_CONTENT, SLA_TERMS, formatPct, slaDescription } from "~/lib/sla";

/** Every string reachable inside a value, for copy-wide checks. */
const strings = (value: unknown): string[] => {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object")
    return Object.values(value).flatMap(strings);
  return [];
};

const text = (value: unknown) => strings(value).join("\n");

describe("SLA content", () => {
  it("formats the target per language", () => {
    expect(formatPct(99.5, "en")).toBe("99.5%");
    expect(formatPct(99.5, "de")).toBe("99,5 %");
    expect(formatPct(95, "de")).toBe("95,0 %");
  });

  it("builds the search descriptions from the shared terms", () => {
    expect(slaDescription("en")).toContain(
      formatPct(SLA_TERMS.availabilityTargetPct, "en"),
    );
    expect(slaDescription("de")).toContain(
      formatPct(SLA_TERMS.availabilityTargetPct, "de"),
    );
    for (const lang of ["en", "de"] as const) {
      expect(slaDescription(lang)).not.toMatch(/[\u2013\u2014]| - /);
    }
  });

  it("has the same sections in English and German", () => {
    const ids = (lang: "en" | "de") =>
      SLA_CONTENT[lang].sections.map((s) => s.id);
    expect(ids("de")).toEqual(ids("en"));
  });

  it("quotes every number in both languages", () => {
    const en = text(SLA_CONTENT.en);
    const de = text(SLA_CONTENT.de);
    for (const { belowPct, creditPct } of SLA_TERMS.credits) {
      expect(en).toContain(`below ${formatPct(belowPct, "en")}: ${creditPct}%`);
      expect(de).toContain(
        `unter ${formatPct(belowPct, "de")}: ${creditPct} %`,
      );
    }
    for (const n of [
      SLA_TERMS.creditClaimDays,
      SLA_TERMS.maintenanceNoticeHours,
      SLA_TERMS.incidentNoticeHours,
      SLA_TERMS.rtoHours,
      SLA_TERMS.response.criticalBusinessHours,
      SLA_TERMS.response.normalBusinessDays,
    ]) {
      expect(en).toContain(String(n));
      expect(de).toContain(String(n));
    }
    expect(en).toContain("Effective 13 November 2026");
    expect(de).toContain("Gültig ab 13. November 2026");
  });

  it("quotes the SLA uptime target wherever the repo states one", () => {
    const root = process.cwd();
    const skippedDirectories = new Set([
      "node_modules",
      ".git",
      ".next",
      "dist",
      "output",
      "test-results",
      "playwright-report",
    ]);
    const textExtensions = new Set([
      ".ts",
      ".tsx",
      ".js",
      ".mjs",
      ".md",
      ".mdx",
      ".html",
      ".json",
      ".txt",
      ".astro",
      ".yml",
      ".yaml",
    ]);
    const target = SLA_TERMS.availabilityTargetPct;
    const allowedFigures = [formatPct(target, "en"), formatPct(target, "de")];

    function checkDirectory(directory: string) {
      for (const entry of readdirSync(join(root, directory), {
        withFileTypes: true,
      })) {
        const file = join(directory, entry.name);
        if (entry.isDirectory()) {
          if (
            !skippedDirectories.has(entry.name) &&
            file !== join("changelog", "entries")
          ) {
            checkDirectory(file);
          }
          continue;
        }
        if (
          !entry.isFile() ||
          !textExtensions.has(extname(entry.name)) ||
          entry.name === "package-lock.json" ||
          file === join("src", "lib", "sla.ts") ||
          /\.test\.tsx?$/.test(entry.name)
        ) {
          continue;
        }
        const source = readFileSync(join(root, file), "utf8");
        for (const [figure] of source.matchAll(/\b99[.,]\d{1,2} ?%/g)) {
          expect(allowedFigures, file).toContain(figure);
        }
      }
    }

    checkDirectory("");
  });

  it("is the only uptime figure on the pricing page", () => {
    const pricing = text(PRICING_CONTENT);
    expect(pricing).not.toMatch(/99[.,]9/);
    expect(pricing).toContain(formatPct(SLA_TERMS.availabilityTargetPct, "en"));
    expect(pricing).toContain(formatPct(SLA_TERMS.availabilityTargetPct, "de"));
  });
});

describe("Trust Center content", () => {
  it("states the retention periods from the constants", () => {
    for (const lang of ["en", "de"] as const) {
      const retention = text(TRUST_CONTENT[lang].retention);
      for (const days of Object.values(RETENTION_DAYS)) {
        expect(retention).toContain(`${days} `);
      }
    }
  });

  it("keeps the same, unique section anchors in both languages", () => {
    const anchors = (lang: "en" | "de") => {
      const c = TRUST_CONTENT[lang];
      return [
        c.retention,
        c.program,
        c.vulnerability,
        c.incident,
        c.continuity,
        c.sla,
        c.compliance,
        c.contact,
      ].map((s) => s.id);
    };
    expect(anchors("de")).toEqual(anchors("en"));
    expect(new Set(anchors("en")).size).toBe(anchors("en").length);
  });

  it("says plainly that no external penetration test has been done", () => {
    expect(text(TRUST_CONTENT.en.vulnerability)).toContain(
      "No external penetration test has been performed yet.",
    );
  });
});

describe("public copy punctuation", () => {
  it("uses no em dashes, en dashes or spaced hyphens", () => {
    for (const copy of [SLA_CONTENT, TRUST_CONTENT]) {
      for (const s of strings(copy)) {
        expect(s).not.toMatch(/[–—]| - /);
      }
    }
  });
});
