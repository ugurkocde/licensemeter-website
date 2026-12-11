import { eq } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AccessContext } from "~/server/access";
import * as schema from "~/server/db/schema";
import { entitlementOf } from "~/server/entitlement";
import { freshDb, seedTenant, type TestDb } from "~/server/mcp/testHarness";
import type { GraphClient } from "~/server/graph/types";

let database: TestDb;
let workspace: schema.TenantRow;
let policyId: string;
let billingEnabled: boolean;
const getExcludedGroupMembers =
  vi.fn<NonNullable<GraphClient["getExcludedGroupMembers"]>>();
const actorOid = "00000000-0000-4000-8000-000000000001";
const directoryId = "00000000-0000-4000-8000-000000000002";
const userId = "00000000-0000-4000-8000-000000000003";
const sku = "00000000-0000-4000-8000-000000000004";

vi.mock("~/server/db", () => ({
  db: new Proxy(
    {},
    {
      get: (_target, key) => {
        const value: unknown = Reflect.get(database, key);
        return typeof value === "function"
          ? (value as (...args: unknown[]) => unknown).bind(database)
          : value;
      },
    },
  ),
}));
vi.mock("~/server/entitlementStore", () => ({
  loadEntitlement: (tenant: schema.TenantRow) =>
    Promise.resolve(
      entitlementOf({
        tenant,
        billingEnabled,
        record: null,
        covered: true,
        now: new Date(),
      }),
    ),
}));
vi.mock("~/server/graph/msConnection", () => ({
  msGraphClientForTenant: () => Promise.resolve({ getExcludedGroupMembers }),
}));

const { runReclaimPolicy } = await import("./policyRuns");
const { approveReclaimRequest } = await import("./requests");
const { policyConfig, hasCurrentDryRun } = await import("./policy");
const run = () => ({ syncRunId: crypto.randomUUID(), directoryFresh: true });

beforeEach(async () => {
  database = await freshDb();
  billingEnabled = false;
  getExcludedGroupMembers
    .mockReset()
    .mockRejectedValue(new Error("Group read failed"));
  workspace = await seedTenant(database, 1, { tid: directoryId });
  const tenantId = workspace.id;
  await database.insert(schema.reclaimConnections).values({
    tenantId,
    mode: "managed",
    tid: directoryId,
    consentedAt: new Date(),
  });
  await database.insert(schema.memberships).values({
    tenantId,
    oid: actorOid,
    email: "",
    role: "owner",
  });
  await database.insert(schema.tenantUsers).values({
    tenantId,
    graphId: userId,
    upn: "",
    licenses: [
      {
        skuId: sku,
        assignedByGroup: null,
        disabledPlans: [],
        state: "Active",
      },
    ],
  });
  await database.insert(schema.findings).values({
    tenantId,
    graphUserId: userId,
    rule: "inactive_90d",
    skuId: sku,
    title: "",
    dedupeKey: userId,
    monthlyImpactCents: 500,
  });
  const [policy] = await database
    .insert(schema.reclaimPolicies)
    .values({
      tenantId,
      rule: "inactive_90d",
      maxUsers: 5,
      createdByOid: actorOid,
      updatedByOid: actorOid,
    })
    .returning();
  policyId = policy!.id;
});

describe("reclaim policy runs", () => {
  it("writes a capped, IDs-only preview and deduplicates one sync", async () => {
    const trigger = run();
    const preview = await runReclaimPolicy(workspace.id, policyId, trigger);
    expect(preview).toMatchObject({
      outcome: "dry_run",
      matchedUsers: 1,
      readyUsers: 1,
      seats: 1,
      monthlyCents: 500,
      preview: [
        {
          graphUserId: userId,
          skuIds: [sku],
          findingIds: [expect.any(String)],
        },
      ],
    });
    expect(Object.keys(preview!.preview[0]!).sort()).toEqual([
      "findingIds",
      "graphUserId",
      "skuIds",
    ]);
    expect(
      await runReclaimPolicy(workspace.id, policyId, trigger),
    ).toBeUndefined();
    expect(await database.query.reclaimBatches.findMany()).toEqual([]);
  });

  it.each(["two_person", "single_admin"] as const)(
    "queues a %s request and blocks a second batch",
    async (approvalMode) => {
      await runReclaimPolicy(workspace.id, policyId, { actorOid });
      await database.update(schema.reclaimPolicies).set({ mode: "request" });
      await database.update(schema.reclaimConnections).set({ approvalMode });
      const filed = await runReclaimPolicy(workspace.id, policyId, run());
      expect(filed).toMatchObject({ outcome: "requested", readyUsers: 1 });
      const batch = await database.query.reclaimBatches.findFirst();
      expect(batch).toMatchObject({
        policyId,
        status: "pending_approval",
        requestedByOid: actorOid,
        approvalMode,
      });
      expect(await database.query.reclaimActions.findFirst()).toMatchObject({
        graphUserId: userId,
      });
      expect(
        (await database.query.reclaimActions.findFirst())!.licenses[0],
      ).not.toHaveProperty("name");
      const ctx = {
        tenant: workspace,
        user: { oid: actorOid },
      } as AccessContext;
      expect(await approveReclaimRequest(ctx, batch!.id)).toMatchObject({
        ok: false,
      });
      expect(
        await runReclaimPolicy(workspace.id, policyId, run()),
      ).toMatchObject({
        outcome: "skipped",
        reasonCode: "batch_open",
      });
      if (approvalMode === "single_admin")
        expect(await approveReclaimRequest(ctx, batch!.id, 1)).toMatchObject({
          ok: true,
        });
    },
  );

  it("skips Free and demo workspaces", async () => {
    billingEnabled = true;
    expect(await runReclaimPolicy(workspace.id, policyId, run())).toMatchObject(
      { reasonCode: "feature_off" },
    );
    await database
      .update(schema.tenants)
      .set({ isDemo: true })
      .where(eq(schema.tenants.id, workspace.id));
    expect(await runReclaimPolicy(workspace.id, policyId, run())).toMatchObject(
      { reasonCode: "demo" },
    );
    expect(await database.query.reclaimBatches.findMany()).toEqual([]);
  });

  it("fails closed when any excluded group cannot be checked", async () => {
    await database
      .update(schema.reclaimPolicies)
      .set({ excludedGroupIds: [userId] });
    expect(await runReclaimPolicy(workspace.id, policyId, run())).toMatchObject(
      {
        outcome: "skipped",
        reasonCode: "group_exclusions_unavailable",
      },
    );
  });

  it("only evaluates group exclusions after every group is read", async () => {
    await database
      .update(schema.reclaimPolicies)
      .set({ excludedGroupIds: [userId] });
    getExcludedGroupMembers
      .mockResolvedValueOnce({ reason: "group_scope_missing" })
      .mockResolvedValueOnce({ reason: "group_member_limit" })
      .mockResolvedValueOnce({ users: new Set([userId]) });
    expect(await runReclaimPolicy(workspace.id, policyId, run())).toMatchObject(
      {
        outcome: "skipped",
        reasonCode: "group_scope_missing",
      },
    );
    expect(await runReclaimPolicy(workspace.id, policyId, run())).toMatchObject(
      {
        outcome: "skipped",
        reasonCode: "group_member_limit",
      },
    );
    expect(await runReclaimPolicy(workspace.id, policyId, run())).toMatchObject(
      {
        outcome: "dry_run",
        matchedUsers: 0,
        preview: [],
      },
    );
    expect(await database.query.reclaimBatches.findMany()).toEqual([]);
  });
});

it("validates the policy limits, rule and ID lists", () => {
  const valid = {
    enabled: true,
    rule: "inactive_90d",
    maxUsers: 50,
    skuIds: [sku, sku],
    excludedUserIds: [],
    excludedGroupIds: [],
  };
  expect(policyConfig.parse(valid).skuIds).toEqual([sku]);
  expect(policyConfig.safeParse({ ...valid, maxUsers: 51 }).success).toBe(
    false,
  );
  expect(policyConfig.safeParse({ ...valid, rule: "shelfware" }).success).toBe(
    false,
  );
  expect(
    policyConfig.safeParse({ ...valid, excludedGroupIds: ["invalid"] }).success,
  ).toBe(false);
  const updatedAt = new Date();
  expect(hasCurrentDryRun({ updatedAt, lastDryRunAt: updatedAt })).toBe(false);
});

it("limits new reclaim columns to IDs and operational data", () => {
  for (const table of [
    schema.reclaimPolicies,
    schema.reclaimPolicyRuns,
    schema.reclaimBatches,
    schema.reclaimActions,
    schema.licenseAssigningGroups,
  ]) {
    for (const column of getTableConfig(table).columns) {
      expect(column.name).not.toMatch(/upn|email|mail|name|display/i);
    }
  }
});
