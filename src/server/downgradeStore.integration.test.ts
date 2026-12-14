import { beforeEach, describe, expect, it, vi } from "vitest";

import * as schema from "~/server/db/schema";
import { freshDb, seedTenant, type TestDb } from "~/server/mcp/testHarness";

/**
 * What a workspace has set up, read from a real database: only live share
 * links and tokens, only confirmed finance recipients, and open reclaim
 * requests split into waiting and approved.
 */

let currentDb: TestDb;

vi.mock("~/env", () => ({ env: { NODE_ENV: "test" } }));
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

const { loadDowngradeSetup } = await import("./downgradeStore");

const NOW = new Date("2026-12-01T05:00:00Z");
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW.getTime() + days * DAY);
let tenant: schema.TenantRow;

beforeEach(async () => {
  currentDb = await freshDb();
  tenant = await seedTenant(currentDb, 1, { tid: "tid-1" });
});

describe("loadDowngradeSetup", () => {
  it("reports nothing for a workspace that set nothing up", async () => {
    expect(await loadDowngradeSetup(tenant, NOW)).toEqual({
      currency: tenant.currency,
      reclaimConnected: false,
      reclaimPending: 0,
      reclaimApproved: 0,
      reclaimUndoable: 0,
      reclaimPolicies: 0,
      realizedMonthlyCents: 0,
      shareLinks: 0,
      snapshotLinks: 0,
      financeRecipients: 0,
      chatIntegrations: 0,
      brandingSet: false,
      mcpTokens: 0,
      meteringConnected: false,
    });
  });

  it("counts only what still works or waits", async () => {
    const id = tenant.id;
    await currentDb.insert(schema.reclaimConnections).values({
      tenantId: id,
      mode: "managed",
      tid: "tid-1",
      consentedAt: NOW,
    });
    await currentDb
      .insert(schema.meteringConnections)
      .values({ tenantId: id, tid: "tid-1" });
    const batch = (
      status: "pending_approval" | "approved" | "running" | "done",
    ) => ({
      tenantId: id,
      approvalMode: "two_person" as const,
      requestedByOid: "alice",
      decidedByOid: status === "pending_approval" ? null : "bob",
      status,
      seats: 1,
      monthlyCents: 100,
      currency: "EUR",
    });
    await currentDb
      .insert(schema.reclaimBatches)
      .values([
        batch("pending_approval"),
        batch("approved"),
        batch("running"),
        batch("done"),
      ]);
    const link = (
      n: number,
      expiresAt: Date,
      revokedAt: Date | null = null,
    ) => ({
      tenantId: id,
      tokenHash: `hash-${n}`,
      tokenPrefix: `p${n}`,
      label: `Link ${n}`,
      mode: "live" as const,
      periodKey: "2026-11",
      createdByKey: "alice",
      createdAt: at(-10),
      expiresAt,
      revokedAt,
    });
    await currentDb
      .insert(schema.reportShareLinks)
      .values([
        link(1, at(20)),
        link(2, at(-1)),
        link(3, at(20), at(-2)),
        { ...link(4, at(20)), mode: "snapshot", snapshotPayload: {} },
      ]);
    await currentDb.insert(schema.savingsLedger).values({
      tenantId: id,
      rule: "inactive_90d",
      vendor: "Microsoft 365",
      seats: 1,
      reason: "license_removed",
      monthlyCents: 3600,
      currency: tenant.currency,
      realizedAt: at(-5),
    });
    const token = (n: number, expiresAt: Date) => ({
      tenantId: id,
      name: `Token ${n}`,
      tokenHash: `token-${n}`,
      tokenPrefix: `t${n}`,
      createdByKey: "alice",
      createdAt: at(-10),
      expiresAt,
    });
    await currentDb
      .insert(schema.apiTokens)
      .values([token(1, at(30)), token(2, at(40)), token(3, at(-1))]);
    await currentDb.insert(schema.reportRecipients).values([
      {
        tenantId: id,
        kind: "finance",
        email: "cfo@contoso.test",
        verifiedAt: NOW,
      },
      { tenantId: id, kind: "finance", email: "new@contoso.test" },
    ]);
    await currentDb.insert(schema.reclaimPolicies).values([
      {
        tenantId: id,
        enabled: true,
        rule: "inactive_90d",
        maxUsers: 10,
        createdByOid: "alice",
        updatedByOid: "alice",
      },
      {
        tenantId: id,
        enabled: false,
        rule: "disabled_account_with_license",
        maxUsers: 5,
        createdByOid: "alice",
        updatedByOid: "alice",
      },
    ]);
    await currentDb.insert(schema.chatIntegrations).values([
      {
        tenantId: id,
        provider: "teams",
        webhookUrlEnc: "enc-1",
        urlHint: "https://teams.example/...",
        enabled: true,
      },
      {
        tenantId: id,
        provider: "slack",
        webhookUrlEnc: "enc-2",
        urlHint: "https://hooks.slack.com/...",
        enabled: false,
      },
    ]);

    // Another workspace's enabled policy and chat webhook must never leak in.
    const other = await seedTenant(currentDb, 2, { tid: "tid-2" });
    await currentDb.insert(schema.reclaimPolicies).values({
      tenantId: other.id,
      enabled: true,
      rule: "inactive_90d",
      maxUsers: 10,
      createdByOid: "bob",
      updatedByOid: "bob",
    });
    await currentDb.insert(schema.chatIntegrations).values({
      tenantId: other.id,
      provider: "teams",
      webhookUrlEnc: "enc-other",
      urlHint: "https://teams.example/other",
      enabled: true,
    });

    expect(await loadDowngradeSetup(tenant, NOW)).toMatchObject({
      reclaimConnected: true,
      reclaimPending: 1,
      reclaimApproved: 2,
      reclaimPolicies: 1,
      shareLinks: 1,
      snapshotLinks: 1,
      realizedMonthlyCents: 3600,
      financeRecipients: 1,
      chatIntegrations: 1,
      brandingSet: false,
      mcpTokens: 2,
      meteringConnected: true,
    });
  });

  it("detects stored branding for standalone and MSP-attached workspaces", async () => {
    const branded = await seedTenant(currentDb, 2, {
      tid: "tid-branded",
      brandName: "Contoso IT",
    });
    expect((await loadDowngradeSetup(branded, NOW)).brandingSet).toBe(true);

    const [unbrandedMsp] = await currentDb
      .insert(schema.mspAccounts)
      .values({ name: "Plain MSP", ownerOid: "owner-1" })
      .returning();
    const attachedUnbranded = await seedTenant(currentDb, 3, {
      tid: "tid-msp-plain",
      mspAccountId: unbrandedMsp!.id,
      // Attached workspaces follow the MSP account's marks, not their own.
      brandName: "Ignored Own Brand",
    });
    expect((await loadDowngradeSetup(attachedUnbranded, NOW)).brandingSet).toBe(
      false,
    );

    const [brandedMsp] = await currentDb
      .insert(schema.mspAccounts)
      .values({
        name: "Branded MSP",
        ownerOid: "owner-2",
        brandName: "MSP Brand",
      })
      .returning();
    const attachedBranded = await seedTenant(currentDb, 4, {
      tid: "tid-msp-branded",
      mspAccountId: brandedMsp!.id,
    });
    expect((await loadDowngradeSetup(attachedBranded, NOW)).brandingSet).toBe(
      true,
    );
  });
});
