import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AccessContext } from "~/server/access";
import * as schema from "~/server/db/schema";
import { entitlementOf } from "~/server/entitlement";
import { freshDb, seedTenant, type TestDb } from "~/server/mcp/testHarness";

let currentDb: TestDb;
let tenant: schema.TenantRow;
let member: {
  role: "viewer" | "admin" | "owner";
  isDemo: boolean;
  plan: "free" | "pro";
};

vi.mock("~/env", () => ({
  env: {
    NODE_ENV: "test",
    AUTH_SECRET: "test-secret-0123456789abcdef0123456789abcdef",
  },
  byoConnectorEnabled: () => true,
  reverseTrialEnabled: () => false,
  siteUrl: () => "https://licensemeter.test",
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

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

vi.mock("~/server/exchangeRates", () => ({
  fetchEcbReferenceRates: vi.fn(() =>
    Promise.resolve({ asOf: "2026-12-04", perEur: { EUR: 1 } }),
  ),
}));

const RANK = { viewer: 0, admin: 1, owner: 2 } as const;

vi.mock("~/server/access", () => ({
  apiAccess: async (minRole: keyof typeof RANK) => {
    if (RANK[member.role] < RANK[minRole]) return null;
    const t = { ...tenant, isDemo: member.isDemo };
    const entitlement = entitlementOf({
      tenant: t,
      record:
        member.plan === "pro"
          ? {
              plan: "pro",
              source: "polar",
              status: "active",
              trialEnd: null,
              currentPeriodEnd: new Date("2027-12-04T00:00:00Z"),
              cancelAtPeriodEnd: false,
            }
          : null,
      covered: true,
      trial: null,
      billingEnabled: true,
      now: new Date("2026-12-04T12:00:00Z"),
    });
    return {
      user: { oid: "user_1", tid: "", upn: "a@northwind.example", name: "A" },
      tenant: t,
      membership: {
        id: "m1",
        role: member.role,
        email: "a@northwind.example",
      },
      entitlement,
      workspaces: [],
    } as unknown as AccessContext;
  },
}));

const { setRightSizeUnusedFeatures } = await import("~/server/actions");

const M365_E5 = "06ebc4ee-1bb5-47dd-8120-11324bc54e06";
const M365_E3 = "05e9a617-0261-4cee-bb44-138d3ef5d965";

beforeEach(async () => {
  currentDb = await freshDb();
  tenant = await seedTenant(currentDb, 1, { activitySignal: "full" });
  member = { role: "admin", isDemo: false, plan: "pro" };
});

describe("setRightSizeUnusedFeatures", () => {
  it("saves valid groups on Pro, audits the change, and refreshes E5 usage findings", async () => {
    const now = new Date();
    const oldCreated = new Date(now.getTime() - 240 * 86_400_000);
    const activeAt = new Date(now.getTime() - 2 * 86_400_000);
    await currentDb.insert(schema.tenantSkus).values([
      {
        tenantId: tenant.id,
        skuId: M365_E5,
        skuPartNumber: "SPE_E5",
        displayName: "Microsoft 365 E5",
        prepaidEnabled: 5,
        consumedUnits: 1,
        updatedAt: now,
      },
      {
        tenantId: tenant.id,
        skuId: M365_E3,
        skuPartNumber: "SPE_E3",
        displayName: "Microsoft 365 E3",
        prepaidEnabled: 10,
        consumedUnits: 8,
        updatedAt: now,
      },
    ]);
    await currentDb.insert(schema.priceBook).values([
      {
        tenantId: tenant.id,
        skuId: M365_E5,
        monthlyPriceCents: 5700,
        source: "custom",
      },
      {
        tenantId: tenant.id,
        skuId: M365_E3,
        monthlyPriceCents: 3600,
        source: "custom",
      },
    ]);
    await currentDb.insert(schema.tenantUsers).values({
      tenantId: tenant.id,
      graphId: "u-e5",
      upn: "e5user@northwind.example",
      displayName: "E5 User",
      accountEnabled: true,
      userType: "Member",
      createdDateTime: oldCreated,
      lastActivity: activeAt,
      licenses: [
        {
          skuId: M365_E5,
          assignedByGroup: null,
          disabledPlans: [],
          state: "Active",
        },
      ],
      syncedAt: now,
    });

    const result = await setRightSizeUnusedFeatures([
      "teams_phone",
      "power_bi_pro",
      "advanced_security",
      "advanced_compliance",
      "e5_productivity",
    ]);
    expect(result).toEqual({ ok: true });

    const updatedTenant = await currentDb.query.tenants.findFirst({
      where: eq(schema.tenants.id, tenant.id),
    });
    expect(updatedTenant?.rightSizeUnusedFeatures).toEqual([
      "teams_phone",
      "power_bi_pro",
      "advanced_security",
      "advanced_compliance",
      "e5_productivity",
    ]);

    const [audit] = await currentDb.query.auditLog.findMany();
    expect(audit).toMatchObject({
      action: "right_size_statement_changed",
    });

    const openFindings = await currentDb.query.findings.findMany({
      where: eq(schema.findings.tenantId, tenant.id),
    });
    const rs = openFindings.find((f) => f.rule === "right_size");
    expect(rs).toBeDefined();
    expect(rs?.monthlyImpactCents).toBe(2100);
    expect(rs?.detail.tier).toBe("usage");
  });

  it("refuses viewers, Free workspaces, demo workspaces, and invalid group keys", async () => {
    member = { role: "viewer", isDemo: false, plan: "pro" };
    expect((await setRightSizeUnusedFeatures(["teams_phone"])).ok).toBe(false);

    member = { role: "admin", isDemo: false, plan: "free" };
    expect((await setRightSizeUnusedFeatures(["teams_phone"])).ok).toBe(false);

    member = { role: "admin", isDemo: true, plan: "pro" };
    expect((await setRightSizeUnusedFeatures(["teams_phone"])).ok).toBe(false);

    member = { role: "admin", isDemo: false, plan: "pro" };
    expect((await setRightSizeUnusedFeatures(["not_a_real_group"])).ok).toBe(
      false,
    );
    expect((await setRightSizeUnusedFeatures("not-an-array")).ok).toBe(false);

    const stored = await currentDb.query.tenants.findFirst({
      where: eq(schema.tenants.id, tenant.id),
    });
    expect(stored?.rightSizeUnusedFeatures).toEqual([]);
  });
});
