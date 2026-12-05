import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  auditLog,
  msConnections,
  priceBook,
  syncRuns,
  tenantSkus,
} from "~/server/db/schema";
import { freshDb, seedTenant, type TestDb } from "~/server/mcp/testHarness";
import { notifyOps } from "~/server/ops";
import { maybeAutoDisconnectMicrosoft } from "./autoOffboard";
import { runAnalysis } from "./runSync";

let db: TestDb;
vi.mock("~/server/db", () => ({
  get db() {
    return db;
  },
}));
vi.mock("~/server/ops", () => ({ notifyOps: vi.fn() }));
vi.mock("./runSync", () => ({ runAnalysis: vi.fn() }));

const CONSENT = "aadsts65001: Admin consent required";
const date = (day: number) => new Date(Date.UTC(2026, 10, day, 3));

const setup = async (mode: "managed" | "byo" = "managed", isDemo = false) => {
  const tid = crypto.randomUUID();
  const workspace = await seedTenant(db, 1, { isDemo, tid });
  const [connection] = await db
    .insert(msConnections)
    .values({
      tenantId: workspace.id,
      mode,
      tid,
      ...(mode === "byo"
        ? { appClientId: "test-app", credType: "secret", secretEnc: "fixture" }
        : {}),
    })
    .returning();
  return connection!;
};

const runs = (tenantId: string, days: number[]) =>
  db.insert(syncRuns).values(
    days.map((day) => ({
      tenantId,
      status: "failed" as const,
      startedAt: date(day),
      error: CONSENT,
    })),
  );

const expectConnected = async (tenantId: string) => {
  expect(await db.query.msConnections.findFirst()).toMatchObject({ tenantId });
  expect(await db.select().from(auditLog)).toHaveLength(0);
  expect(notifyOps).not.toHaveBeenCalled();
  expect(runAnalysis).not.toHaveBeenCalled();
};

describe("automatic Microsoft disconnection", () => {
  beforeEach(async ({ onTestFinished }) => {
    vi.clearAllMocks();
    db = await freshDb();
    onTestFinished(() => db.$client.close());
  });

  it("keeps the connection after four consent failures on separate days", async () => {
    const connection = await setup();
    await runs(connection.tenantId, [1, 2, 8, 15]);
    await maybeAutoDisconnectMicrosoft(connection);
    await expectConnected(connection.tenantId);
  });

  it.each(["managed", "byo"] as const)(
    "purges a %s connection at five days, preserves prices and records one event",
    async (mode) => {
      const connection = await setup(mode);
      const { tenantId } = connection;
      const skuId = "test-sku";
      await db
        .insert(tenantSkus)
        .values({ tenantId, skuId, skuPartNumber: "TEST" });
      await db
        .insert(priceBook)
        .values({ tenantId, skuId, monthlyPriceCents: 500, source: "custom" });
      await runs(tenantId, [1, 2, 8, 15, 22]);

      await maybeAutoDisconnectMicrosoft(connection);
      await maybeAutoDisconnectMicrosoft(connection);

      expect(await db.select().from(msConnections)).toHaveLength(0);
      expect(await db.select().from(tenantSkus)).toHaveLength(0);
      expect(await db.query.tenants.findFirst()).toMatchObject({
        id: tenantId,
        tid: null,
      });
      expect(await db.query.priceBook.findFirst()).toMatchObject({
        skuId,
        monthlyPriceCents: 500,
      });
      expect(await db.select().from(auditLog)).toMatchObject([
        {
          tenantId,
          action: "microsoft_auto_disconnected",
          actorOid: "system:auto-disconnect",
          detail: { failedDays: 5 },
        },
      ]);
      expect(runAnalysis).toHaveBeenCalledExactlyOnceWith(tenantId);
      expect(notifyOps).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining("after 5 days"),
        { key: `sync:auto-disconnect:${tenantId}` },
      );
    },
  );

  it("keeps the purge committed and alerts if analysis refresh fails", async () => {
    const connection = await setup();
    const { tenantId } = connection;
    await db
      .insert(tenantSkus)
      .values({ tenantId, skuId: "test-sku", skuPartNumber: "TEST" });
    await runs(tenantId, [1, 2, 8, 15, 22]);
    vi.mocked(runAnalysis).mockRejectedValueOnce(new Error("Refresh failed"));

    await expect(
      maybeAutoDisconnectMicrosoft(connection),
    ).resolves.toBeUndefined();

    expect(await db.select().from(msConnections)).toHaveLength(0);
    expect(await db.select().from(tenantSkus)).toHaveLength(0);
    expect(notifyOps).toHaveBeenCalledWith(
      `Analysis refresh after the automatic Microsoft disconnect failed for workspace ${tenantId}: Error`,
      {
        key: `sync:auto-disconnect-analysis:${tenantId}`,
        cooldownMs: 30 * 60 * 1000,
      },
    );
  });

  it("counts UTC days once, even when local dates differ", async () => {
    const connection = await setup();
    await db.execute(sql`set time zone 'America/Los_Angeles'`);
    await runs(connection.tenantId, [1, 2, 8, 15]);
    await db.insert(syncRuns).values({
      tenantId: connection.tenantId,
      status: "failed",
      startedAt: new Date("2026-11-15T23:59:59Z"),
      error: CONSENT,
    });
    await maybeAutoDisconnectMicrosoft(connection);
    await expectConnected(connection.tenantId);
  });

  it.each(["success", "partial"] as const)(
    "resets after %s",
    async (status) => {
      const connection = await setup();
      const { tenantId } = connection;
      await runs(tenantId, [1, 2, 3, 5, 6]);
      await db
        .insert(syncRuns)
        .values({ tenantId, startedAt: date(4), status });
      await maybeAutoDisconnectMicrosoft(connection);
      await expectConnected(tenantId);
    },
  );

  it("neither counts nor resets for unrelated failures", async () => {
    const connection = await setup();
    const { tenantId } = connection;
    await runs(tenantId, [1, 2, 3, 5]);
    await db.insert(syncRuns).values({
      tenantId,
      status: "failed",
      startedAt: date(4),
      error: "AADSTS7000222: Expired client secret",
    });
    await maybeAutoDisconnectMicrosoft(connection);
    await expectConnected(tenantId);
    await runs(tenantId, [6]);
    await maybeAutoDisconnectMicrosoft(connection);
    expect(await db.select().from(msConnections)).toHaveLength(0);
  });

  it("keeps a replacement connection", async () => {
    const connection = await setup();
    await runs(connection.tenantId, [1, 2, 3, 4, 5]);
    await db
      .update(msConnections)
      .set({ generation: crypto.randomUUID() })
      .where(eq(msConnections.tenantId, connection.tenantId));
    await maybeAutoDisconnectMicrosoft(connection);
    await expectConnected(connection.tenantId);
  });

  it("keeps a demo workspace connected", async () => {
    const connection = await setup("managed", true);
    await runs(connection.tenantId, [1, 2, 3, 4, 5]);
    await maybeAutoDisconnectMicrosoft(connection);
    await expectConnected(connection.tenantId);
  });
});
