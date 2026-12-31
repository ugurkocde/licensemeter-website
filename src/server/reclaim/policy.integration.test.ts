import { encryptSecret } from "~/server/crypto";
import { chatWebhookAad } from "~/server/chat/delivery";
import { eq } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AD_SYNCED_GROUP } from "~/lib/reclaimPolicy";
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

const notice = vi.fn(async (..._args: unknown[]) => undefined);
const postWebhook = vi.fn(async (..._args: unknown[]) => ({ ok: true }));
vi.mock("~/server/workspaceEmail", () => ({
  sendReclaimRequestNotice: (...args: unknown[]) => notice(...args),
}));
vi.mock("~/server/chat/postWebhook", () => ({
  postChatWebhook: (...args: unknown[]) => postWebhook(...args),
}));

const { runReclaimPolicy } = await import("./policyRuns");
const { approveReclaimRequest } = await import("./requests");
const { policyConfig, hasCurrentDryRun } = await import("./policy");
const run = () => ({ syncRunId: crypto.randomUUID(), directoryFresh: true });

beforeEach(async () => {
  notice.mockClear();
  postWebhook.mockClear();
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
    email: "owner@example.test",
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
      await database.insert(schema.chatIntegrations).values({
        tenantId: workspace.id,
        provider: "slack",
        urlHint: "hooks.slack.com/…",
        webhookUrlEnc: encryptSecret(
          "https://hooks.slack.com/services/example/example/secret",
          chatWebhookAad(workspace.id, "slack"),
        ),
      });
      await runReclaimPolicy(workspace.id, policyId, { actorOid });
      await database.update(schema.reclaimPolicies).set({ mode: "request" });
      await database.update(schema.reclaimConnections).set({ approvalMode });
      const filed = await runReclaimPolicy(workspace.id, policyId, run());
      expect(filed).toMatchObject({ outcome: "requested", readyUsers: 1 });
      expect(notice).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ id: workspace.id }),
        expect.objectContaining({
          id: filed?.batchId,
          requesterEmail:
            approvalMode === "two_person" ? "owner@example.test" : "",
          monthly: "5\u00a0€",
        }),
      );
      expect(postWebhook).toHaveBeenCalledOnce();
      expect(await database.query.chatDeliveries.findFirst()).toMatchObject({
        status: "delivered",
        eventType: "reclaim",
      });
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

  it("rechecks report coverage before filing and avoids group lookups while coverage is stale", async () => {
    await database
      .update(schema.reclaimPolicies)
      .set({ mode: "request", excludedGroupIds: [userId] });
    getExcludedGroupMembers.mockImplementationOnce(async () => {
      await database
        .update(schema.tenants)
        .set({ usageReportUnavailable: true })
        .where(eq(schema.tenants.id, workspace.id));
      return { users: new Set<string>() };
    });
    for (const trigger of [run(), run()]) {
      expect(
        await runReclaimPolicy(workspace.id, policyId, trigger),
      ).toMatchObject({
        outcome: "skipped",
        reasonCode: "usage_report_unavailable",
      });
    }
    expect(getExcludedGroupMembers).toHaveBeenCalledOnce();
    expect(await database.query.reclaimBatches.findMany()).toEqual([]);
    expect(notice).not.toHaveBeenCalled();
  });

  it.each(["inactive_90d", "never_active"] as const)(
    "keeps carried %s findings out of nightly requests without blocking fresh users",
    async (rule) => {
      const tenantId = workspace.id;
      await database.update(schema.reclaimPolicies).set({ rule });
      await database.update(schema.findings).set({ rule });
      await runReclaimPolicy(tenantId, policyId, { actorOid });
      await database.update(schema.reclaimPolicies).set({ mode: "request" });
      await database
        .update(schema.tenants)
        .set({ copilotReportUnavailable: true });
      await database.update(schema.findings).set({
        status: "acknowledged",
        detail: { carriedForward: true },
      });
      expect(await runReclaimPolicy(tenantId, policyId, run())).toMatchObject({
        outcome: "skipped",
        reasonCode: "copilot_report_unavailable",
      });
      expect(await database.query.reclaimActions.findMany()).toEqual([]);
      const other = crypto.randomUUID();
      await database.insert(schema.tenantUsers).values({
        tenantId,
        graphId: other,
        upn: "other@example.test",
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
        graphUserId: other,
        rule,
        skuId: sku,
        title: "Current finding",
        dedupeKey: other,
        monthlyImpactCents: 500,
      });
      expect(await runReclaimPolicy(tenantId, policyId, run())).toMatchObject({
        outcome: "requested",
        readyUsers: 1,
        matchedUsers: 1,
        seats: 1,
      });
      expect(await database.query.reclaimActions.findMany()).toMatchObject([
        { graphUserId: other },
      ]);
    },
  );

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

  it("skips AD-synced accounts without asking Microsoft Graph about the built-in group", async () => {
    await database
      .update(schema.reclaimPolicies)
      .set({ excludedGroupIds: [AD_SYNCED_GROUP] });
    expect(await runReclaimPolicy(workspace.id, policyId, run())).toMatchObject(
      { outcome: "dry_run", matchedUsers: 1 },
    );
    await database.update(schema.tenantUsers).set({
      workloadActivity: {
        exchange: null,
        oneDrive: null,
        sharePoint: null,
        teams: null,
        copilot: null,
        onPremisesSynced: true,
      },
    });
    expect(await runReclaimPolicy(workspace.id, policyId, run())).toMatchObject(
      { outcome: "dry_run", matchedUsers: 0 },
    );
    expect(getExcludedGroupMembers).not.toHaveBeenCalled();

    // A real group next to it is still checked, on its own, and fails closed.
    await database
      .update(schema.reclaimPolicies)
      .set({ excludedGroupIds: [directoryId, AD_SYNCED_GROUP] });
    getExcludedGroupMembers.mockResolvedValueOnce({ users: new Set() });
    expect(await runReclaimPolicy(workspace.id, policyId, run())).toMatchObject(
      { outcome: "dry_run", matchedUsers: 0 },
    );
    expect(getExcludedGroupMembers).toHaveBeenCalledExactlyOnceWith(
      [directoryId],
      expect.any(Number),
    );
    expect(await runReclaimPolicy(workspace.id, policyId, run())).toMatchObject(
      { reasonCode: "group_exclusions_unavailable" },
    );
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
