import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AccessContext } from "~/server/access";
import * as schema from "~/server/db/schema";
import { entitlementOf } from "~/server/entitlement";
import { freshDb, seedTenant, type TestDb } from "~/server/mcp/testHarness";

/**
 * Reclaim requests and decisions against a real database: what a request
 * contains, who may approve it, and that nothing here touches Microsoft.
 * Only the access layer and the notification email are fixtures.
 */

const TID = "11111111-2222-3333-4444-555555555555";
const E3 = "05e9a617-0261-4cee-bb44-138d3ef5d965";
const E5 = "06ebc4ee-1bb5-47dd-8120-11324bc54e06";
const GROUP = "a1b2c3d4-0000-4000-8000-00000000abcd";

let currentDb: TestDb;
let tenant: schema.TenantRow;
let member: {
  oid: string;
  role: "viewer" | "admin" | "owner";
  isDemo: boolean;
  plan: "free" | "pro";
};

vi.mock("~/env", () => ({
  env: { NODE_ENV: "test", AUTH_SECRET: "test-secret-test-secret-test-secret" },
  byoConnectorEnabled: () => true,
  appBaseUrl: () => "https://licensemeter.test",
  siteUrl: () => "https://licensemeter.test",
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({
  after: (fn: () => unknown) => void fn(),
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
// Removal itself is covered in execute.integration.test.ts.
vi.mock("~/server/reclaim/execute", () => ({
  runReclaimBatch: () =>
    Promise.resolve({ removed: 0, skipped: 0, failed: 0, remaining: 0 }),
}));
vi.mock("~/server/rateLimit", () => ({
  rateLimitDurable: () => Promise.resolve(true),
}));
const noticeMock = vi.fn((..._args: unknown[]) => Promise.resolve());
vi.mock("~/server/workspaceEmail", () => ({
  sendReclaimRequestNotice: (...args: unknown[]) => noticeMock(...args),
}));

const RANK = { viewer: 0, admin: 1, owner: 2 } as const;
const context = () =>
  ({
    user: {
      oid: member.oid,
      tid: TID,
      upn: `${member.oid}@contoso.test`,
      name: member.oid.toUpperCase(),
      isDemo: member.isDemo,
    },
    tenant: { ...tenant, isDemo: member.isDemo },
    membership: {
      id: "m1",
      role: member.role,
      email: `${member.oid}@contoso.test`,
    },
    workspaces: [],
    entitlement: entitlementOf({
      tenant: { isDemo: false },
      record:
        member.plan === "pro"
          ? {
              plan: "pro",
              source: "polar",
              status: "active",
              trialEnd: null,
              currentPeriodEnd: new Date(Date.now() + 86_400_000),
              cancelAtPeriodEnd: false,
            }
          : null,
      covered: true,
      billingEnabled: true,
      now: new Date(),
    }),
  }) as unknown as AccessContext;

vi.mock("~/server/access", () => ({
  apiAccess: async (minRole: keyof typeof RANK) =>
    RANK[member.role] >= RANK[minRole] ? context() : null,
  apiFeatureAccess: async (feature: "reclaim", minRole: keyof typeof RANK) => {
    if (RANK[member.role] < RANK[minRole])
      return { ctx: null, denied: "unauthorized" };
    const ctx = context();
    if (!ctx.entitlement.features[feature])
      return { ctx: null, denied: "featureRequired", feature, plan: "pro" };
    return { ctx, denied: null };
  },
}));

const { approveReclaim, closeReclaim, disconnectReclaim, requestReclaim } =
  await import("~/app/app/(dash)/reclaim/actions");
const { loadReclaimPlan, loadSkuNames } =
  await import("~/server/reclaim/requests");

const license = (skuId: string, group?: string) => ({
  skuId,
  assignedByGroup: group ?? null,
  assignedVia: [group ?? null],
  disabledPlans: [],
  state: "Active",
});

const seedUser = async (
  graphId: string,
  licenses: ReturnType<typeof license>[],
  rule: "inactive_90d" | "never_active" | "shelfware" = "inactive_90d",
) => {
  await currentDb.insert(schema.tenantUsers).values({
    tenantId: tenant.id,
    graphId,
    upn: `${graphId}@contoso.test`,
    displayName: graphId.toUpperCase(),
    licenses,
  });
  const [f] = await currentDb
    .insert(schema.findings)
    .values({
      tenantId: tenant.id,
      dedupeKey: `${rule}|${graphId}`,
      rule,
      graphUserId: rule === "shelfware" ? null : graphId,
      title: graphId,
      detail: {
        upn: `${graphId}@contoso.test`,
        licenses: licenses.map((l) => ({
          skuId: l.skuId,
          monthlyPriceCents: l.skuId === E5 ? 5700 : 3600,
        })),
      },
      monthlyImpactCents: 3600,
    })
    .returning();
  return f!.id;
};

const form = (ids: string[], extra: Record<string, string> = {}) => {
  const data = new FormData();
  for (const id of ids) data.append("id", id);
  for (const [k, v] of Object.entries(extra)) data.set(k, v);
  return data;
};

const setMode = (approvalMode: "two_person" | "single_admin") =>
  currentDb
    .update(schema.reclaimConnections)
    .set({ approvalMode })
    .where(eq(schema.reclaimConnections.tenantId, tenant.id));

const audits = async () =>
  (await currentDb.query.auditLog.findMany()).map((a) => a.action);

beforeEach(async () => {
  currentDb = await freshDb();
  tenant = await seedTenant(currentDb, 1, { tid: TID });
  await currentDb.insert(schema.reclaimConnections).values({
    tenantId: tenant.id,
    mode: "managed",
    tid: TID,
    consentedAt: new Date(),
  });
  member = { oid: "alice", role: "admin", isDemo: false, plan: "pro" };
  noticeMock.mockClear();
});

describe("requestReclaim", () => {
  it("files the direct licenses for approval and tells the other admins", async () => {
    const f1 = await seedUser("u1", [license(E3), license(E5, GROUP)]);
    const f2 = await seedUser("u2", [license(E3, GROUP)]);
    const res = await requestReclaim(form([f1, f2]));
    expect(res.ok).toBe(true);
    const [batch] = await currentDb.query.reclaimBatches.findMany();
    expect(batch).toMatchObject({
      status: "pending_approval",
      approvalMode: "two_person",
      requestedByOid: "alice",
      seats: 1,
      monthlyCents: 3600,
      decidedByOid: null,
    });
    const actions = await currentDb.query.reclaimActions.findMany();
    // The group-only user is not part of the request.
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({
      graphUserId: "u1",
      findingId: f1,
      status: "queued",
      licenses: [{ skuId: E3, monthlyCents: 3600 }],
    });
    // Only the object id is stored, never a name or address.
    expect(Object.keys(actions[0]!)).not.toEqual(
      expect.arrayContaining(["upn", "displayName"]),
    );
    expect(JSON.stringify(actions[0])).not.toContain("@contoso.test");
    expect(noticeMock).toHaveBeenCalledTimes(1);
    expect(noticeMock.mock.calls[0]![1]).toMatchObject({
      requesterEmail: "alice@contoso.test",
      users: 1,
      seats: 1,
    });
    expect(await audits()).toEqual(["reclaim_requested"]);
  });

  it("names a license the static catalog does not know from the workspace's subscriptions", async () => {
    // Not in the SKU catalog: only the synced part number tells what it is.
    const FUTURE_E9 = "88888888-8888-4888-8888-888888888888";
    await currentDb.insert(schema.tenantSkus).values({
      tenantId: tenant.id,
      skuId: FUTURE_E9,
      skuPartNumber: "FUTURE_SUITE_E9",
      displayName: "Future Suite E9",
    });
    const f1 = await seedUser("u1", [license(FUTURE_E9)]);
    const plan = await loadReclaimPlan(tenant, [f1]);
    expect(plan.candidates[0]!.reclaimable[0]!.name).toBe("Future Suite E9");
    expect((await requestReclaim(form([f1]))).ok).toBe(true);
    const [action] = await currentDb.query.reclaimActions.findMany();
    expect(action!.licenses[0]).not.toHaveProperty("name");

    // An older removal stored the raw id as its name: it is named when shown.
    const skuName = await loadSkuNames(tenant.id);
    expect(skuName(FUTURE_E9, FUTURE_E9)).toBe("Future Suite E9");
    // Nothing known anywhere: the stored name is kept, never blanked.
    const unknown = "99999999-9999-4999-8999-999999999999";
    expect(skuName(unknown, "Old stored name")).toBe("Old stored name");
    expect(skuName(unknown)).toBe(unknown);
  });

  it("refuses when nothing selected can be reclaimed", async () => {
    const f = await seedUser("u1", [license(E3, GROUP)]);
    const shelf = await seedUser("u2", [license(E3)], "shelfware");
    const res = await requestReclaim(form([f, shelf]));
    expect(res.ok).toBe(false);
    expect(await currentDb.query.reclaimBatches.findMany()).toEqual([]);
  });

  it("keeps a user in one open request at a time", async () => {
    const f = await seedUser("u1", [license(E3)]);
    expect((await requestReclaim(form([f]))).ok).toBe(true);
    expect((await requestReclaim(form([f]))).ok).toBe(false);
    expect(await currentDb.query.reclaimActions.findMany()).toHaveLength(1);
  });

  it("ignores findings of another workspace", async () => {
    const other = await seedTenant(currentDb, 2, { tid: "other" });
    const [f] = await currentDb
      .insert(schema.findings)
      .values({
        tenantId: other.id,
        dedupeKey: "x",
        rule: "inactive_90d",
        graphUserId: "u1",
        title: "x",
        detail: { licenses: [{ skuId: E3, monthlyPriceCents: 3600 }] },
      })
      .returning();
    expect((await requestReclaim(form([f!.id]))).ok).toBe(false);
  });

  it("asks for the typed count under one-admin approval and approves at once", async () => {
    await setMode("single_admin");
    const f = await seedUser("u1", [license(E3)]);
    expect((await requestReclaim(form([f], { confirmSeats: "2" }))).ok).toBe(
      false,
    );
    expect(await currentDb.query.reclaimBatches.findMany()).toEqual([]);
    expect((await requestReclaim(form([f], { confirmSeats: "1" }))).ok).toBe(
      true,
    );
    const [batch] = await currentDb.query.reclaimBatches.findMany();
    expect(batch).toMatchObject({
      status: "approved",
      approvalMode: "single_admin",
      decidedByOid: "alice",
    });
    expect(noticeMock).not.toHaveBeenCalled();
    expect(await audits()).toEqual(["reclaim_requested", "reclaim_approved"]);
  });

  it("is for admins on a plan with reclaim and a connected app, outside the demo", async () => {
    const f = await seedUser("u1", [license(E3)]);
    member.role = "viewer";
    expect((await requestReclaim(form([f]))).ok).toBe(false);
    member = { oid: "alice", role: "admin", isDemo: false, plan: "free" };
    expect((await requestReclaim(form([f]))).ok).toBe(false);
    member = { oid: "alice", role: "admin", isDemo: true, plan: "pro" };
    expect((await requestReclaim(form([f]))).ok).toBe(false);
    member = { oid: "alice", role: "admin", isDemo: false, plan: "pro" };
    await currentDb
      .update(schema.reclaimConnections)
      .set({ consentedAt: null });
    expect((await requestReclaim(form([f]))).ok).toBe(false);
    expect(await currentDb.query.reclaimBatches.findMany()).toEqual([]);
  });
});

describe("decisions", () => {
  const file = async () => {
    const f = await seedUser("u1", [license(E3)]);
    const res = await requestReclaim(form([f]));
    if (!res.ok) throw new Error(res.error);
    return res.batchId;
  };

  it("needs a different admin or owner to approve", async () => {
    const id = await file();
    expect((await approveReclaim(id)).ok).toBe(false);
    member = { oid: "bob", role: "viewer", isDemo: false, plan: "pro" };
    expect((await approveReclaim(id)).ok).toBe(false);
    member.role = "admin";
    expect(await approveReclaim(id)).toEqual({ ok: true });
    const [batch] = await currentDb.query.reclaimBatches.findMany();
    expect(batch).toMatchObject({ status: "approved", decidedByOid: "bob" });
    // A second click changes nothing.
    expect((await approveReclaim(id)).ok).toBe(false);
  });

  it("refuses a self-approval in the database too", async () => {
    const id = await file();
    await expect(
      currentDb
        .update(schema.reclaimBatches)
        .set({ status: "approved", decidedByOid: "alice" })
        .where(eq(schema.reclaimBatches.id, id)),
    ).rejects.toThrow();
  });

  it("lets the requester cancel and another admin reject, also after a downgrade", async () => {
    const id = await file();
    expect(await closeReclaim(id)).toEqual({ ok: true });
    let [batch] = await currentDb.query.reclaimBatches.findMany();
    expect(batch?.status).toBe("cancelled");
    const [action] = await currentDb.query.reclaimActions.findMany();
    expect(action?.status).toBe("cancelled");

    const f = await seedUser("u2", [license(E3)]);
    const again = await requestReclaim(form([f]));
    if (!again.ok) throw new Error(again.error);
    member = { oid: "bob", role: "admin", isDemo: false, plan: "free" };
    expect(await closeReclaim(again.batchId)).toEqual({
      ok: true,
    });
    batch = await currentDb.query.reclaimBatches.findFirst({
      where: eq(schema.reclaimBatches.id, again.batchId),
    });
    expect(batch).toMatchObject({ status: "rejected", decidedByOid: "bob" });
    expect(await audits()).toContain("reclaim_rejected");
  });

  it("cannot approve a closed request", async () => {
    const id = await file();
    await closeReclaim(id);
    member = { oid: "bob", role: "owner", isDemo: false, plan: "pro" };
    expect((await approveReclaim(id)).ok).toBe(false);
  });

  it("lets an approved request that has not run be stopped, also after a downgrade", async () => {
    await setMode("single_admin");
    const f = await seedUser("u1", [license(E3)]);
    const res = await requestReclaim(form([f], { confirmSeats: "1" }));
    if (!res.ok) throw new Error(res.error);
    member = { oid: "alice", role: "admin", isDemo: false, plan: "free" };
    const closed = await closeReclaim(res.batchId);
    expect(closed).toEqual({ ok: true });
    const [action] = await currentDb.query.reclaimActions.findMany();
    expect(action?.status).toBe("cancelled");
    // The user can be requested again.
    member.plan = "pro";
    expect((await requestReclaim(form([f], { confirmSeats: "1" }))).ok).toBe(
      true,
    );
  });

  it("cancels open requests when reclaim is disconnected", async () => {
    const id = await file();
    expect(await disconnectReclaim()).toEqual({ ok: true });
    const batch = await currentDb.query.reclaimBatches.findFirst({
      where: eq(schema.reclaimBatches.id, id),
    });
    // A system cancellation names no decider.
    expect(batch).toMatchObject({ status: "cancelled", decidedByOid: null });
  });

  it("refuses to approve a request past its time to live", async () => {
    const id = await file();
    await currentDb
      .update(schema.reclaimBatches)
      .set({ createdAt: new Date(Date.now() - 15 * 86_400_000) })
      .where(eq(schema.reclaimBatches.id, id));
    member = { oid: "bob", role: "admin", isDemo: false, plan: "pro" };
    const res = await approveReclaim(id);
    expect(res.ok).toBe(false);
  });

  it("refuses requests of another workspace, viewers and the demo", async () => {
    const id = await file();
    member = { oid: "bob", role: "viewer", isDemo: false, plan: "pro" };
    expect((await closeReclaim(id)).ok).toBe(false);
    member = { oid: "bob", role: "admin", isDemo: true, plan: "pro" };
    expect((await closeReclaim(id)).ok).toBe(false);
    expect((await approveReclaim(id)).ok).toBe(false);
    // Bob is an admin of another workspace.
    tenant = await seedTenant(currentDb, 2, { tid: "other-tid" });
    member = { oid: "bob", role: "admin", isDemo: false, plan: "pro" };
    expect((await closeReclaim(id)).ok).toBe(false);
    expect((await approveReclaim(id)).ok).toBe(false);
    const [batch] = await currentDb.query.reclaimBatches.findMany();
    expect(batch?.status).toBe("pending_approval");
  });

  it("refuses a request whose connection was replaced or removed meanwhile", async () => {
    const f = await seedUser("u1", [license(E3)]);
    // Disconnect and reconnect between the gate and the save: a new id.
    const original = (await currentDb.query.reclaimConnections.findFirst())!;
    const { createReclaimRequest } = await import("./requests");
    await currentDb.delete(schema.reclaimConnections);
    await currentDb.insert(schema.reclaimConnections).values({
      tenantId: tenant.id,
      mode: "managed",
      tid: TID,
      consentedAt: new Date(),
    });
    const ctx = {
      user: { oid: "alice", upn: "alice@contoso.test", name: "A" },
      tenant,
      membership: { email: "alice@contoso.test" },
    } as unknown as AccessContext;
    const res = await createReclaimRequest(ctx, original, {
      findingIds: [f],
      confirmSeats: null,
    });
    expect(res.ok).toBe(false);
    expect(await currentDb.query.reclaimBatches.findMany()).toEqual([]);
  });
});
