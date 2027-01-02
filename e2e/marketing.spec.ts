import { expect, test } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await page.route(
    "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
    (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `window.turnstile = { render: function(element, options) { window.__verifySupport = function() { options.callback("test-token"); }; window.__verifySupport(); return "widget"; }, reset: function() { window.__verifySupport(); }, remove: function() {} };`,
      }),
  );
});

test("home shows the connector strip below the sample savings", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const savings = page.locator("#sample-tenant");
  const connector = page
    .locator("#get-started")
    .getByRole("link", { name: "Microsoft 365", exact: true });
  await expect(savings).toBeVisible();
  await expect(savings.getByText("€3,218.91")).toHaveCSS(
    "animation-name",
    "none",
  );
  await expect(connector).toBeVisible();
  const panel = await savings.boundingBox();
  const logo = await connector.boundingBox();
  expect(logo!.y).toBeGreaterThan(panel!.y + panel!.height);
});

test("home savings and plan periods work independently without JavaScript", async ({
  browser,
}) => {
  const page = await browser.newPage({
    javaScriptEnabled: false,
    reducedMotion: "reduce",
    viewport: { width: 320, height: 800 },
  });
  try {
    await page.goto("/");
    const sample = page.getByRole("region", { name: "Sample tenant" });
    const plans = page.locator("#plans");
    await expect(sample.getByText("€3,218.91")).toBeVisible();
    await sample.getByText("Yearly", { exact: true }).click();
    await expect(sample.getByText("€38,626.92")).toBeVisible();
    await expect(sample.getByText("€3,218.91")).toBeHidden();
    await sample.getByText("Other findings").click();
    await expect(sample.getByText("€4,720.80")).toBeVisible();
    await expect(plans.getByText("€99 / month", { exact: true })).toBeVisible();
    await plans.getByText("Yearly", { exact: true }).click();
    await expect(plans.getByText("€990 / year")).toBeVisible();
    await expect(plans.getByText("€2,990 / year")).toBeVisible();
    await expect(plans.getByText("€250 / year")).toBeVisible();
    await sample.getByText("Monthly", { exact: true }).click();
    await expect(sample.getByText("€393.40")).toBeVisible();
    await expect(plans.getByText("€990 / year")).toBeVisible();
    await expect(page.getByText("View the source on GitHub")).toBeHidden();
    await page.getByText("Can I host LicenseMeter myself?").click();
    await expect(page.getByText("View the source on GitHub")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
  } finally {
    await page.close();
  }
});

test("home respects reduced motion and marks selections in forced colors", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "active" });
  await page.goto("/");

  const connector = page.getByRole("link", {
    name: "Microsoft 365",
    exact: true,
  });
  await connector.hover();
  await expect(connector).toHaveCSS("transition-duration", "0s");
  await expect(connector).toHaveCSS("transform", "none");

  const questions = page.getByRole("region", { name: "Before you connect." });
  const question = questions.locator("summary").first();
  await question.hover();
  await expect(question).toHaveCSS("transition-duration", "0s");
  await expect(question).toHaveCSS("padding-inline-start", "0px");
  await expect(question.locator("svg")).toHaveCSS("transition-duration", "0s");
  await expect(
    page.getByRole("region", { name: "Compare tools." }),
  ).toBeVisible();

  const period = page.getByRole("group", { name: "Savings period" });
  const monthly = period.getByText("Monthly");
  const yearly = period.getByText("Yearly");
  await expect(monthly).toHaveCSS("text-decoration-line", "underline");
  await yearly.click();
  await expect(yearly).toHaveCSS("text-decoration-line", "underline");
  await expect(monthly).toHaveCSS("text-decoration-line", "none");

  const first = page.getByText("See the waste in euros");
  const second = page.getByText("Act on findings in bulk");
  await expect(first).toHaveCSS("text-decoration-line", "underline");
  await second.click();
  await expect(second).toHaveCSS("text-decoration-line", "underline");
  await expect(first).toHaveCSS("text-decoration-line", "none");
});

test("home page fits a mobile viewport and menu closes with Escape", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);

  const menuButton = page.getByRole("button", { name: "Menu", exact: true });
  await menuButton.click();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menuButton).toHaveAttribute("aria-expanded", "false");

  await page.setViewportSize({ width: 320, height: 568 });
  const narrowLayout = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    headerHeight: document.querySelector("header")?.getBoundingClientRect()
      .height,
  }));
  expect(narrowLayout.overflow).toBeLessThanOrEqual(1);
  expect(narrowLayout.headerHeight).toBeLessThanOrEqual(90);
});

test("hero booking loads the calendar on demand and restores focus", async ({
  page,
}) => {
  await page.route("https://cal.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>Calendar</p>" }),
  );
  await page.goto("/");

  const iframe = page.locator('iframe[src*="cal.com"]');
  await expect(iframe).toHaveCount(0);
  const trigger = page.locator("#get-started").getByRole("link", {
    name: "Book a demo",
    exact: true,
  });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Book a 30-minute demo" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  await expect(iframe).toHaveAttribute(
    "src",
    /cal\.com\/ugur-koc\/licensemeter-demo/,
  );
  await expect(
    iframe.contentFrame().getByText("Calendar", { exact: true }),
  ).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(iframe).toHaveCount(1);
});

test("mobile booking replaces the menu and restores focus to its trigger", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route("https://cal.com/**", (route) => route.abort());
  await page.goto("/");

  const menu = page.getByRole("button", { name: "Menu", exact: true });
  await menu.click();
  await page
    .getByRole("dialog", { name: "Menu" })
    .getByRole("link", {
      name: "Book a demo",
    })
    .click();
  const dialog = page.getByRole("dialog", { name: "Book a 30-minute demo" });
  await expect(dialog).toBeVisible();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(dialog).toHaveCSS("width", "320px");
  await expect(dialog).toHaveCSS("height", "568px");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  await expect(menu).toBeFocused();
});

for (const { path, placement, label, heading } of [
  {
    path: "/pricing",
    placement: "pricing",
    label: "Book a demo",
    heading: "Book a 30-minute demo",
  },
  {
    path: "/de/pricing",
    placement: "pricing",
    label: "Demo buchen",
    heading: "30-minütige Demo buchen",
  },
  {
    path: "/msp",
    placement: "msp",
    label: "Book a demo",
    heading: "Book a 30-minute demo",
  },
  {
    path: "/",
    placement: "landing",
    label: "Book a 30-minute demo",
    heading: "Book a 30-minute demo",
  },
]) {
  test(`demo link on ${path} opens the booking dialog`, async ({ page }) => {
    await page.route("https://cal.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<p>Calendar</p>" }),
    );
    await page.goto(path);

    const triggers = page
      .locator("main")
      .getByRole("link", { name: label, exact: true });
    await expect(triggers).toHaveCount(path === "/" ? 1 : 2);
    const dialog = page.getByRole("dialog", { name: heading });
    for (const trigger of await triggers.all()) {
      await expect(trigger).toHaveAttribute(
        "href",
        "https://cal.com/ugur-koc/licensemeter-demo",
      );
      await expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
      await expect(trigger).toHaveAttribute(
        "data-analytics-event",
        "Demo click",
      );
      await expect(trigger).toHaveAttribute(
        "data-analytics-placement",
        placement,
      );
      await trigger.click();
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    }
  });
}

test("home metadata and conversion labels describe the product consistently", async ({
  page,
}) => {
  await page.goto("/");

  await expect(page).toHaveTitle(
    "Microsoft 365 License Optimization Software | LicenseMeter",
  );
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "licenses nobody uses",
  );
  await expect(
    page.getByRole("link", { name: "Run my free scan" }),
  ).toHaveCount(2);

  const openGraphUrl = await page
    .locator('meta[property="og:url"]')
    .getAttribute("content");
  expect(openGraphUrl).toMatch(/^https?:\/\//);
  expect(openGraphUrl).not.toMatch(/\/$/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    openGraphUrl!,
  );
  expect(await (await page.request.get("/sitemap.xml")).text()).toContain(
    `<loc>${openGraphUrl}</loc>`,
  );
});

test("pricing page renders the three plans and is linked from the header", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main", exact: true })
    .getByRole("link", { name: "Pricing", exact: true })
    .click();
  await expect(page).toHaveURL(/\/pricing$/);
  await expect(page).toHaveTitle(/Pricing/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Finding the waste costs",
  );
  for (const plan of ["Free", "Pro", "MSP", "Enterprise"]) {
    await expect(
      page.getByRole("heading", { level: 2, name: plan, exact: true }),
    ).toBeVisible();
  }
  await expect(page.locator('[data-plan="pro"]')).toContainText("€99");
  await expect(page.locator('[data-plan="msp"]')).toContainText("€299");
  await expect(page.locator('[data-plan="free"]')).toContainText("No support");

  const portfolioAlerts = page
    .locator('[data-group="msp"]')
    .getByRole("row", { name: /Portfolio alerts/ });
  await expect(portfolioAlerts).toBeVisible();
  await expect(
    portfolioAlerts.getByText("Included", { exact: true }),
  ).toHaveCount(1);

  const team = page
    .locator('[data-group="msp"]')
    .getByRole("row", { name: /One team across all client tenants/ });
  await expect(team.getByText("Included", { exact: true })).toHaveCount(1);
  const enterprise = page.locator('[data-plan="enterprise"]');
  await expect(enterprise).toContainText("€1,990");
  await expect(
    enterprise.getByRole("link", { name: "Request a quote" }),
  ).toHaveAttribute("href", /^mailto:.*Enterprise%20quote/);
  await expect(page.getByText("Team roles and delegation")).toHaveCount(0);

  await expect(
    page.locator('link[rel="alternate"][hreflang="de"]'),
  ).toHaveAttribute("href", /\/de\/pricing$/);
  // In <head>, where crawlers read it: the dev server can stream the layout's
  // own metadata into the body on a page's first compile.
  await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
    "href",
    /\/pricing$/,
  );
  // The self-probing status page is not a measure of availability, so the
  // pricing page does not link it.
  await expect(page.locator('main a[href="/status"]')).toHaveCount(0);
  await expect(
    page
      .locator("main")
      .getByRole("link", { name: "data processing agreement" }),
  ).toHaveAttribute("href", "/dpa");

  for (const path of ["/sitemap.xml", "/llms.txt"]) {
    const response = await page.request.get(path);
    expect(response.ok()).toBe(true);
    expect(await response.text()).toContain("/pricing");
  }
});

test("the MSP page carries no pricing", async ({ page }) => {
  await page.goto("/msp");
  const main = page.locator("main");
  await expect(main.locator('a[href*="pricing"]')).toHaveCount(0);
  await expect(main).not.toContainText("€99");
  await expect(main).not.toContainText("€299");
});

test("German pricing page is localized", async ({ page }) => {
  await page.goto("/de/pricing");
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page).toHaveTitle(/Preise/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Verschwendung zu finden kostet",
  );
  await expect(
    page
      .getByRole("navigation", { name: "Hauptnavigation" })
      .getByRole("link", { name: "Preise", exact: true }),
  ).toBeVisible();
  await expect(page.locator('[data-plan="pro"]')).toContainText("99\u00a0€");
  await expect(page.locator('[data-plan="pro"]')).toContainText(
    "Auftragsverarbeitungsvertrag",
  );
  await expect(page.locator('[data-plan="msp"]')).toContainText(
    "AVV, der Ihre Kunden-Tenants abdeckt",
  );
  await expect(page.locator('[data-plan="enterprise"]')).toContainText(
    "1.990\u00a0€",
  );
  await expect(
    page.locator("main").getByRole("link", { name: "English", exact: true }),
  ).toHaveAttribute("href", "/pricing");
});

test("yearly billing toggle switches the price without JavaScript", async ({
  browser,
}) => {
  // Reduced motion switches the entrance animation off, so the toggle does not
  // move while it is being clicked. Any other layout movement still fails here.
  const context = await browser.newContext({
    javaScriptEnabled: false,
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  await page.goto("/pricing");
  const pro = page.locator('[data-plan="pro"]');
  await expect(pro.locator('[data-price="month"]')).toBeVisible();
  await expect(pro.locator('[data-price="year"]')).toBeHidden();
  /* The label also holds the saving badge, so address it by its input. */
  await page.locator('label[for="bill-y"]').click();
  await expect(pro.locator('[data-price="year"]')).toBeVisible();
  await expect(pro.locator('[data-price="year"]')).toContainText("€990");
  await expect(pro.locator('[data-price="month"]')).toBeHidden();
  await expect(
    page.locator('[data-plan="msp"] [data-price="year"]'),
  ).toContainText("€2,990");
  await page.locator('label[for="bill-m"]').click();
  await expect(pro.locator('[data-price="month"]')).toBeVisible();
  await context.close();
});

test("pricing pages fit a 320px viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  for (const path of ["/pricing", "/de/pricing"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  }
});

test("feature tabs support arrow keys and the modal restores focus", async ({
  page,
}) => {
  const initialMediaRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/videos/")) {
      initialMediaRequests.push(request.url());
    }
  });
  await page.goto("/");
  await page.waitForTimeout(500);
  expect(initialMediaRequests).toEqual([]);

  const tabs = page.getByRole("tab");
  await tabs.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");

  const activeVideo = page.locator("#feature-panel video");
  await expect(activeVideo).toHaveCount(1);
  await expect(activeVideo).toHaveAttribute(
    "poster",
    "/videos/feature-findings.webp",
  );
  await expect(activeVideo).not.toHaveAttribute("autoplay", "");

  const trigger = page.getByRole("button", {
    name: /Product demo: Act on findings in bulk, enlarge/,
  });
  await trigger.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("button", { name: "Close video" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("product tour honors reduced motion before media playback", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.locator("#product-tour").scrollIntoViewIfNeeded();

  const video = page.locator("#feature-panel video");
  await expect(video).toHaveCount(1);
  await expect(video).toHaveAttribute("controls", "");
  await expect(
    page.getByRole("button", { name: "Pause rotation" }),
  ).toHaveCount(0);
  const paused = await video.evaluate(
    (element) => (element as HTMLVideoElement).paused,
  );
  expect(paused).toBe(true);
});

test("ROI calculator responds to user assumptions", async ({ page }) => {
  await page.goto("/roi");

  const output = page.getByText(/estimated monthly waste/);
  const before = await output.textContent();
  await page.getByLabel("Paid seats").fill("500");
  await expect(output).not.toHaveText(before ?? "");
  await expect(
    page.getByText(/LicenseMeter is free at every seat count/),
  ).toBeVisible();
});

test("German trust pages localize the shell and document language", async ({
  page,
}) => {
  await page.goto("/de/security");
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(
    page.getByRole("navigation", { name: "Hauptnavigation" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Kostenlos starten" }),
  ).toBeVisible();
  await expect(
    page.getByText("In der EU gehostet", { exact: true }),
  ).toBeVisible();
});

test("connector index ends with a clear next step", async ({ page }) => {
  await page.goto("/connectors");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Connect what",
  );
  await expect(
    page.locator("main").getByRole("link", { name: "Start Free", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Review Security" }),
  ).toBeVisible();
});

test("light mode persists under a dark system preference across public and dashboard pages", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  for (const path of ["/", "/support", "/privacy"]) {
    await page.goto(path);
    await expect(page.locator("html")).toHaveCSS("color-scheme", "light only");
    await expect(page.locator(".marketing-frame")).toHaveCSS(
      "background-color",
      "rgb(255, 255, 255)",
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
  }
  await page.goto("/");
  await expect(page.locator("header.marketing-header")).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );
  await expect(page.locator("#sample-tenant")).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );
  await page
    .getByRole("button", { name: "Open the sample tenant" })
    .first()
    .click();
  await expect(page).toHaveURL(/\/app$/);
  // The sidebar is a floating white card inside the transparent aside rail.
  await expect(page.locator("aside").first().locator("> div")).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );
  await expect(page.locator("html")).toHaveCSS("color-scheme", "light only");
  await expect(
    page
      .getByRole("navigation", { name: "Workspace navigation", exact: true })
      .getByRole("link", { name: "Support", exact: true }),
  ).toBeVisible();
});

test("support runs through the form and no third-party chat widget loads", async ({
  page,
  baseURL,
}) => {
  // Only the site itself and the services named in the CSP may be contacted.
  const allowedHosts = new Set([
    "challenges.cloudflare.com",
    "changelog.ugurlabs.com",
    "va.vercel-scripts.com",
  ]);
  const siteHost = new URL(baseURL ?? "http://localhost").host;
  const foreign: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!["http:", "https:", "ws:", "wss:"].includes(url.protocol)) return;
    if (url.host !== siteHost && !allowedHosts.has(url.hostname)) {
      foreign.push(url.origin);
    }
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Resources" }).click();
  await page
    .getByRole("navigation", { name: "Main", exact: true })
    .getByRole("link", { name: /^Support/ })
    .click();
  await expect(
    page.getByRole("heading", { name: "Contact support", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open support chat", exact: true }),
  ).toHaveCount(0);
  expect(foreign).toEqual([]);
  await page.setViewportSize({ width: 320, height: 568 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
});

test("support form handles delivery failure and successful retry", async ({
  page,
}) => {
  await page.goto("/support");
  await page.getByLabel("Name", { exact: true }).fill("Test Visitor");
  await page
    .getByLabel("Email address", { exact: true })
    .fill("visitor@example.com");
  await page
    .getByLabel("Subject", { exact: true })
    .fill("Connector setup question");
  await page
    .getByLabel("Message", { exact: true })
    .fill("How do I connect the sample workspace?");
  let submissions = 0;
  await page.route("**/api/support", async (route) => {
    submissions++;
    expect(route.request().postDataJSON()).toMatchObject({
      name: "Test Visitor",
      email: "visitor@example.com",
      token: "",
      website: "",
    });
    await route.fulfill({
      status: submissions === 1 ? 502 : 200,
      json:
        submissions === 1 ? { error: "Please try again." } : { success: true },
    });
  });
  await page
    .getByRole("button", { name: "Send support request", exact: true })
    .click();
  await expect(page.locator("form").getByRole("alert")).toContainText(
    "Please try again.",
  );
  await page
    .getByRole("button", { name: "Send support request", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Support request sent");
  expect(submissions).toBe(2);
});

test("sign-in page explains the steps and starts the Microsoft flow", async ({
  page,
}) => {
  await page.goto("/sign-in?returnTo=%2Fapp%2Fconnect%2Fcsv");

  await expect(page).toHaveTitle("Sign in | LicenseMeter");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    /noindex/,
  );
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Sign in to LicenseMeter",
  );

  const card = page.locator("#sign-in");
  const button = card.getByRole("link", {
    name: "Sign in with Microsoft",
    exact: true,
  });
  await expect(button).toHaveAttribute(
    "href",
    "/api/auth/signin?returnTo=%2Fapp%2Fconnect%2Fcsv",
  );
  const box = await button.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);

  await expect(card.getByRole("link", { name: "Terms" })).toHaveAttribute(
    "href",
    "/terms",
  );
  await expect(
    card.getByRole("link", { name: "data processing agreement" }),
  ).toHaveAttribute("href", "/dpa");
  await expect(
    card.getByRole("link", { name: "privacy policy" }),
  ).toHaveAttribute("href", "/privacy");
  await expect(
    card.getByRole("link", { name: "Read the docs" }),
  ).toHaveAttribute("href", "https://docs.licensemeter.com/");

  await expect(page.getByRole("heading", { level: 3 })).toHaveText([
    "Step 1: Sign in with Microsoft",
    "Step 2: Your workspace is ready",
    "Step 3: Connect Microsoft 365",
    "Step 4: See what the unused licenses cost",
  ]);
  await expect(page.getByText("User.Read.All", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "security overview" }),
  ).toHaveAttribute("href", "/security");
});

test("sign-in page drops a foreign returnTo and never echoes an error code", async ({
  page,
}) => {
  await page.goto(
    "/sign-in?returnTo=https%3A%2F%2Fevil.example%2Fapp&error=%3Cb%3Ex%3C%2Fb%3E",
  );
  await expect(
    page
      .locator("#sign-in")
      .getByRole("link", { name: "Sign in with Microsoft", exact: true }),
  ).toHaveAttribute("href", "/api/auth/signin");
  await expect(page.locator("#sign-in").getByRole("alert")).toContainText(
    "Microsoft could not complete the sign-in",
  );
  await expect(page.locator("body")).not.toContainText("<b>x</b>");
});

test("sign-in page leads with the button and fits a 320px viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/sign-in");

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);

  const button = await page
    .getByRole("link", { name: "Sign in with Microsoft", exact: true })
    .boundingBox();
  const steps = await page
    .getByRole("heading", { level: 2, name: /Four steps/ })
    .boundingBox();
  expect(button).not.toBeNull();
  expect(steps).not.toBeNull();
  expect(button!.y).toBeLessThan(steps!.y);
});
