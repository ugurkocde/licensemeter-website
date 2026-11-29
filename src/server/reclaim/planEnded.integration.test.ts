import { beforeEach, describe, expect, it, vi } from "vitest";

import * as schema from "~/server/db/schema";
import { entitlementOf } from "~/server/entitlement";
import { freshDb, seedTenant, type TestDb } from "~/server/mcp/testHarness";

/**
 * Reclaim requests of a workspace whose plan ended: pending ones are
 * cancelled by the daily job, approved and running ones are left to finish,
 * and workspaces that still have reclaim are untouched.
 */

let currentDb: TestDb;

vi.mock("~/env", () => ({
  env: { NODE_ENV: "test" },
  billingEnabled: () => true,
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

const { cancelPendingWithoutReclaim } = await import("./planEnded");

const NOW = new Date("2026-12-01T05:00:00Z");
const PRO = new Set<string>();
const entitlementFor = (tenant: schema.TenantRow) =>
  Promise.resolve(
    entitlementOf({
      tenant: { isDemo: tenant.isDemo },
      record: PRO.has(tenant.id)
        ? {
            plan: "pro",
            source: "polar",
            status: "active",
            trialEnd: null,
            currentPeriodEnd: new Date(NOW.getTime() + 86_400_000),
            cancelAtPeriodEnd: false,
          }
        : null,
      covered: true,
      billingEnabled: true,
      now: NOW,
    }),
  );

const batch = async (
  tenantId: string,
  status: "pending_approval" | "approved" | "running",
) => {
  const [row] = await currentDb
    .insert(schema.reclaimBatches)
    .values({
      tenantId,
      approvalMode: "two_person",
      requestedByOid: "alice",
      decidedByOid: status === "pending_approval" ? null : "bob",
      decidedAt: status === "pending_approval" ? null : NOW,
      status,
      seats: 1,
      monthlyCents: 3600,
      currency: "EUR",
    })
    .returning();
  await currentDb.insert(schema.reclaimActions).values({
    tenantId,
    batchId: row!.id,
    graphUserId: `user-${row!.id}`,
    licenses: [],
    monthlyCents: 3600,
  });
  return row!.id;
};

const statusOf = async (id: string) => {
  const rows = await currentDb.query.reclaimBatches.findMany();
  return rows.find((r) => r.id === id)?.status;
};

beforeEach(async () => {
  currentDb = await freshDb();
  PRO.clear();
});

describe("cancelPendingWithoutReclaim", () => {
  it("cancels pending requests on Free and leaves approved and running ones to finish", async () => {
    const free = await seedTenant(currentDb, 1);
    const pending = await batch(free.id, "pending_approval");
    const approved = await batch(free.id, "approved");
    const running = await batch(free.id, "running");

    expect(await cancelPendingWithoutReclaim(NOW, entitlementFor)).toBe(1);
    expect(await statusOf(pending)).toBe("cancelled");
    expect(await statusOf(approved)).toBe("approved");
    expect(await statusOf(running)).toBe("running");

    const cancelled = (await currentDb.query.reclaimBatches.findMany()).find(
      (r) => r.id === pending,
    );
    // A system cancellation names no decider.
    expect(cancelled).toMatchObject({ decidedByOid: null, decidedAt: NOW });
    const actions = await currentDb.query.reclaimActions.findMany();
    expect(
      actions.filter((a) => a.batchId === pending).map((a) => a.status),
    ).toEqual(["cancelled"]);
    expect(
      actions.filter((a) => a.batchId !== pending).map((a) => a.status),
    ).toEqual(["queued", "queued"]);
  });

  it("leaves workspaces that still include reclaim alone, the demo too", async () => {
    const pro = await seedTenant(currentDb, 1);
    const demo = await seedTenant(currentDb, 2, { isDemo: true });
    PRO.add(pro.id);
    const a = await batch(pro.id, "pending_approval");
    const b = await batch(demo.id, "pending_approval");

    expect(await cancelPendingWithoutReclaim(NOW, entitlementFor)).toBe(0);
    expect(await statusOf(a)).toBe("pending_approval");
    expect(await statusOf(b)).toBe("pending_approval");
  });

  it("keeps a request filed after the plan was checked", async () => {
    const free = await seedTenant(currentDb, 1);
    const old = await batch(free.id, "pending_approval");
    let late = "";
    const filedDuringCheck = async (tenant: schema.TenantRow) => {
      // An upgrade and a new request land while the job reads the plan.
      await new Promise((resolve) => setTimeout(resolve, 5));
      late = await batch(free.id, "pending_approval");
      return entitlementFor(tenant);
    };

    expect(await cancelPendingWithoutReclaim(NOW, filedDuringCheck)).toBe(1);
    expect(await statusOf(old)).toBe("cancelled");
    expect(await statusOf(late)).toBe("pending_approval");
  });

  it("does nothing when no request is waiting", async () => {
    const free = await seedTenant(currentDb, 1);
    await batch(free.id, "approved");
    expect(await cancelPendingWithoutReclaim(NOW, entitlementFor)).toBe(0);
  });
});
