import { secretAad } from "~/server/cryptoCore";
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
  retryChatDelivery,
} from "~/server/chatAlertActions";
import { encryptSecret } from "~/server/crypto";
import * as schema from "~/server/db/schema";
import type { Db } from "~/server/db";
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
  webhook: "https://automation.example.test/license-events",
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
    ...(provider === "webhook"
      ? {
          signingSecretEnc: encryptSecret(
            "a".repeat(32),
            secretAad(tenant.id, "webhook", "signingSecretEnc"),
          ),
        }
      : {}),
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
      retryChatDelivery("teams", crypto.randomUUID()),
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
      error: "Teams, Slack and webhook alerts are part of Pro.",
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

it("queues a signed generic envelope, deduplicates events, and omits account identities", async () => {
  const { enqueueChatEvent } = await import("./dispatch");
  const { processChatDelivery, signingSecretAad } = await import("./delivery");
  await seed("webhook", {
    signingSecretEnc: encryptSecret(
      "a".repeat(32),
      signingSecretAad(tenant.id),
    ),
  });
  const now = new Date();
  const ids = await enqueueChatEvent(tenant, waste, now);
  expect(ids).toHaveLength(1);
  expect(await enqueueChatEvent(tenant, waste, now)).toEqual([]);
  const delivery = await database.query.chatDeliveries.findFirst();
  expect(delivery).toMatchObject({
    status: "pending",
    attempts: 0,
    eventType: "waste",
  });
  expect(delivery?.payload).toMatchObject({
    id: ids[0],
    type: "waste.detected",
    version: 1,
    workspace: { id: tenant.id },
    data: { monthlyImpactCents: 1500, currency: "USD" },
  });
  expect(JSON.stringify(delivery?.payload)).not.toMatch(
    /Example Person|guest@example/,
  );
  await processChatDelivery(tenant.id, ids[0]!);
  expect(mockSend).toHaveBeenCalledWith(
    "webhook",
    urls.webhook,
    delivery?.payload,
    { id: ids[0], secret: "a".repeat(32) },
  );
});

it("retries transient errors on a schedule and claims only one concurrent attempt", async () => {
  const { enqueueChatEvent } = await import("./dispatch");
  const { processChatDelivery } = await import("./delivery");
  await seed("slack");
  const now = new Date();
  const [id] = await enqueueChatEvent(tenant, reclaim, now);
  mockSend.mockResolvedValueOnce({ ok: false, error: "HTTP 429" });
  await Promise.all([
    processChatDelivery(tenant.id, id!, now),
    processChatDelivery(tenant.id, id!, now),
  ]);
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(await database.query.chatDeliveries.findFirst()).toMatchObject({
    status: "pending",
    attempts: 1,
    lastError: "HTTP 429",
  });
  await processChatDelivery(tenant.id, id!, now);
  expect(mockSend).toHaveBeenCalledTimes(1);
  await processChatDelivery(tenant.id, id!, new Date(now.getTime() + 60_001));
  expect(mockSend).toHaveBeenCalledTimes(2);
  expect(await database.query.chatDeliveries.findFirst()).toMatchObject({
    status: "delivered",
    attempts: 2,
    lastError: null,
  });
});

it("stops permanent failures, bounds retries, recovers expired leases, and permits failed replay", async () => {
  const { enqueueChatEvent } = await import("./dispatch");
  const { processChatDelivery, replayChatDelivery } =
    await import("./delivery");
  await seed("slack");
  const [id] = await enqueueChatEvent(tenant, reclaim);
  mockSend.mockResolvedValue({ ok: false, error: "HTTP 400" });
  await processChatDelivery(tenant.id, id!);
  expect(await database.query.chatDeliveries.findFirst()).toMatchObject({
    status: "failed",
    attempts: 1,
  });
  expect(await replayChatDelivery(tenant.id, id!)).toBe(true);
  mockSend.mockResolvedValue({ ok: false, error: "HTTP 503" });
  for (let i = 0; i < 5; i++) {
    const delivery = await database.query.chatDeliveries.findFirst();
    await processChatDelivery(tenant.id, id!, delivery!.nextAttemptAt);
  }
  expect(await database.query.chatDeliveries.findFirst()).toMatchObject({
    status: "failed",
    attempts: 5,
  });
  expect(await replayChatDelivery(tenant.id, id!)).toBe(true);
  await database.update(schema.chatDeliveries).set({
    status: "sending",
    nextAttemptAt: new Date(Date.now() - 1000),
    leaseToken: crypto.randomUUID(),
    attempts: 1,
  });
  mockSend.mockResolvedValue({ ok: true });
  await processChatDelivery(tenant.id, id!);
  expect(await database.query.chatDeliveries.findFirst()).toMatchObject({
    status: "delivered",
    attempts: 2,
  });
  expect(await replayChatDelivery(tenant.id, id!)).toBe(false);
});

it.each(["paused", "replaced", "unsubscribed", "downgraded"])(
  "cancels queued messages when %s",
  async (reason) => {
    const { enqueueChatEvent } = await import("./dispatch");
    const { processChatDelivery } = await import("./delivery");
    await seed("slack");
    const [id] = await enqueueChatEvent(tenant, reclaim);
    if (reason === "paused")
      await database.update(schema.chatIntegrations).set({ enabled: false });
    if (reason === "replaced")
      await database
        .update(schema.chatIntegrations)
        .set({ version: crypto.randomUUID() });
    if (reason === "unsubscribed")
      await database
        .update(schema.chatIntegrations)
        .set({ reclaimApprovals: false });
    if (reason === "downgraded")
      mockEntitlement.mockResolvedValue(entitlement(true));
    await processChatDelivery(tenant.id, id!);
    expect(mockSend).not.toHaveBeenCalled();
    expect(await database.query.chatDeliveries.findFirst()).toMatchObject({
      status: "cancelled",
    });
  },
);

it("isolates replay and delivery claims by workspace and cancels expired messages", async () => {
  const { enqueueChatEvent } = await import("./dispatch");
  const { processChatDelivery, replayChatDelivery } =
    await import("./delivery");
  await seed("slack");
  const [id] = await enqueueChatEvent(tenant, reclaim);
  const otherId = crypto.randomUUID();
  await processChatDelivery(otherId, id!);
  expect(await replayChatDelivery(otherId, id!)).toBe(false);
  expect(mockSend).not.toHaveBeenCalled();
  await database
    .update(schema.chatDeliveries)
    .set({ createdAt: new Date(Date.now() - 8 * 86_400_000) });
  await processChatDelivery(tenant.id, id!);
  expect(mockSend).not.toHaveBeenCalled();
  expect(await database.query.chatDeliveries.findFirst()).toMatchObject({
    status: "failed",
  });
  expect(await replayChatDelivery(tenant.id, id!)).toBe(false);
});

it("requires and encrypts generic signing secrets, preserving blank credentials on edits", async () => {
  const form = new FormData();
  form.set("webhookUrl", urls.webhook);
  form.set("wasteThreshold", "");
  expect(await saveChatIntegration("webhook", form)).toMatchObject({
    ok: false,
  });
  form.set("signingSecret", "a".repeat(32));
  expect(await saveChatIntegration("webhook", form)).toEqual({ ok: true });
  const saved = await database.query.chatIntegrations.findFirst();
  expect(saved?.signingSecretEnc).toBeTruthy();
  expect(saved?.signingSecretEnc).not.toContain("a".repeat(32));
  form.set("webhookUrl", "");
  form.set("signingSecret", "");
  expect(await saveChatIntegration("webhook", form)).toEqual({ ok: true });
  expect(await database.query.chatIntegrations.findFirst()).toMatchObject({
    version: saved?.version,
    signingSecretEnc: saved?.signingSecretEnc,
  });
  form.set("signingSecret", "b".repeat(32));
  expect(await saveChatIntegration("webhook", form)).toEqual({ ok: true });
  const rotated = await database.query.chatIntegrations.findFirst();
  expect(rotated?.version).not.toBe(saved?.version);
  expect(rotated?.signingSecretEnc).not.toBe(saved?.signingSecretEnc);
});

it("rolls back queued notifications with their source transaction", async () => {
  const { enqueueChatEvent } = await import("./dispatch");
  await seed("slack");
  await expect(
    database.transaction(async (tx) => {
      await enqueueChatEvent(tenant, reclaim, new Date(), tx as unknown as Db);
      expect(mockSend).not.toHaveBeenCalled();
      throw new Error("source write failed");
    }),
  ).rejects.toThrow("source write failed");
  expect(await database.query.chatDeliveries.findMany()).toEqual([]);
});

it("cron drains multiple workspaces and prunes only old terminal history", async () => {
  const { enqueueChatEvent } = await import("./dispatch");
  const { runChatDeliveryJob } = await import("./delivery");
  await seed("slack");
  const [first] = await enqueueChatEvent(tenant, reclaim);
  const [other] = await database
    .insert(tenants)
    .values({ name: "Other workspace" })
    .returning();
  await database.insert(schema.chatIntegrations).values({
    tenantId: other!.id,
    provider: "slack",
    urlHint: "hooks.slack.com/…",
    webhookUrlEnc: encryptSecret(
      urls.slack,
      chatWebhookAad(other!.id, "slack"),
    ),
  });
  await enqueueChatEvent(other!, reclaim);
  const old = new Date(Date.now() - 31 * 86_400_000);
  await database
    .update(schema.chatDeliveries)
    .set({ status: "failed", updatedAt: old })
    .where(eq(schema.chatDeliveries.id, first!));
  expect(await runChatDeliveryJob()).toEqual({ processed: 1 });
  const rows = await database.query.chatDeliveries.findMany();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ tenantId: other!.id, status: "delivered" });
  expect(mockSend).toHaveBeenCalledOnce();
});

it("includes request IDs in approval envelopes and never automatically retries a failed test", async () => {
  const { enqueueChatEvent } = await import("./dispatch");
  const { runChatDeliveryJob } = await import("./delivery");
  await seed("webhook");
  await enqueueChatEvent(tenant, reclaim);
  expect(
    (await database.query.chatDeliveries.findFirst())?.payload,
  ).toMatchObject({
    type: "reclaim.approval_requested",
    data: { id: reclaim.id, users: reclaim.users, seats: reclaim.seats },
  });
  mockSend.mockResolvedValue({ ok: false, error: "HTTP 503" });
  expect(await sendChatTest("webhook")).toMatchObject({ ok: false });
  const test = await database.query.chatDeliveries.findFirst({
    where: eq(schema.chatDeliveries.eventType, "test"),
  });
  expect(test).toMatchObject({ status: "failed", attempts: 1 });
  expect(test?.payload).toMatchObject({
    id: test?.id,
    type: "notification.test",
    version: 1,
  });
  await runChatDeliveryJob();
  expect(
    (
      await database.query.chatDeliveries.findFirst({
        where: eq(schema.chatDeliveries.id, test!.id),
      })
    )?.attempts,
  ).toBe(1);
});

it("rejects ineligible replay without spending the workspace retry budget", async () => {
  const { enqueueChatEvent } = await import("./dispatch");
  await seed("slack");
  const [id] = await enqueueChatEvent(tenant, reclaim);
  await database.update(schema.chatDeliveries).set({ status: "failed" });
  await database
    .update(schema.chatIntegrations)
    .set({ reclaimApprovals: false });
  for (let i = 0; i < 6; i++)
    expect(await retryChatDelivery("slack", id!)).toMatchObject({ ok: false });
  expect((await database.query.chatDeliveries.findFirst())?.status).toBe(
    "failed",
  );
  expect(await retryChatDelivery("teams", id!)).toMatchObject({ ok: false });
  expect(await retryChatDelivery("slack", "-".repeat(36))).toMatchObject({
    ok: false,
  });
  const original = tenant;
  const [other] = await database
    .insert(tenants)
    .values({ name: "Other" })
    .returning();
  tenant = other!;
  mockAccess.mockResolvedValue(access());
  expect(await retryChatDelivery("slack", id!)).toMatchObject({ ok: false });
  tenant = original;
  mockAccess.mockResolvedValue(access());
  await database
    .update(schema.chatIntegrations)
    .set({ reclaimApprovals: true });
  expect(await retryChatDelivery("slack", id!)).toEqual({ ok: true });
  expect((await database.query.chatDeliveries.findFirst())?.status).toBe(
    "delivered",
  );
  expect(await retryChatDelivery("slack", id!)).toMatchObject({ ok: false });
  expect(
    await database.query.auditLog.findFirst({
      where: eq(schema.auditLog.action, "chat_integration_changed"),
    }),
  ).toMatchObject({
    detail: { operation: "delivery_retried", deliveryId: id },
  });
});

it("caps a workspace backlog so other workspaces still get delivered", async () => {
  const { enqueueChatEvent } = await import("./dispatch");
  const { runChatDeliveryJob } = await import("./delivery");
  await seed("slack");
  for (let i = 0; i < 15; i++)
    await enqueueChatEvent(tenant, { ...reclaim, id: `backlog-${i}` });
  const [other] = await database
    .insert(tenants)
    .values({ name: "Other" })
    .returning();
  await database.insert(schema.chatIntegrations).values({
    tenantId: other!.id,
    provider: "slack",
    urlHint: "example/…",
    webhookUrlEnc: encryptSecret(
      urls.slack,
      chatWebhookAad(other!.id, "slack"),
    ),
  });
  await enqueueChatEvent(other!, reclaim);
  expect(await runChatDeliveryJob()).toEqual({ processed: 11 });
  expect(
    await database.query.chatDeliveries.findFirst({
      where: eq(schema.chatDeliveries.tenantId, other!.id),
    }),
  ).toMatchObject({ status: "delivered" });
  expect(
    (await database.query.chatDeliveries.findMany()).filter(
      (r) => r.status === "pending",
    ),
  ).toHaveLength(5);
});

it("retries a disconnected ranked read and sends each delivery once", async () => {
  const { enqueueChatEvent } = await import("./dispatch");
  const { runChatDeliveryJob } = await import("./delivery");
  await seed("slack");
  await seed("teams");
  await enqueueChatEvent(tenant, reclaim);
  const query = vi
    .spyOn(client, "query")
    .mockRejectedValueOnce(
      Object.assign(new Error(), { code: "57P01", severity: "FATAL" }),
    );
  try {
    expect(await runChatDeliveryJob()).toEqual({ processed: 2 });
    expect(query.mock.calls[0]?.[0]).toContain("row_number()");
    expect(mockSend.mock.calls.map(([provider]) => provider).sort()).toEqual([
      "slack",
      "teams",
    ]);
  } finally {
    query.mockRestore();
  }
});
