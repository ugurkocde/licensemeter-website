import { readFile } from "node:fs/promises";
import { parseCsv } from "../src/server/graph/reportCsv";
import { expect, test } from "./fixtures";

/**
 * Export downloads render real files. The PDF routes were once broken in the
 * built deployment (pdfkit assets missing from the serverless bundle) while
 * the unit suite passed, so this asserts the content type and file signature.
 * The authenticated export checks live in docker.spec.ts, which runs against
 * the built production image and is where the bundling regression appeared.
 */

test("the public DPA download is a PDF", async ({ request }) => {
  const res = await request.get("/api/export/dpa");
  expect(res.ok()).toBe(true);
  expect(res.headers()["content-type"]).toContain("application/pdf");
  expect((await res.body()).subarray(0, 4).toString()).toBe("%PDF");
});

test("Findings downloads follow the visible filters across pages", async ({
  page,
}) => {
  test.slow(); // Loads multiple views and downloads four CSV files and a script.
  await page.goto("/");
  await page
    .getByRole("button", { name: "Open the sample tenant" })
    .first()
    .click();
  await expect(page).toHaveURL(/\/app$/);

  const download = async (name: string) => {
    const file = page.waitForEvent("download");
    await page.getByRole("link", { name, exact: true }).click();
    return readFile(await (await file).path(), "utf8");
  };
  const csv = async () => parseCsv(await download("Export CSV")).slice(1);
  await page.goto("/app/findings?page=2&sort=oldest");
  const active = await csv();
  expect(active.length).toBeGreaterThan(25);
  expect(
    active.every((row) => ["open", "acknowledged"].includes(row[5]!)),
  ).toBe(true);
  await expect(
    page.locator("tbody tr").first().getByRole("link").first(),
  ).toHaveText(active[25]![1]!);

  await page.goto("/app/findings?rule=disabled_account_with_license");
  const person = (
    await page
      .locator("tbody")
      .getByRole("link", { name: /user profile/ })
      .first()
      .innerText()
  ).split(" · ")[0]!;
  await page.getByRole("searchbox", { name: /Search findings/ }).fill(person);
  await page.getByRole("button", { name: "Search findings" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  const selected = await csv();
  expect(selected).toHaveLength(1);
  expect(selected[0]![0]).toBe("disabled_account_with_license");
  expect(selected[0]![2]).toBe(person);
  const script = await download("Download .ps1");
  expect(script).toContain(person);
  const other = active.find(
    (row) => row[0] === "disabled_account_with_license" && row[2] !== person,
  )!;
  expect(script).not.toContain(other[2]!);

  await page.goto("/app/findings?source=adobe");
  const adobe = await csv();
  expect(adobe.length).toBeGreaterThan(0);
  expect(adobe.every((row) => row[0]?.startsWith("adobe_"))).toBe(true);
  await expect(page.getByRole("link", { name: "Download .ps1" })).toHaveCount(
    0,
  );

  await page.goto("/app/findings?show=resolved&q=reviewed");
  await expect(page.getByRole("link", { name: "Download .ps1" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: "Copy PowerShell" }),
  ).toHaveCount(0);
  const resolved = await csv();
  expect(resolved.length).toBeGreaterThan(0);
  expect(
    resolved.every(
      (row) => row[5] === "resolved" && row[1]!.includes("reviewed"),
    ),
  ).toBe(true);
  expect(
    (await page.request.get("/api/export/remediation?show=resolved")).status(),
  ).toBe(400);
  const all = await page.request.get("/api/export/findings");
  expect(parseCsv(await all.text()).some((row) => row[5] === "resolved")).toBe(
    true,
  );
});

test("Findings for AD-synced accounts are marked in the list, detail and exports", async ({
  page,
}) => {
  test.slow();
  await page.goto("/");
  await page
    .getByRole("button", { name: "Open the sample tenant" })
    .first()
    .click();
  await expect(page).toHaveURL(/\/app$/);
  await page.goto("/app/findings?rule=never_active");
  const marked = page.locator("tbody tr").filter({ hasText: "AD-synced" });
  await expect(marked).toHaveCount(2);

  const params = "rule=never_active";
  const rows = parseCsv(
    await (await page.request.get(`/api/export/findings?${params}`)).text(),
  );
  const column = rows[0]!.indexOf("Synced from on-premises AD");
  expect(rows.slice(1).filter((row) => row[column] === "Yes")).toHaveLength(2);
  const script = await (
    await page.request.get(`/api/export/remediation?${params}`)
  ).text();
  expect(
    script.match(/CAUTION: Synced from on-premises Active Directory/g),
  ).toHaveLength(2);

  await marked.first().getByRole("link").first().click();
  await expect(
    page.getByText("Synced from on-premises Active Directory", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/check lastLogonTimestamp/)).toBeVisible();
  await page.getByRole("link", { name: "Open user profile" }).click();
  await expect(page.getByText("AD-synced", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Microsoft 365 apps", { exact: true }),
  ).toBeVisible();
});
