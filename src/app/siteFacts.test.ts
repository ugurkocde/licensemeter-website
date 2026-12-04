import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", { spy: true });
vi.mock("geist/font/sans", () => ({ GeistSans: {} }));
vi.mock("geist/font/mono", () => ({ GeistMono: {} }));

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("APP_BASE_URL", "https://licensemeter.com");
  vi.stubEnv("SELF_HOSTED", undefined);
  vi.stubEnv("PUBLIC_SITE_URL", undefined);
});

afterEach(() => vi.unstubAllEnvs());

describe("product facts at the source", () => {
  it("defines LicenseMeter as a hosted product with an official website", async () => {
    const { SITE_DEFINITION } = await import("~/lib/site");
    expect(SITE_DEFINITION).toContain("hosted SaaS product");
    expect(SITE_DEFINITION).toContain("licensemeter.com");
    expect(SITE_DEFINITION.match(/\. /g) ?? []).toHaveLength(0);
  });

  it("states reclaim behaviour and the SLA uptime in llms.txt", async () => {
    const { GET } = await import("./llms.txt/route");
    const { SLA_TERMS } = await import("~/lib/sla");
    const text = await GET().text();
    expect(text).toContain("Official website: https://www.licensemeter.com/");
    expect(text).toContain("LicenseAssignment.ReadWrite.All");
    expect(text).toContain("only after an approved request");
    expect(text).toContain("undone for 14 days");
    expect(text).toContain(`${SLA_TERMS.availabilityTargetPct}%`);
    expect(text).not.toMatch(/99\.9/);
    expect(text).not.toMatch(/never removes? (a )?licen/i);
  });

  it("answers the reclaim and what-is-it questions in the FAQ", async () => {
    const { default: FaqPage } = await import("./(marketing)/faq/page");
    const html = renderToStaticMarkup(FaqPage());
    expect(html).toContain("Does LicenseMeter automatically remove licenses?");
    expect(html).toContain("What is LicenseMeter, and where is the official");
    expect(html).toContain("LicenseAssignment.ReadWrite.All");
  });

  it("declares the hosted application in the home page JSON-LD", async () => {
    const { default: LandingPage } = await import("./(marketing)/page");
    const { PLAN_PRICES } = await import("~/lib/pricing");
    const html = renderToStaticMarkup(LandingPage());
    const script =
      /<script type="application\/ld\+json">([^<]+)<\/script>/.exec(html);
    const { "@graph": graph } = JSON.parse(script![1]!) as {
      "@graph": Record<string, unknown>[];
    };
    const app = graph.find((n) => n["@type"] === "SoftwareApplication");
    expect(app).toMatchObject({
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      url: "https://www.licensemeter.com",
    });
    const offers = (app as { offers: { name: string; price: string }[] })
      .offers;
    expect(offers.map((o) => [o.name, o.price])).toEqual([
      ["Free", "0"],
      ["Pro", String(PLAN_PRICES.pro.month)],
      ["MSP", String(PLAN_PRICES.msp.month)],
    ]);
    expect(app).not.toHaveProperty("aggregateRating");
  });
});
