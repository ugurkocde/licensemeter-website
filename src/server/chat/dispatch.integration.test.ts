import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { siteUrl } from "~/env";
import { apiAccess } from "~/server/access";
import {
  removeChatIntegration,
  saveChatIntegration,
  sendChatTest,
} from "~/server/chatAlertActions";
import { encryptSecret } from "~/server/crypto";
import * as schema from "~/server/db/schema";
import { entitlementOf } from "~/server/entitlement";
import { loadEntitlement } from "~/server/entitlementStore";
import { notifyOps } from "~/server/ops";

import { chatWebhookAad, dispatchChatEvent } from "./dispatch";
import { postChatWebhook } from "./postWebhook";
import type { ChatProvider } from "./webhookUrl";

vi.mock("~/server/db", () => ({
  get db() {
    return database;
  },
}));
vi.mock("~/server/access", () => ({ apiAccess: vi.fn() }));
vi.mock("~/server/entitlementStore", () => ({ loadEntitlement: vi.fn() }));
vi.mock("~/server/ops", () => ({ notifyOps: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("./postWebhook", () => ({ postChatWebhook: vi.fn() }));

const client = new PGlite();
const database = drizzle(client, { schema });
const { chatIntegrations, tenants } = schema;
const mockSend = vi.mocked(postChatWebhook);
const mockEntitlement = vi.mocked(loadEntitlement);
const mockAccess = vi.mocked(apiAccess);
let tenant: schema.TenantRow;

const urls = {
  teams: "https://example.logic.azure.com/workflows/example?sig=example-secret",
  slack: "https://hooks.slack.com/services/example/example/example-secret",
};
const waste = {
  kind: "waste",
  findings: [
    {
      rule: "licensed_guest",
      title: "Licensed guest account: guest@example.test",
      monthlyImpactCents: 500,
    },
    {
      rule: "disabled_account_with_license",
      title: "Disabled account still licensed: Example Person",
      monthlyImpactCents: 1000,
    },
  ],
} as const;
const reclaim = {
  kind: "reclaim",
  id: "example-request",
  seats: 2,
  users: 1,
  monthly: "$40",
} as const;

const entitlement = (billingEnabled: boolean) =>
  entitlementOf({
    tenant: { isDemo: false },
    record: null,
    covered: true,
    billingEnabled,
    now: new Date(),
  });

const access = () =>
  ({
    tenant,
    user: { oid: "example-owner", isDemo: false },
    membership: { role: "owner" },
    entitlement: entitlement(false),
  }) as Awaited<ReturnType<typeof apiAccess>> & {};

const seed = async (
  provider: ChatProvider,
  overrides: Partial<typeof chatIntegrations.$inferInsert> = {},
) =>
  database.insert(chatIntegrations).values({
    tenantId: tenant.id,
    provider,
    webhookUrlEnc: encryptSecret(
      urls[provider],
      chatWebhookAad(tenant.id, provider),
    ),
    urlHint: "example/…",
    ...overrides,
  });

beforeAll(
  async () => migrate(database, { migrationsFolder: "docker/migrations" }),
  30_000,
);
afterAll(async () => client.close());

beforeEach(async () => {
  vi.resetAllMocks();
  await database.delete(tenants);
  [tenant] = (await database
    .insert(tenants)
    .values({ name: "Example workspace", currency: "USD" })
    .returning()) as [schema.TenantRow];
  mockEntitlement.mockResolvedValue(entitlement(false));
  mockAccess.mockResolvedValue(access());
  mockSend.mockResolvedValue({ ok: true });
});

it("isolates provider failures, stores safe delivery status, and orders new waste by impact", async () => {
  await seed("teams");
  await seed("slack");
  mockSend.mockImplementation(async (provider) =>
    provider === "teams" ? { ok: false, error: "HTTP 404" } : { ok: true },
  );
  await dispatchChatEvent(tenant, waste);
  const rows = await database
    .select()
    .from(chatIntegrations)
    .orderBy(chatIntegrations.provider);
  expect(rows).toMatchObject([
    {
      provider: "slack",
      lastDeliveryOk: true,
      lastDeliveryError: null,
    },
    {
      provider: "teams",
      lastDeliveryOk: false,
      lastDeliveryError: "HTTP 404",
    },
  ]);
  for (const row of rows) expect(row.lastDeliveryAt).toBeInstanceOf(Date);
  expect(mockSend).toHaveBeenCalledTimes(2);
  const slack = JSON.stringify(
    mockSend.mock.calls.find(([provider]) => provider === "slack")?.[2],
  );
  expect(slack).toContain("$15");
  expect(slack).toContain(`${siteUrl()}/app/findings?workspace=${tenant.id}`);
  expect(slack.indexOf("Disabled account still licensed")).toBeLessThan(
    slack.indexOf("Licensed guest account"),
  );
  expect(slack).toContain("Licensed guest account");
  expect(slack).not.toContain("guest@example.test");
  expect(slack).not.toContain("Example Person");
  expect(notifyOps).toHaveBeenCalledWith(
    expect.stringContaining("HTTP 404"),
    expect.objectContaining({ cooldownMs: 3_600_000 }),
  );
  expect(JSON.stringify(vi.mocked(notifyOps).mock.calls)).not.toContain(
    "example-secret",
  );
});

it("selects only subscribed categories and respects paused destinations and inclusive thresholds", async () => {
  await seed("teams", { wasteMinMonthlyCents: 1501, reclaimApprovals: false });
  await seed("slack", { wasteAlerts: false });

  await dispatchChatEvent(tenant, waste);
  await dispatchChatEvent(tenant, { ...waste, findings: [] });
  expect(mockSend).not.toHaveBeenCalled();

  await dispatchChatEvent(tenant, reclaim);
  expect(mockSend).toHaveBeenCalledExactlyOnceWith(
    "slack",
    urls.slack,
    expect.anything(),
  );
  expect(JSON.stringify(mockSend.mock.lastCall?.[2])).toContain(
    `/app/reclaim/requests/example-request?workspace=${tenant.id}`,
  );
  mockSend.mockClear();

  await database
    .update(chatIntegrations)
    .set({ wasteMinMonthlyCents: 1500 })
    .where(eq(chatIntegrations.provider, "teams"));
  await database
    .update(chatIntegrations)
    .set({ enabled: false, wasteAlerts: true })
    .where(eq(chatIntegrations.provider, "slack"));
  await dispatchChatEvent(tenant, waste);
  expect(mockSend).toHaveBeenCalledExactlyOnceWith(
    "teams",
    urls.teams,
    expect.anything(),
  );
});

it("skips Free and demo workspaces at dispatch time", async () => {
  await seed("teams");
  mockEntitlement.mockResolvedValueOnce(entitlement(true));
  await dispatchChatEvent(tenant, waste);
  await dispatchChatEvent({ ...tenant, isDemo: true }, reclaim);
  expect(mockSend).not.toHaveBeenCalled();
  expect(mockEntitlement).toHaveBeenCalledOnce();
});

it("records only generic status when a delivery throws a URL-bearing error", async () => {
  await seed("teams");
  mockSend.mockRejectedValue(new Error(urls.teams));
  await dispatchChatEvent(tenant, reclaim);
  const [stored] = await database.select().from(chatIntegrations);
  expect(stored?.lastDeliveryError).toBe("webhook unavailable");
  expect(JSON.stringify(vi.mocked(notifyOps).mock.calls)).not.toContain(
    urls.teams,
  );
});

it("requires admin access on a live Pro workspace for all settings actions", async () => {
  const check = () =>
    Promise.all([
      saveChatIntegration("teams", new FormData()),
      removeChatIntegration("teams"),
      sendChatTest("teams"),
    ]);
  mockAccess.mockResolvedValue(null);
  for (const result of await check())
    expect(result).toEqual({
      ok: false,
      error: "Only workspace admins and owners can change chat alerts.",
    });
  mockAccess.mockResolvedValue({
    ...access(),
    tenant: { ...tenant, isDemo: true },
  });
  for (const result of await check())
    expect(result).toEqual({
      ok: false,
      error: "The sample workspace is read-only.",
    });
  mockAccess.mockResolvedValue({ ...access(), entitlement: entitlement(true) });
  for (const result of await check())
    expect(result).toEqual({
      ok: false,
      error: "Teams and Slack alerts are part of Pro.",
    });
  expect(mockAccess).toHaveBeenLastCalledWith("admin");
});

it("saves encrypted settings, tests within a workspace-wide limit, and removes only its own destination", async () => {
  const form = new FormData();
  form.set("webhookUrl", urls.teams);
  form.set("wasteThreshold", "2.5");
  expect(await saveChatIntegration("teams", form)).toMatchObject({ ok: false });
  form.set("wasteThreshold", "25");
  form.set("enabled", "on");
  form.set("wasteAlerts", "on");
  expect(await saveChatIntegration("teams", form)).toEqual({ ok: true });
  const [saved] = await database.select().from(chatIntegrations);
  expect(saved).toMatchObject({
    provider: "teams",
    wasteMinMonthlyCents: 2500,
    enabled: true,
    wasteAlerts: true,
    reclaimApprovals: false,
    urlHint: "example.logic.azure.com/…",
  });
  expect(JSON.stringify(saved)).not.toContain("example-secret");

  form.set("webhookUrl", "");
  form.delete("wasteAlerts");
  expect(await saveChatIntegration("teams", form)).toEqual({ ok: true });
  expect(await database.query.chatIntegrations.findFirst()).toMatchObject({
    webhookUrlEnc: saved?.webhookUrlEnc,
    wasteAlerts: false,
  });

  for (let attempt = 0; attempt < 5; attempt++)
    expect(await sendChatTest("teams")).toEqual({ ok: true });
  await seed("slack");
  expect(await sendChatTest("slack")).toEqual({
    ok: false,
    error: "Please wait before sending another test notification.",
  });
  expect(mockSend).toHaveBeenCalledTimes(5);
  expect(
    await database.query.chatIntegrations.findFirst({
      where: eq(chatIntegrations.provider, "teams"),
    }),
  ).toMatchObject({ lastDeliveryOk: true });

  const [other] = await database
    .insert(tenants)
    .values({ name: "Example other workspace" })
    .returning();
  await seed("teams", { tenantId: other!.id });
  expect(await removeChatIntegration("teams")).toEqual({ ok: true });
  const remaining = await database.query.chatIntegrations.findMany({
    where: eq(chatIntegrations.provider, "teams"),
  });
  expect(remaining).toMatchObject([{ tenantId: other!.id }]);
});
