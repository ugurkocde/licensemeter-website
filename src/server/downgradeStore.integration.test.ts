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
      realizedMonthlyCents: 0,
      shareLinks: 0,
      snapshotLinks: 0,
      financeRecipients: 0,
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

    expect(await loadDowngradeSetup(tenant, NOW)).toMatchObject({
      reclaimConnected: true,
      reclaimPending: 1,
      reclaimApproved: 2,
      shareLinks: 1,
      snapshotLinks: 1,
      realizedMonthlyCents: 3600,
      financeRecipients: 1,
      mcpTokens: 2,
      meteringConnected: true,
    });
  });
});
