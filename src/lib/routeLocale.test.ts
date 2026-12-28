import { ESLint } from "eslint";
import { expect, it } from "vitest";

import { isGermanPath } from "./routeLocale";

it("matches only the German path segment", () => {
  expect(isGermanPath("/de")).toBe(true);
  expect(isGermanPath("/de/pricing")).toBe(true);
  expect(isGermanPath("/demo")).toBe(false);
  expect(isGermanPath("/")).toBe(false);
  expect(isGermanPath("/pricing")).toBe(false);
});

it("keeps marketing route detection in the shared helpers", async () => {
  const eslint = new ESLint({
    ruleFilter: ({ ruleId }) => ruleId === "no-restricted-syntax",
    overrideConfig: {
      languageOptions: { parserOptions: { projectService: false } },
    },
  });
  const [result] = await eslint.lintText(
    [
      'import { useSelectedLayoutSegment } from "next/navigation";',
      'import { useSelectedLayoutSegments as segments } from "next/navigation";',
      "const segment = useSelectedLayoutSegment();",
      'const german = segment === "de";',
      'function before() { const german = usePathname().startsWith("/de/"); }',
      'pathname === "/de" || pathname.startsWith("/de/");',
      'pathname.indexOf("/de/") === 0;',
      'pathname.includes("/de");',
      '"/de" !== pathname;',
      'const label = (lang: "en" | "de") => lang === "de";',
      'const link = { href: "/de/pricing" };',
      "isGermanPath(pathname);",
      "useMarketingRoute();",
    ].join("\n"),
    { filePath: "src/components/MarketingNav.tsx" },
  );
  expect(result?.messages.map(({ line }) => line)).toEqual([
    1, 2, 5, 6, 6, 7, 8, 9,
  ]);
}, 60000);
