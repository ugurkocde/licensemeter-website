import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as schema from "~/server/db/schema";
import {
  freshDb,
  seedProPlan,
  seedTenant,
  type TestDb,
} from "~/server/mcp/testHarness";

/**
 * The reverse trial against a real database: when it starts (first sync of a
 * new workspace, next owner or admin sign-in of an existing one), that it
 * starts once per Microsoft tenant, the extension and "Use Free instead", the
 * kill switch, and that loadEntitlement lets a paid plan win.
 */

let currentDb: TestDb;
let enabled = true;

vi.mock("~/env", () => ({
  env: { NODE_ENV: "test", AUTH_SECRET: "test-secret-test-secret-test-secret" },
  billingEnabled: () => true,
  reverseTrialEnabled: () => enabled,
}));
vi.mock("~/server/db", () => ({
  db: new Proxy(
    {},
    {
      get: (_t, prop) =>
        (currentDb as unknown as Record<string | symbol, unknown>)[prop],
    },
  ),
  schema,
}));

const store = await import("./trialStore");
const { loadEntitlement } = await import("./entitlementStore");

const DAY = 86_400_000;
const NOW = new Date("2026-12-01T09:00:00Z");
const at = (days: number) => new Date(NOW.getTime() + days * DAY);
const TID = "AAAAAAAA-1111-2222-3333-444444444444";

const finishSync = (
  tenantId: string,
  status: "success" | "partial" | "failed" = "success",
) =>
  currentDb
    .insert(schema.syncRuns)
    .values({ tenantId, status, steps: [], finishedAt: NOW });

const member = (
  tenantId: string,
  oid: string,
  role: "viewer" | "admin" | "owner",
) =>
  currentDb.insert(schema.memberships).values({
    tenantId,
    oid,
    email: `${oid}@contoso.test`,
    role,
  });

const trialRows = () => currentDb.query.workspaceTrials.findMany();

beforeEach(async () => {
  currentDb = await freshDb();
  enabled = true;
});

describe("starting the reverse trial", () => {
  it("starts at a new workspace's first successful sync, and only then", async () => {
    const tenant = await seedTenant(currentDb, 1, { tid: TID });
    await finishSync(tenant.id, "failed");
    expect(await store.startTrialAfterFirstSync(tenant, NOW)).toBe(false);
    await finishSync(tenant.id, "partial");
    expect(await store.startTrialAfterFirstSync(tenant, NOW)).toBe(true);
    const [row] = await trialRows();
    expect(row).toMatchObject({
      source: "first_sync",
      startedAt: NOW,
      endsAt: at(14),
    });
    // The stored key is an HMAC, never the tenant ID.
    expect(row!.tenantHash).not.toContain(TID.toLowerCase());
    expect(row!.tenantHash).toBe(store.tenantTrialHash(TID.toLowerCase()));
  });

  it("does not start at a later sync of an existing workspace", async () => {
    const tenant = await seedTenant(currentDb, 1, { tid: TID });
    await finishSync(tenant.id);
    await finishSync(tenant.id);
    expect(await store.startTrialAfterFirstSync(tenant, NOW)).toBe(false);
    expect(await trialRows()).toEqual([]);
  });

  it("starts at the next sign-in of an owner or admin of a synced workspace", async () => {
    const synced = await seedTenant(currentDb, 1, { tid: TID });
    const unsynced = await seedTenant(currentDb, 2, {
      tid: "bbbbbbbb-1111-2222-3333-444444444444",
    });
    const viewed = await seedTenant(currentDb, 3, {
      tid: "cccccccc-1111-2222-3333-444444444444",
    });
    await finishSync(synced.id);
    await finishSync(viewed.id);
    await member(synced.id, "alice", "admin");
    await member(unsynced.id, "alice", "owner");
    await member(viewed.id, "alice", "viewer");

    expect(await store.startTrialsAtSignIn("alice", NOW)).toBe(1);
    const rows = await trialRows();
    expect(rows.map((r) => r.source)).toEqual(["sign_in"]);
    expect(await store.loadTrial(synced)).not.toBeNull();
    expect(await store.loadTrial(unsynced)).toBeNull();
    expect(await store.loadTrial(viewed)).toBeNull();
    // A second sign-in starts nothing new.
    expect(await store.startTrialsAtSignIn("alice", at(1))).toBe(0);
  });

  it("starts once per Microsoft tenant, also after the workspace is recreated", async () => {
    const first = await seedTenant(currentDb, 1, { tid: TID });
    await finishSync(first.id);
    expect(await store.startTrial(first, "first_sync", NOW)).toBe(true);
    await currentDb
      .delete(schema.tenants)
      .where(eq(schema.tenants.id, first.id));
    const again = await seedTenant(currentDb, 2, { tid: TID.toLowerCase() });
    await finishSync(again.id);
    expect(await store.startTrialAfterFirstSync(again, at(30))).toBe(false);
    expect(await trialRows()).toHaveLength(1);
    expect(await store.hadReverseTrial(again)).toBe(true);
  });

  it("starts nothing with the kill switch off, for the demo, or without a tenant ID", async () => {
    const tenant = await seedTenant(currentDb, 1, { tid: TID });
    const demo = await seedTenant(currentDb, 2, {
      tid: "dddddddd-1111-2222-3333-444444444444",
      isDemo: true,
    });
    const csvOnly = await seedTenant(currentDb, 3, { tid: null });
    enabled = false;
    expect(await store.startTrial(tenant, "first_sync", NOW)).toBe(false);
    enabled = true;
    expect(await store.startTrial(demo, "first_sync", NOW)).toBe(false);
    expect(await store.startTrial(csvOnly, "first_sync", NOW)).toBe(false);
    expect(await trialRows()).toEqual([]);
  });

  it("starts nothing for a workspace that has or had a paid plan", async () => {
    const tenant = await seedTenant(currentDb, 1, { tid: TID });
    await seedProPlan(currentDb, tenant.id);
    expect(await store.startTrial(tenant, "sign_in", NOW)).toBe(false);
    await currentDb
      .update(schema.entitlements)
      .set({ status: "canceled", currentPeriodEnd: at(-30) });
    expect(await store.startTrial(tenant, "sign_in", NOW)).toBe(false);
  });

  it("lets running trials run on after the kill switch goes off", async () => {
    const tenant = await seedTenant(currentDb, 1, { tid: TID });
    await store.startTrial(tenant, "first_sync", NOW);
    enabled = false;
    expect((await loadEntitlement(tenant, at(1))).state).toBe("reverseTrial");
  });
});

describe("extending and ending the trial", () => {
  const started = async () => {
    const tenant = await seedTenant(currentDb, 1, { tid: TID });
    await store.startTrial(tenant, "first_sync", NOW);
    return tenant;
  };

  it("extends once by 14 days inside the window", async () => {
    const tenant = await started();
    expect(await store.extendTrial(tenant, at(5))).toBe("unavailable");
    expect(await store.extendTrial(tenant, at(10))).toBe("extended");
    expect((await store.loadTrial(tenant))?.endsAt).toEqual(at(28));
    expect(await store.extendTrial(tenant, at(20))).toBe("unavailable");
  });

  it("extends a lapsed trial by 14 days from now", async () => {
    const tenant = await started();
    expect((await loadEntitlement(tenant, at(20))).state).toBe("free");
    expect(await store.extendTrial(tenant, at(20))).toBe("extended");
    expect((await store.loadTrial(tenant))?.endsAt).toEqual(at(34));
    expect((await loadEntitlement(tenant, at(21))).state).toBe("reverseTrial");
  });

  it("ends a running trial early, which then counts as used", async () => {
    const tenant = await started();
    expect(await store.endTrialEarly(tenant, at(2))).toBe("ended");
    expect((await loadEntitlement(tenant, at(3))).state).toBe("free");
    expect(await store.endTrialEarly(tenant, at(3))).toBe("unavailable");
    expect(await store.extendTrial(tenant, at(12))).toBe("unavailable");
    expect(await store.startTrial(tenant, "sign_in", at(4))).toBe(false);
  });
});

describe("loadEntitlement with a trial", () => {
  it("gives Pro during the trial and Free after it", async () => {
    const tenant = await seedTenant(currentDb, 1, { tid: TID });
    await store.startTrial(tenant, "first_sync", NOW);
    const during = await loadEntitlement(tenant, at(1));
    expect(during).toMatchObject({
      plan: "pro",
      state: "reverseTrial",
      currentPeriodEnd: at(14),
    });
    expect(during.features.reclaim).toBe(true);
    expect((await loadEntitlement(tenant, at(15))).state).toBe("free");
  });

  it("lets a paid plan win over a running trial", async () => {
    const tenant = await seedTenant(currentDb, 1, { tid: TID });
    await store.startTrial(tenant, "first_sync", NOW);
    await seedProPlan(currentDb, tenant.id);
    const paid = await loadEntitlement(tenant, at(1));
    expect(paid).toMatchObject({
      plan: "pro",
      state: "active",
      source: "polar",
    });
  });
});

describe("review fixes", () => {
  it("falls back to the paid plan or Free when the trial table is missing", async () => {
    const tenant = await seedTenant(currentDb, 1, { tid: TID });
    await currentDb.execute(sql`DROP TABLE workspace_trials`);
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    expect((await loadEntitlement(tenant, NOW)).state).toBe("free");
    // Checkout fails closed: unknown means no card trial.
    expect(await store.hadReverseTrial(tenant)).toBe(true);
    // With trials off the card trial stays as it was before.
    enabled = false;
    expect(await store.hadReverseTrial(tenant)).toBe(false);
    error.mockRestore();
  });

  it("does not extend with the kill switch off", async () => {
    const tenant = await seedTenant(currentDb, 1, { tid: TID });
    await store.startTrial(tenant, "first_sync", NOW);
    enabled = false;
    expect(await store.extendTrial(tenant, at(10))).toBe("unavailable");
    enabled = true;
    expect(await store.extendTrial(tenant, at(10))).toBe("extended");
  });

  it("does not extend a trial once the workspace had a paid plan", async () => {
    const tenant = await seedTenant(currentDb, 1, { tid: TID });
    await store.startTrial(tenant, "first_sync", NOW);
    await seedProPlan(currentDb, tenant.id);
    await currentDb
      .update(schema.entitlements)
      .set({ status: "canceled", currentPeriodEnd: at(15) });
    expect(await store.extendTrial(tenant, at(16))).toBe("unavailable");
  });

  it("skips paid and MSP-covered workspaces at sign-in in a few lookups", async () => {
    const [account] = await currentDb
      .insert(schema.mspAccounts)
      .values({ name: "MSP", ownerOid: "owner" })
      .returning();
    const covered = await seedTenant(currentDb, 1, {
      tid: TID,
      mspAccountId: account!.id,
    });
    const paid = await seedTenant(currentDb, 2, {
      tid: "eeeeeeee-1111-2222-3333-444444444444",
    });
    const free = await seedTenant(currentDb, 3, {
      tid: "ffffffff-1111-2222-3333-444444444444",
    });
    await currentDb.insert(schema.entitlements).values({
      mspAccountId: account!.id,
      plan: "msp",
      source: "polar",
      status: "active",
      quantity: 10,
      currentPeriodEnd: at(30),
    });
    await seedProPlan(currentDb, paid.id);
    for (const t of [covered, paid, free]) {
      await finishSync(t.id);
      await member(t.id, "alice", "owner");
    }
    expect(await store.startTrialsAtSignIn("alice", NOW)).toBe(1);
    expect(await store.loadTrial(free)).not.toBeNull();
    expect(await store.loadTrial(covered)).toBeNull();
    expect(await store.loadTrial(paid)).toBeNull();
  });

  it("starts nothing for a workspace whose MSP account has a plan", async () => {
    const [account] = await currentDb
      .insert(schema.mspAccounts)
      .values({ name: "MSP", ownerOid: "owner" })
      .returning();
    const tenant = await seedTenant(currentDb, 1, {
      tid: TID,
      mspAccountId: account!.id,
    });
    await currentDb.insert(schema.entitlements).values({
      mspAccountId: account!.id,
      plan: "msp",
      source: "polar",
      status: "active",
      quantity: 10,
      currentPeriodEnd: at(30),
    });
    expect(await store.startTrial(tenant, "sign_in", NOW)).toBe(false);
  });
});

describe("ending early", () => {
  it("works with the kill switch off and for an over-quantity MSP workspace on its trial", async () => {
    const [account] = await currentDb
      .insert(schema.mspAccounts)
      .values({ name: "MSP", ownerOid: "owner" })
      .returning();
    const tenant = await seedTenant(currentDb, 1, {
      tid: TID,
      mspAccountId: account!.id,
    });
    await store.startTrial(tenant, "first_sync", NOW);
    // Attach an MSP entitlement after the trial started (e.g. over-quantity MSP).
    await currentDb.insert(schema.entitlements).values({
      mspAccountId: account!.id,
      plan: "msp",
      source: "polar",
      status: "active",
      quantity: 1,
      currentPeriodEnd: at(30),
    });
    // Extension stays refused because the workspace has an MSP entitlement row.
    expect(await store.extendTrial(tenant, at(10))).toBe("unavailable");
    // Ending early still works, even with the kill switch off.
    enabled = false;
    expect(await store.endTrialEarly(tenant, at(1))).toBe("ended");
    expect(await store.endTrialEarly(tenant, at(2))).toBe("unavailable");
  });
});

describe("starting on a visit", () => {
  it("starts for a synced workspace with the switch on, once", async () => {
    const tenant = await seedTenant(currentDb, 1, { tid: TID });
    expect(await store.startTrialOnVisit(tenant, NOW)).toBe(false);
    await finishSync(tenant.id);
    enabled = false;
    expect(await store.startTrialOnVisit(tenant, NOW)).toBe(false);
    enabled = true;
    expect(await store.startTrialOnVisit(tenant, NOW)).toBe(true);
    expect(await store.startTrialOnVisit(tenant, at(1))).toBe(false);
    expect((await trialRows())[0]?.source).toBe("sign_in");
  });

  it("logs and returns false instead of throwing when workspace_trials is missing", async () => {
    const tenant = await seedTenant(currentDb, 1, { tid: TID });
    await finishSync(tenant.id);
    await currentDb.execute(sql`DROP TABLE workspace_trials`);
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    expect(await store.startTrialOnVisitSafely(tenant, NOW)).toBe(false);
    expect(error).toHaveBeenCalledWith(
      "[trial] start on visit failed:",
      expect.any(String),
    );
    error.mockRestore();
  });
});
