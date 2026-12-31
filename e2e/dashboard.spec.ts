import { type Page } from "@playwright/test";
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

const openDemo = async (page: Page) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Open the sample tenant" })
    .first()
    .click();
  await expect(page).toHaveURL(/\/app$/);
};

test("two full-size CSV exports reach the import action", async ({ page }) => {
  await openDemo(page);
  await page.goto("/app/connect/csv");
  // The demo refusal happens inside the action, after Next parses the body.
  // This exercises multipart framing without importing any workspace data.
  const buffer = Buffer.alloc(5 * 1024 * 1024, " ");
  for (const field of ["directory", "usage"]) {
    await page.locator(`input[name="${field}"]`).setInputFiles({
      name: `${field}.csv`,
      mimeType: "text/csv",
      buffer,
    });
  }
  await page.getByRole("button", { name: "Analyze my exports" }).click();
  await expect(
    page.getByText("The CSV import is not available for the demo workspace."),
  ).toBeVisible();
});

test("AI demo pages show current sample costs and members without API keys", async ({
  page,
}) => {
  await openDemo(page);
  const content = page.locator("#content");
  await page.goto("/app/ai-costs");
  await expect(
    content.getByRole("complementary", { name: "Sample data notice" }),
  ).toBeVisible();
  await expect(
    content.getByText("Total AI spend this month", { exact: true }),
  ).toBeVisible();
  await expect(
    content.getByRole("img", { name: /Daily API spend over 60 days/ }),
  ).toBeVisible();
  await expect(
    content.locator('a[download="licensemeter-ai-spend-sample.csv"]'),
  ).toBeVisible();
  await expect(
    content.getByRole("button", { name: "Sync now", exact: true }),
  ).toHaveCount(0);
  for (const provider of ["openai", "anthropic"]) {
    await page.goto(`/app/connectors/${provider}`);
    await expect(
      content.getByRole("complementary", { name: "Sample data notice" }),
    ).toBeVisible();
    await expect(content.getByText(/No live connection/)).toBeVisible();
    await expect(
      content.getByRole("heading", {
        name: "Sample console members",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      content.getByRole("img", { name: /Daily API spend over 60 days/ }),
    ).toBeVisible();
    await expect(content.getByRole("textbox")).toHaveCount(0);
    await page.setViewportSize({ width: 375, height: 812 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
  }
});

test("connectors are discoverable from the sidebar with branded cards and mobile search", async ({
  page,
}) => {
  await openDemo(page);
  const nav = page.getByRole("navigation", {
    name: "Workspace navigation",
    exact: true,
  });
  await nav.getByRole("link", { name: "Connectors", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/connectors$/);
  await expect(
    nav.getByRole("link", { name: "Connectors", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".connector-tile")).toHaveCount(11);
  await expect(
    page.locator(".connector-tile-logo > :is(img, svg)"),
  ).toHaveCount(11);
  await expect(page.getByText("Sample data", { exact: true })).toHaveCount(11);
  await expect(
    page.getByRole("link", { name: "Explore connector: Slack", exact: true }),
  ).toHaveAttribute("href", "/app/connectors/slack");
  await page.getByRole("button", { name: "AI & usage", exact: true }).click();
  await expect(page.locator(".connector-tile")).toHaveCount(5);
  await expect(
    page.getByRole("link", {
      name: "Explore connector: GitHub Copilot",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("searchbox", { name: "Search connectors" })
    .fill("Claude");
  await expect(
    page.getByRole("link", { name: "Explore connector: Claude", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("searchbox", { name: "Search connectors" })
    .fill("does not exist");
  await expect(
    page.getByRole("heading", { name: "No connectors found" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Show all connectors" }).click();
  await expect(page.locator(".connector-tile")).toHaveCount(11);
  await page
    .getByRole("link", { name: "Explore connector: Adobe", exact: true })
    .click();
  await expect(page).toHaveURL(/\/app\/connectors\/adobe$/);
  await expect(
    nav.getByRole("link", { name: "Connectors", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    nav.getByRole("link", { name: "Settings", exact: true }),
  ).not.toHaveAttribute("aria-current", "page");
  await page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("link", { name: "Connectors", exact: true })
    .click();
  await page.setViewportSize({ width: 320, height: 700 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: "Open menu", exact: true }).click();
  await page
    .getByRole("navigation", { name: "Mobile workspace navigation" })
    .getByRole("link", { name: "Connectors", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Open menu", exact: true }),
  ).toHaveAttribute("aria-expanded", "false");
});

test("support stays inside the workspace and docs open in a new tab", async ({
  page,
}) => {
  await openDemo(page);
  const skipTour = page.getByRole("button", { name: "Skip tour" });
  await skipTour
    .waitFor({ state: "visible", timeout: 3_000 })
    .then(() => skipTour.click())
    .catch(() => undefined);

  const nav = page.getByRole("navigation", {
    name: "Workspace navigation",
    exact: true,
  });
  const docs = nav.getByRole("link", { name: /Docs/ });
  await expect(docs).toHaveAttribute("href", "https://docs.licensemeter.com/");
  await expect(docs).toHaveAttribute("target", "_blank");
  await expect(docs).toHaveAttribute("rel", "noreferrer");
  await page.context().route("https://docs.licensemeter.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>LicenseMeter docs test page</title>",
    }),
  );
  const popupPromise = page.waitForEvent("popup");
  await docs.click();
  const docsPage = await popupPromise;
  expect(docsPage.url()).toBe("https://docs.licensemeter.com/");
  await expect(docsPage).toHaveTitle("LicenseMeter docs test page");
  await docsPage.close();

  await nav.getByRole("link", { name: "Support", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/support$/);
  await expect(
    nav.getByRole("link", { name: "Support", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    page.getByRole("heading", { name: "Support", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Your workspace" }),
  ).toBeVisible();

  await expect(page.getByLabel("Name", { exact: true })).toHaveValue(
    "Demo Admin",
  );
  await expect(page.getByLabel("Email address", { exact: true })).toHaveValue(
    "demo.admin@meridian.example",
  );
  await page.getByLabel("Name", { exact: true }).fill("Test Admin");
  await page
    .getByLabel("Email address", { exact: true })
    .fill("admin@example.com");
  await page
    .getByLabel("Subject", { exact: true })
    .fill("Question from the workspace");
  await page
    .getByLabel("Message", { exact: true })
    .fill("I need help with a connector.");
  await page.route("**/api/support", async (route) => {
    expect(route.request().postDataJSON()).toMatchObject({
      name: "Test Admin",
      email: "admin@example.com",
      subject: "Question from the workspace",
    });
    await route.fulfill({ json: { success: true } });
  });
  await page
    .getByRole("button", { name: "Send support request", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Support request sent");
  await expect(
    page.getByRole("link", { name: "Back to Overview" }),
  ).toHaveAttribute("href", "/app");

  await page.setViewportSize({ width: 375, height: 812 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
});

test("old connector bookmarks retain query parameters and settings no longer contains the directory", async ({
  page,
}) => {
  await openDemo(page);
  for (const provider of [
    "microsoft",
    "adobe",
    "zoom",
    "atlassian",
    "salesforce",
    "openai",
    "anthropic",
    "chatgpt",
    "claude",
  ]) {
    const response = await page.request.get(
      `/app/settings/${provider}?source=bookmark`,
    );
    expect(response.status()).toBe(200);
    expect(new URL(response.url()).pathname).toBe(
      `/app/connectors/${provider}`,
    );
    expect(new URL(response.url()).searchParams.get("source")).toBe("bookmark");
  }
  await page.goto("/app/settings");
  await expect(
    page.getByRole("heading", { name: "Settings", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Connectors", exact: true }),
  ).toHaveCount(0);
});

test("sample dashboard exposes the action-first overview and renewal calendar", async ({
  page,
}) => {
  // Next's dev server canonicalizes form redirects to localhost. Starting on
  // that host keeps the demo session cookie on the same origin.
  await openDemo(page);
  await expect(
    page.getByRole("heading", { level: 1, name: "Overview" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("button", {
        name: "Realized savings (30d): what this means",
      })
      .first(),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 2, name: "Next best actions" }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Renewals" }).first().click();
  await expect(page).toHaveURL(/\/app\/renewals$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Renewals" }),
  ).toBeVisible();
  await expect(page.getByText("Microsoft Customer Agreement")).toBeVisible();
  await expect(
    page.getByText(/Decision due in|Notice deadline/).first(),
  ).toBeVisible();

  await page.setViewportSize({ width: 375, height: 812 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

test("portfolio and malformed finding routes recover inside the app shell", async ({
  page,
}) => {
  await openDemo(page);
  await page.goto("/app/portfolio");
  await expect(
    page.getByRole("heading", { level: 1, name: "Portfolio" }),
  ).toBeVisible();
  await expect(page.getByText("One workspace connected")).toBeVisible();

  await page.goto("/app/findings/not-a-real-id");
  await expect(
    page.getByRole("heading", { level: 1, name: "Not found" }),
  ).toBeVisible();
  await expect(page.getByText(/failed to load/i)).toHaveCount(0);
});

test("dense dashboard pages do not overflow a 320px viewport", async ({
  page,
}) => {
  await openDemo(page);
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of [
    "/app",
    "/app/licenses",
    "/app/ai-costs",
    "/app/findings",
  ]) {
    await page.goto(`${path}`);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, `${path} has horizontal overflow`).toBeLessThanOrEqual(1);
  }
});

test("finding details expose friendly data and link to the affected user", async ({
  page,
}) => {
  await openDemo(page);
  await page.goto("/app/findings");
  await page
    .getByRole("link", { name: /user profile/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/app\/users\//);
  await expect(
    page.getByRole("heading", { level: 2, name: "Findings for this user" }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: /Disabled|activity|licensed|Copilot/i })
    .first()
    .click();
  await expect(page).toHaveURL(/\/app\/findings\/[0-9a-f-]+$/);
  await expect(
    page.getByRole("heading", { name: "Finding details" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Workflow preview" }),
  ).toBeVisible();
});

test("an install without billing exposes exports and has nothing to buy", async ({
  page,
}) => {
  await openDemo(page);
  await expect(
    page.getByRole("link", { name: "Billing", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Upgrade/ })).toHaveCount(0);
  for (const path of [
    "findings",
    "licenses",
    "pricebook",
    "report",
    "remediation",
    "audit",
  ]) {
    const response = await page.request.get(`/api/export/${path}`);
    expect(response.status(), path).toBe(200);
  }
  // BILLING_ENABLED is unset here, which is the self-hosted case: every
  // feature is included, so the billing page offers no plan and no checkout.
  await page.goto("/app/billing");
  await expect(page.locator("main")).toContainText("nothing to buy");
  await expect(page.getByRole("button", { name: /Upgrade|Start/ })).toHaveCount(
    0,
  );
  await page.goto("/app/msp");
  await expect(page).toHaveURL(/\/app\/portfolio$/);
  // Checkout and portal exist for hosted plans but refuse without billing.
  for (const path of ["checkout", "portal"]) {
    const response = await page.request.post(`/api/billing/${path}`, {
      data: {},
      headers: { origin: new URL(page.url()).origin },
    });
    expect(response.status(), path).toBe(503);
  }
  for (const path of ["msp/checkout", "msp/portal", "webhook"]) {
    const response = await page.request.post(`/api/billing/${path}`, {
      data: {},
    });
    expect(response.status(), path).toBe(404);
  }
  const reminders = await page.request.get("/api/cron/trial-reminders");
  expect(reminders.status()).toBe(404);
});
