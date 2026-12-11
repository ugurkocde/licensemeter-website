import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AccessContext } from "~/server/access";
import * as schema from "~/server/db/schema";
import { entitlementOf } from "~/server/entitlement";
import { freshDb, seedTenant, type TestDb } from "~/server/mcp/testHarness";
import { savingsSubjectKey } from "~/server/retention";
import { reconcileSavings, savingsSubjects } from "~/server/savings/reconcile";
import type * as GraphModule from "./graph";

/**
 * License removal against a real database. Microsoft is a fixture: the live
 * user read (read-only connector) and the assignLicense call (reclaim app).
 */

const TID = "11111111-2222-3333-4444-555555555555";
const E3 = "05e9a617-0261-4cee-bb44-138d3ef5d965";
const E5 = "06ebc4ee-1bb5-47dd-8120-11324bc54e06";
const OFFICE_E1 = "18181a46-0d4e-45cd-891e-60aabd171b4e";
const PLANNER = "b737dad2-2f6c-4c65-90e3-ca563267e8b9";
const EXO_P1 = "4b9405b0-7788-4568-add1-99614e613b69";
const EXCHANGE_P2_PLAN = "efb87545-963c-4e0d-99df-69c6916d9eb0";
const GROUP = "a1b2c3d4-0000-4000-8000-00000000abcd";
const TEAMS_PLAN = "57ff2da0-773e-42df-b2af-ffb7a2317929";

let currentDb: TestDb;
let tenant: schema.TenantRow;
let member: {
  oid: string;
  role: "viewer" | "admin" | "owner";
  plan?: "free" | "pro";
  isDemo?: boolean;
};

vi.mock("~/env", () => ({
  env: { NODE_ENV: "test", AUTH_SECRET: "test-secret-test-secret-test-secret" },
  byoConnectorEnabled: () => true,
  appBaseUrl: () => "https://licensemeter.test",
  siteUrl: () => "https://licensemeter.test",
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void fn() }));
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
vi.mock("~/server/rateLimit", () => ({
  rateLimitDurable: () => Promise.resolve(true),
}));
vi.mock("~/server/workspaceEmail", () => ({
  sendReclaimRequestNotice: () => Promise.resolve(),
}));

type Live = {
  id: string;
  accountEnabled: boolean;
  userPrincipalName: string;
  displayName: string | null;
  assignedLicenses: { skuId: string; disabledPlans: string[] }[];
  licenseAssignmentStates:
    | null
    | {
        skuId: string;
        assignedByGroup: string | null;
        disabledPlans: string[] | null;
        state: string;
      }[];
};
const liveUsers = new Map<string, Live | Error>();
/** Runs while a live read is in flight, before it answers. */
let duringRead: ((id: string) => Promise<void>) | null = null;
vi.mock("~/server/graph/msConnection", () => ({
  msGraphClientForTenant: () =>
    Promise.resolve({
      getUserLicenses: async (id: string) => {
        const hook = duringRead;
        duringRead = null;
        if (hook) await hook(id);
        const user = liveUsers.get(id);
        if (user instanceof Error) return Promise.reject(user);
        return Promise.resolve(user ?? null);
      },
      getSubscribedSkus: () => Promise.resolve(subscribedSkus),
    }),
}));
let subscribedSkus: {
  skuId: string;
  consumedUnits: number;
  prepaidUnits: { enabled: number; suspended: number; warning: number };
}[] = [];
vi.mock("./graph", async (original) => ({
  ...(await original<typeof GraphModule>()),
  reclaimToken: () => Promise.resolve("reclaim-token"),
}));

const writes: { user: string; body: unknown; auth: string | null }[] = [];
let respond: (user: string) => Response = () =>
  new Response(JSON.stringify({ id: "x" }), { status: 200 });
const realFetch = globalThis.fetch;
beforeEach(() => {
  writes.length = 0;
  respond = () => new Response(JSON.stringify({ id: "x" }), { status: 200 });
  globalThis.fetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const match = /\/users\/([^/]+)\/assignLicense$/.exec(String(url));
    if (!match) throw new Error(`unexpected fetch ${String(url)}`);
    const user = decodeURIComponent(match[1]!);
    writes.push({
      user,
      body: JSON.parse(init?.body as string) as unknown,
      auth: new Headers(init?.headers).get("authorization"),
    });
    return respond(user);
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const context = () =>
  ({
    user: {
      oid: member.oid,
      tid: TID,
      upn: `${member.oid}@contoso.test`,
      name: member.oid,
      isDemo: member.isDemo ?? false,
    },
    tenant: { ...tenant, isDemo: member.isDemo ?? false },
    membership: { id: "m", role: member.role, email: `${member.oid}@x.test` },
    workspaces: [],
    entitlement: entitlementOf({
      tenant: { isDemo: false },
      record:
        member.plan === "free"
          ? null
          : {
              plan: "pro",
              source: "polar",
              status: "active",
              trialEnd: null,
              currentPeriodEnd: new Date(Date.now() + 86_400_000),
              cancelAtPeriodEnd: false,
            },
      covered: true,
      billingEnabled: true,
      now: new Date(),
    }),
  }) as unknown as AccessContext;
vi.mock("~/server/access", () => ({
  apiAccess: async (minRole: "viewer" | "admin" | "owner") =>
    minRole !== "viewer" && member.role === "viewer" ? null : context(),
  apiFeatureAccess: async () =>
    member.role === "viewer"
      ? { ctx: null, denied: "unauthorized" }
      : member.plan === "free"
        ? {
            ctx: null,
            denied: "featureRequired",
            feature: "reclaim",
            plan: "pro",
          }
        : { ctx: context(), denied: null },
}));

const { approveReclaim, continueReclaim, requestReclaim, undoReclaim } =
  await import("~/app/app/(dash)/reclaim/actions");
const { removableNow, runReclaimBatch } = await import("./execute");

const direct = (skuId: string, disabledPlans: string[] = []) => ({
  skuId,
  assignedByGroup: null,
  assignedVia: [null],
  disabledPlans,
  state: "Active",
});

/** A stored user and finding, plus Microsoft's live view of that user. */
const seedUser = async (
  graphId: string,
  skus: string[],
  live: Partial<Live> | Error | null = {},
  rule: typeof schema.findings.$inferInsert.rule = "inactive_90d",
) => {
  await currentDb.insert(schema.tenantUsers).values({
    tenantId: tenant.id,
    graphId,
    upn: `${graphId}@contoso.test`,
    licenses: skus.map((s) => direct(s)),
  });
  const [f] = await currentDb
    .insert(schema.findings)
    .values({
      tenantId: tenant.id,
      dedupeKey: `${rule}|${graphId}`,
      rule,
      graphUserId: graphId,
      title: graphId,
      detail: {
        upn: `${graphId}@contoso.test`,
        licenses: skus.map((skuId) => ({
          skuId,
          monthlyPriceCents: skuId === E5 ? 5700 : 3600,
        })),
      },
      monthlyImpactCents: 3600,
    })
    .returning();
  if (live instanceof Error) liveUsers.set(graphId, live);
  else if (live !== null)
    liveUsers.set(graphId, {
      id: graphId,
      userPrincipalName: `${graphId}@contoso.test`,
      displayName: null,
      accountEnabled: true,
      assignedLicenses: skus.map((skuId) => ({
        skuId,
        disabledPlans: skuId === E3 ? [TEAMS_PLAN] : [],
      })),
      licenseAssignmentStates: skus.map((skuId) => ({
        skuId,
        assignedByGroup: null,
        disabledPlans: [],
        state: "Active",
      })),
      ...live,
    });
  return f!.id;
};

const form = (ids: string[], extra: Record<string, string> = {}) => {
  const data = new FormData();
  for (const id of ids) data.append("id", id);
  for (const [k, v] of Object.entries(extra)) data.set(k, v);
  return data;
};

/** Files as alice and approves as bob, which runs the removal. */
const fileAndApprove = async (ids: string[]) => {
  member = { oid: "alice", role: "admin" };
  const res = await requestReclaim(form(ids));
  if (!res.ok) throw new Error(res.error);
  member = { oid: "bob", role: "owner" };
  return { batchId: res.batchId, approved: await approveReclaim(res.batchId) };
};

const actions = () => currentDb.query.reclaimActions.findMany();
const ledger = () => currentDb.query.savingsLedger.findMany();

beforeEach(async () => {
  currentDb = await freshDb();
  tenant = await seedTenant(currentDb, 1, { tid: TID });
  await currentDb.insert(schema.reclaimConnections).values({
    tenantId: tenant.id,
    mode: "managed",
    tid: TID,
    consentedAt: new Date(),
  });
  liveUsers.clear();
  duringRead = null;
});

describe("approving a request removes the licenses", () => {
  it("removes the direct license, keeps disabled plans for undo, credits the ledger once and resolves the finding", async () => {
    const f = await seedUser("u1", [E3]);
    const { batchId, approved } = await fileAndApprove([f]);
    expect(approved).toEqual({ ok: true });
    expect(writes).toEqual([
      {
        user: "u1",
        body: { addLicenses: [], removeLicenses: [E3] },
        auth: "Bearer reclaim-token",
      },
    ]);
    const [action] = await actions();
    expect(action).toMatchObject({
      status: "removed",
      error: null,
      removed: [{ skuId: E3, disabledPlans: [TEAMS_PLAN] }],
    });
    const undoDays =
      (action!.undoUntil!.getTime() - action!.executedAt!.getTime()) /
      86_400_000;
    expect(undoDays).toBe(14);
    const entries = await ledger();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      findingId: f,
      vendor: "Microsoft",
      skuId: E3,
      seats: 1,
      reason: "license_removed",
      monthlyCents: 3600,
      subjectKey: savingsSubjectKey(tenant.id, "directory", "u1"),
      reversedAt: null,
    });
    expect(action!.ledgerEntryIds).toEqual([entries[0]!.id]);
    const stored = await currentDb.query.tenantUsers.findFirst({
      where: eq(schema.tenantUsers.graphId, "u1"),
    });
    expect(stored?.licenses).toEqual([]);
    const finding = await currentDb.query.findings.findFirst({
      where: eq(schema.findings.id, f),
    });
    expect(finding).toMatchObject({
      status: "resolved",
      resolutionReason: "license_removed",
    });
    const batch = await currentDb.query.reclaimBatches.findFirst({
      where: eq(schema.reclaimBatches.id, batchId),
    });
    expect(batch).toMatchObject({ status: "done" });
    const audit = (await currentDb.query.auditLog.findMany()).map(
      (a) => a.action,
    );
    expect(audit).toContain("reclaim_executed");
  });

  it.each([
    ["the suite was removed", [{ skuId: EXO_P1, disabledPlans: [] }]],
    [
      "Exchange was disabled",
      [
        { skuId: EXO_P1, disabledPlans: [] },
        { skuId: E3, disabledPlans: [EXCHANGE_P2_PLAN] },
      ],
    ],
  ])("skips an overlap when %s", async (_scenario, assignedLicenses) => {
    const f = await seedUser(
      "u1",
      [EXO_P1],
      { assignedLicenses },
      "overlapping_licenses",
    );
    await fileAndApprove([f]);
    expect(writes).toEqual([]);
    expect((await actions())[0]).toMatchObject({
      status: "skipped",
      error:
        "The licenses are no longer covered by another license with the required services enabled. Nothing was changed.",
    });
  });

  it("removes the overlapping standalone when the suite still covers it", async () => {
    const f = await seedUser(
      "u1",
      [EXO_P1],
      {
        assignedLicenses: [
          { skuId: EXO_P1, disabledPlans: [] },
          { skuId: E3, disabledPlans: [TEAMS_PLAN] },
        ],
      },
      "overlapping_licenses",
    );
    await fileAndApprove([f]);
    expect(writes).toMatchObject([{ body: { removeLicenses: [EXO_P1] } }]);
    expect((await actions())[0]?.status).toBe("removed");
  });

  it("removes only the SKUs that are still covered in a multi-license overlap", async () => {
    const f = await seedUser(
      "u1",
      [OFFICE_E1, EXO_P1],
      {
        assignedLicenses: [
          { skuId: OFFICE_E1, disabledPlans: [] },
          { skuId: EXO_P1, disabledPlans: [] },
          { skuId: E3, disabledPlans: [PLANNER] },
        ],
      },
      "overlapping_licenses",
    );
    await fileAndApprove([f]);
    expect(writes).toMatchObject([{ body: { removeLicenses: [EXO_P1] } }]);
    const [action] = await actions();
    expect(action?.status).toBe("removed");
    expect(action?.error).toContain(
      "No remaining license covers the required services.",
    );
  });

  it("skips the whole action when one of its findings closes", async () => {
    const f = await seedUser("u1", [E3, EXO_P1]);
    const [overlap] = await currentDb
      .insert(schema.findings)
      .values({
        tenantId: tenant.id,
        graphUserId: "u1",
        dedupeKey: "overlapping_licenses|u1",
        rule: "overlapping_licenses",
        title: "Overlap",
        detail: { licenses: [{ skuId: EXO_P1, monthlyPriceCents: 4000 }] },
        monthlyImpactCents: 4000,
      })
      .returning();
    duringRead = async () => {
      await currentDb
        .update(schema.findings)
        .set({ status: "resolved" })
        .where(eq(schema.findings.id, f));
    };
    await fileAndApprove([f, overlap!.id]);
    expect(writes).toEqual([]);
    expect((await actions())[0]).toMatchObject({
      status: "skipped",
      error: "This finding is no longer open. Nothing was changed.",
    });
  });

  it("skips a user who matches a new Settings exclusion", async () => {
    const f = await seedUser("u1", [E3], { displayName: "Shared Desk" });
    duringRead = async () => {
      await currentDb
        .update(schema.tenants)
        .set({ findingExclusions: ["shared *"] })
        .where(eq(schema.tenants.id, tenant.id));
    };
    await fileAndApprove([f]);
    expect(writes).toEqual([]);
    expect((await actions())[0]).toMatchObject({
      status: "skipped",
      error:
        "The user matches a finding exclusion in Settings. Nothing was changed.",
    });
  });

  it.each([
    ["disabled_account_with_license", true],
    ["inactive_90d", false],
  ] as const)(
    "skips %s when the live account state changes",
    async (rule, accountEnabled) => {
      const f = await seedUser("u1", [E3], { accountEnabled }, rule);
      await fileAndApprove([f]);
      expect(writes).toEqual([]);
      expect((await actions())[0]).toMatchObject({
        status: "skipped",
        error:
          "The user's Microsoft Entra account status changed since the finding. Nothing was changed.",
      });
    },
  );

  it("does not touch a license that moved to a group since the request", async () => {
    const f = await seedUser("u1", [E3], {
      licenseAssignmentStates: [
        {
          skuId: E3,
          assignedByGroup: GROUP,
          disabledPlans: [],
          state: "Active",
        },
      ],
    });
    await fileAndApprove([f]);
    expect(writes).toEqual([]);
    expect((await actions())[0]).toMatchObject({ status: "skipped" });
    expect(await ledger()).toEqual([]);
  });

  it("skips a deleted user and a license already gone, without writing", async () => {
    const gone = await seedUser("gone", [E3], null);
    const removed = await seedUser("u2", [E3], { assignedLicenses: [] });
    await fileAndApprove([gone, removed]);
    expect(writes).toEqual([]);
    expect((await actions()).map((a) => a.status)).toEqual([
      "skipped",
      "skipped",
    ]);
  });

  it("keeps a partial run partial and explains a dependency error", async () => {
    const ok = await seedUser("u1", [E3]);
    const blocked = await seedUser("u2", [E5]);
    respond = (user) =>
      user === "u2"
        ? new Response(
            JSON.stringify({
              error: {
                code: "Request_BadRequest",
                message:
                  "License assignment failed because service plans are dependent on other plans.",
              },
            }),
            { status: 400 },
          )
        : new Response("{}", { status: 200 });
    const { batchId } = await fileAndApprove([ok, blocked]);
    const byUser = Object.fromEntries(
      (await actions()).map((a) => [a.graphUserId, a]),
    );
    expect(byUser.u1?.status).toBe("removed");
    expect(byUser.u2).toMatchObject({ status: "failed" });
    expect(byUser.u2?.error).toMatch(/depends on this one/);
    expect(byUser.u2?.error).not.toMatch(/service plans are dependent/);
    expect(await ledger()).toHaveLength(1);
    const finding = await currentDb.query.findings.findFirst({
      where: eq(schema.findings.id, blocked),
    });
    expect(finding?.status).toBe("open");
    const batch = await currentDb.query.reclaimBatches.findFirst({
      where: eq(schema.reclaimBatches.id, batchId),
    });
    expect(batch?.status).toBe("done");
  });

  it("fails a user whose live read fails, without writing", async () => {
    const f = await seedUser("u1", [E3], new Error("ECONNRESET"));
    await fileAndApprove([f]);
    expect(writes).toEqual([]);
    expect((await actions())[0]?.status).toBe("failed");
  });

  it("retries a throttled write after Retry-After", async () => {
    // Real timers: Retry-After is one second.
    const f = await seedUser("u1", [E3]);
    let calls = 0;
    respond = () =>
      ++calls === 1
        ? new Response("{}", { status: 429, headers: { "retry-after": "1" } })
        : new Response("{}", { status: 200 });
    await fileAndApprove([f]);
    expect(writes).toHaveLength(2);
    expect((await actions())[0]?.status).toBe("removed");
  });

  it("queues a user again when Retry-After does not fit the run", async () => {
    const f = await seedUser("u1", [E3]);
    respond = () =>
      new Response("{}", { status: 429, headers: { "retry-after": "120" } });
    await fileAndApprove([f]);
    expect(writes).toHaveLength(1);
    expect((await actions())[0]).toMatchObject({
      status: "queued",
      removed: null,
    });
  });

  it("never credits a subject and license that already has an active credit", async () => {
    const f = await seedUser("u1", [E3]);
    await currentDb.insert(schema.savingsLedger).values({
      tenantId: tenant.id,
      rule: "inactive_90d",
      vendor: "Microsoft",
      skuId: E3,
      seats: 1,
      subjectKey: savingsSubjectKey(tenant.id, "directory", "u1"),
      reason: "license_removed",
      monthlyCents: 3600,
      currency: "EUR",
      realizedAt: new Date(Date.now() - 86_400_000),
    });
    await fileAndApprove([f]);
    expect((await actions())[0]?.status).toBe("removed");
    expect(await ledger()).toHaveLength(1);
  });
});

describe("the nightly sync and a reclaimed license", () => {
  it("does not add a second credit for the same user and license", async () => {
    const f = await seedUser("u1", [E3]);
    await fileAndApprove([f]);
    const active = await ledger();
    // What the sync would credit if another finding of this user disappeared
    // because the license is gone.
    const candidate = {
      tenantId: tenant.id,
      findingId: null,
      rule: "never_active" as const,
      vendor: "Microsoft",
      skuId: E3,
      seats: 1,
      subjectKey: savingsSubjectKey(tenant.id, "directory", "u1"),
      reason: "license_removed" as const,
      monthlyCents: 3600,
      currency: "EUR",
      realizedAt: new Date(),
    };
    const { additions, reversed } = reconcileSavings(
      active,
      [candidate],
      [],
      new Set(),
      undefined,
      savingsSubjects(tenant.id),
      tenant.id,
      new Date(),
    );
    expect(additions).toEqual([]);
    expect(reversed.size).toBe(0);
  });
});

describe("runs that stop early", () => {
  it("leaves unreached users queued and Continue picks them up", async () => {
    const a = await seedUser("u1", [E3]);
    const b = await seedUser("u2", [E3]);
    member = { oid: "alice", role: "admin" };
    const res = await requestReclaim(form([a, b]));
    if (!res.ok) throw new Error(res.error);
    member = { oid: "bob", role: "owner" };
    // Approve without running, then run with no time left.
    await currentDb
      .update(schema.reclaimBatches)
      .set({ status: "approved", decidedByOid: "bob", decidedAt: new Date() })
      .where(eq(schema.reclaimBatches.id, res.batchId));
    const batch = (await currentDb.query.reclaimBatches.findFirst({
      where: eq(schema.reclaimBatches.id, res.batchId),
    }))!;
    const connection = (await currentDb.query.reclaimConnections.findFirst())!;
    const run = await runReclaimBatch(context(), connection, batch, Date.now());
    expect(run).toMatchObject({ removed: 0, remaining: 2 });
    expect(writes).toEqual([]);
    expect(
      (
        await currentDb.query.reclaimBatches.findFirst({
          where: eq(schema.reclaimBatches.id, res.batchId),
        })
      )?.status,
    ).toBe("running");
    expect(await continueReclaim(res.batchId)).toEqual({ ok: true });
    expect((await actions()).map((x) => x.status)).toEqual([
      "removed",
      "removed",
    ]);
  });

  it("keeps the coverage note when recovering a partially covered overlap", async () => {
    const f = await seedUser(
      "u1",
      [OFFICE_E1, EXO_P1],
      {
        assignedLicenses: [
          { skuId: OFFICE_E1, disabledPlans: [] },
          { skuId: E3, disabledPlans: [PLANNER] },
        ],
      },
      "overlapping_licenses",
    );
    member = { oid: "alice", role: "admin" };
    const res = await requestReclaim(form([f]));
    if (!res.ok) throw new Error(res.error);
    const removed = [{ skuId: EXO_P1, disabledPlans: [] }];
    await currentDb
      .update(schema.reclaimActions)
      .set({ status: "removing", removed })
      .where(eq(schema.reclaimActions.batchId, res.batchId));
    await currentDb
      .update(schema.reclaimBatches)
      .set({
        status: "running",
        decidedByOid: "bob",
        decidedAt: new Date(),
        startedAt: new Date(0),
      })
      .where(eq(schema.reclaimBatches.id, res.batchId));

    member = { oid: "bob", role: "owner" };
    expect(await continueReclaim(res.batchId)).toEqual({ ok: true });
    expect(writes).toEqual([]);
    const [action] = await actions();
    const { loadSkuNames } = await import("./requests");
    const name = (await loadSkuNames(tenant.id))(OFFICE_E1);
    expect(action).toMatchObject({
      status: "removed",
      removed,
      error: `Left in place: ${name}. No remaining license covers the required services.`,
    });
    expect(await ledger()).toHaveLength(1);
  });

  it("does not start a second run while one holds the request", async () => {
    const f = await seedUser("u1", [E3]);
    member = { oid: "alice", role: "admin" };
    const res = await requestReclaim(form([f]));
    if (!res.ok) throw new Error(res.error);
    await currentDb
      .update(schema.reclaimBatches)
      .set({
        status: "running",
        decidedByOid: "bob",
        startedAt: new Date(),
      })
      .where(eq(schema.reclaimBatches.id, res.batchId));
    const result = await continueReclaim(res.batchId);
    expect(result.ok).toBe(false);
    expect(writes).toEqual([]);
  });

  it("finishes a request approved on Pro after the plan ends, but approves nothing on Free", async () => {
    const a = await seedUser("u1", [E3]);
    const b = await seedUser("u2", [E3]);
    member = { oid: "alice", role: "admin" };
    const approved = await requestReclaim(form([a]));
    const pending = await requestReclaim(form([b]));
    if (!approved.ok || !pending.ok) throw new Error("request failed");
    await currentDb
      .update(schema.reclaimBatches)
      .set({ status: "approved", decidedByOid: "bob", decidedAt: new Date() })
      .where(eq(schema.reclaimBatches.id, approved.batchId));

    member = { oid: "bob", role: "owner", plan: "free" };
    expect((await approveReclaim(pending.batchId)).ok).toBe(false);
    expect(await continueReclaim(approved.batchId)).toEqual({ ok: true });
    expect(writes.map((w) => w.user)).toEqual(["u1"]);
    const status = async (id: string) =>
      (
        await currentDb.query.reclaimBatches.findFirst({
          where: eq(schema.reclaimBatches.id, id),
        })
      )?.status;
    expect(await status(approved.batchId)).toBe("done");
    expect(await status(pending.batchId)).toBe("pending_approval");
  });
});

describe("removableNow", () => {
  const live = (states: Live["licenseAssignmentStates"]): Live => ({
    id: "u",
    userPrincipalName: "u1@contoso.test",
    displayName: null,
    accountEnabled: true,
    assignedLicenses: [{ skuId: E3, disabledPlans: [TEAMS_PLAN] }],
    licenseAssignmentStates: states,
  });
  const state = (assignedByGroup: string | null) => ({
    skuId: E3,
    assignedByGroup,
    disabledPlans: [],
    state: "Active",
  });
  it("removes only a license held purely directly", () => {
    expect(removableNow([E3], live([state(null)])).remove).toEqual([
      { skuId: E3, disabledPlans: [TEAMS_PLAN] },
    ]);
    expect(
      removableNow([E3], live([state(null), state(GROUP)])).remove,
    ).toEqual([]);
    expect(removableNow([E3], live([state(GROUP)])).remove).toEqual([]);
    expect(removableNow([E5], live([state(null)])).skipped).toEqual([E5]);
  });
});

describe("a refused reclaim token", () => {
  it("leaves the request approved and free to continue", async () => {
    const graph = await import("./graph");
    const spy = vi
      .spyOn(graph, "reclaimToken")
      .mockRejectedValueOnce(new graph.ReclaimError("consent"));
    try {
      const f = await seedUser("u1", [E3]);
      const { batchId, approved } = await fileAndApprove([f]);
      expect(approved.ok).toBe(false);
      const batch = await currentDb.query.reclaimBatches.findFirst({
        where: eq(schema.reclaimBatches.id, batchId),
      });
      expect(batch?.status).toBe("approved");
      expect(writes).toEqual([]);
      expect(await continueReclaim(batchId)).toEqual({ ok: true });
      expect((await actions())[0]?.status).toBe("removed");
    } finally {
      spy.mockRestore();
    }
  });
});

describe("review follow-ups", () => {
  const fileOnly = async (ids: string[]) => {
    member = { oid: "alice", role: "admin" };
    const res = await requestReclaim(form(ids));
    if (!res.ok) throw new Error(res.error);
    await currentDb
      .update(schema.reclaimBatches)
      .set({ status: "approved", decidedByOid: "bob", decidedAt: new Date() })
      .where(eq(schema.reclaimBatches.id, res.batchId));
    member = { oid: "bob", role: "owner" };
    return res.batchId;
  };

  it("records a removal Microsoft applied although the write timed out", async () => {
    const f = await seedUser("u1", [E3]);
    respond = () => {
      // Microsoft applies the change, then the answer is lost.
      liveUsers.set("u1", {
        id: "u1",
        userPrincipalName: "u1@contoso.test",
        displayName: null,
        accountEnabled: true,
        assignedLicenses: [],
        licenseAssignmentStates: [],
      });
      throw new TypeError("fetch failed");
    };
    await fileAndApprove([f]);
    const [action] = await actions();
    expect(action).toMatchObject({
      status: "removed",
      removed: [{ skuId: E3, disabledPlans: [TEAMS_PLAN] }],
    });
    expect(await ledger()).toHaveLength(1);
  });

  it("puts a user back in the queue when a failed write changed nothing", async () => {
    const f = await seedUser("u1", [E3]);
    respond = () => {
      throw new TypeError("fetch failed");
    };
    const { batchId } = await fileAndApprove([f]);
    const [action] = await actions();
    expect(action).toMatchObject({ status: "queued", removed: null });
    expect(action?.error).toMatch(/Continue/);
    respond = () => new Response("{}", { status: 200 });
    // The lease was released, so Continue runs at once.
    expect(await continueReclaim(batchId)).toEqual({ ok: true });
    expect((await actions())[0]?.status).toBe("removed");
  });

  it("finishes or requeues users a cut-off run left behind", async () => {
    const a = await seedUser("u1", [E3]);
    const b = await seedUser("u2", [E3]);
    const batchId = await fileOnly([a, b]);
    // A run took the lease long ago and died: u1 mid-write (Microsoft did
    // remove it), u2 claimed before any write.
    await currentDb
      .update(schema.reclaimBatches)
      .set({
        status: "running",
        startedAt: new Date(Date.now() - 11 * 60_000),
      })
      .where(eq(schema.reclaimBatches.id, batchId));
    await currentDb
      .update(schema.reclaimActions)
      .set({
        status: "removing",
        removed: [{ skuId: E3, disabledPlans: [TEAMS_PLAN] }],
      })
      .where(eq(schema.reclaimActions.graphUserId, "u1"));
    await currentDb
      .update(schema.reclaimActions)
      .set({ status: "removing" })
      .where(eq(schema.reclaimActions.graphUserId, "u2"));
    liveUsers.set("u1", {
      id: "u1",
      userPrincipalName: "u1@contoso.test",
      displayName: null,
      accountEnabled: true,
      assignedLicenses: [],
      licenseAssignmentStates: [],
    });
    expect(await continueReclaim(batchId)).toEqual({ ok: true });
    const byUser = Object.fromEntries(
      (await actions()).map((x) => [x.graphUserId, x.status]),
    );
    expect(byUser).toEqual({ u1: "removed", u2: "removed" });
    // u1 was recorded from Microsoft's answer, without a second write.
    expect(writes.map((w) => w.user)).toEqual(["u2"]);
  });

  it("removes only the direct license and says which one stayed", async () => {
    const f = await seedUser("u1", [E3, E5], {
      licenseAssignmentStates: [
        {
          skuId: E3,
          assignedByGroup: null,
          disabledPlans: [],
          state: "Active",
        },
        {
          skuId: E5,
          assignedByGroup: GROUP,
          disabledPlans: [],
          state: "Active",
        },
      ],
    });
    await fileAndApprove([f]);
    expect(writes[0]?.body).toEqual({ addLicenses: [], removeLicenses: [E3] });
    const [action] = await actions();
    expect(action?.removed).toEqual([
      { skuId: E3, disabledPlans: [TEAMS_PLAN] },
    ]);
    expect(action?.error).toMatch(/Left in place/);
    // The finding still prices E5, so it stays open.
    const finding = await currentDb.query.findings.findFirst({
      where: eq(schema.findings.id, f),
    });
    expect(finding?.status).toBe("open");
  });

  it("skips a user whose assignment states Microsoft does not report", async () => {
    const f = await seedUser("u1", [E3], { licenseAssignmentStates: null });
    await fileAndApprove([f]);
    expect(writes).toEqual([]);
    expect((await actions())[0]?.status).toBe("skipped");
  });

  it("runs the removal when one admin files and confirms", async () => {
    await currentDb
      .update(schema.reclaimConnections)
      .set({ approvalMode: "single_admin" });
    const f = await seedUser("u1", [E3]);
    member = { oid: "alice", role: "admin" };
    const res = await requestReclaim(form([f], { confirmSeats: "1" }));
    expect(res.ok).toBe(true);
    expect((await actions())[0]?.status).toBe("removed");
  });

  it("refuses to continue an approval older than 14 days", async () => {
    const f = await seedUser("u1", [E3]);
    const batchId = await fileOnly([f]);
    await currentDb
      .update(schema.reclaimBatches)
      .set({ decidedAt: new Date(Date.now() - 15 * 86_400_000) })
      .where(eq(schema.reclaimBatches.id, batchId));
    const res = await continueReclaim(batchId);
    expect(res.ok).toBe(false);
    expect(writes).toEqual([]);
  });

  it("lets a request part-way through be stopped", async () => {
    const a = await seedUser("u1", [E3]);
    const b = await seedUser("u2", [E3]);
    const batchId = await fileOnly([a, b]);
    const batch = (await currentDb.query.reclaimBatches.findFirst({
      where: eq(schema.reclaimBatches.id, batchId),
    }))!;
    const connection = (await currentDb.query.reclaimConnections.findFirst())!;
    // A run with no time left takes the request and releases it.
    await runReclaimBatch(context(), connection, batch, Date.now());
    const { closeReclaim } = await import("~/app/app/(dash)/reclaim/actions");
    expect(await closeReclaim(batchId)).toEqual({ ok: true });
    expect((await actions()).map((x) => x.status)).toEqual([
      "cancelled",
      "cancelled",
    ]);
    const after = await currentDb.query.reclaimBatches.findFirst({
      where: eq(schema.reclaimBatches.id, batchId),
    });
    expect(after?.status).toBe("done");
  });

  it("refuses runs for viewers and in the demo", async () => {
    const f = await seedUser("u1", [E3]);
    const batchId = await fileOnly([f]);
    member = { oid: "v", role: "viewer" };
    expect((await continueReclaim(batchId)).ok).toBe(false);
    member = { oid: "d", role: "admin", isDemo: true };
    expect((await continueReclaim(batchId)).ok).toBe(false);
    expect(writes).toEqual([]);
  });
});

describe("undo within 14 days", () => {
  const removeOne = async () => {
    const f = await seedUser("u1", [E3]);
    await fileAndApprove([f]);
    const [action] = await actions();
    expect(action?.status).toBe("removed");
    // Microsoft now shows the license gone, with a seat free again.
    liveUsers.set("u1", {
      id: "u1",
      userPrincipalName: "u1@contoso.test",
      displayName: null,
      accountEnabled: true,
      assignedLicenses: [],
      licenseAssignmentStates: [],
    });
    subscribedSkus = [
      {
        skuId: E3,
        consumedUnits: 9,
        prepaidUnits: { enabled: 10, suspended: 0, warning: 0 },
      },
    ];
    writes.length = 0;
    return { finding: f, action: action! };
  };

  it("restores the same licenses and plans, reverses the credit and reopens the finding, also on Free", async () => {
    const { finding, action } = await removeOne();
    member = { oid: "carol", role: "admin", plan: "free" };
    expect(await undoReclaim(action.id)).toEqual({ ok: true });
    expect(writes).toEqual([
      {
        user: "u1",
        body: {
          addLicenses: [{ skuId: E3, disabledPlans: [TEAMS_PLAN] }],
          removeLicenses: [],
        },
        auth: "Bearer reclaim-token",
      },
    ]);
    const [after] = await actions();
    expect(after).toMatchObject({ status: "restored", undoneByOid: "carol" });
    const [entry] = await ledger();
    expect(entry?.reversedAt).toBeInstanceOf(Date);
    const f = await currentDb.query.findings.findFirst({
      where: eq(schema.findings.id, finding),
    });
    expect(f).toMatchObject({ status: "open", resolutionReason: null });
    const stored = await currentDb.query.tenantUsers.findFirst({
      where: eq(schema.tenantUsers.graphId, "u1"),
    });
    expect(stored?.licenses.map((l) => l.skuId)).toEqual([E3]);
    expect(
      (await currentDb.query.auditLog.findMany()).map((a) => a.action),
    ).toContain("reclaim_undone");
    // Undo runs once.
    expect((await undoReclaim(action.id)).ok).toBe(false);
  });

  it("keeps the removal undoable when no seat is free", async () => {
    const { action } = await removeOne();
    subscribedSkus = [
      {
        skuId: E3,
        consumedUnits: 10,
        prepaidUnits: { enabled: 10, suspended: 0, warning: 0 },
      },
    ];
    const res = await undoReclaim(action.id);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/No free license/);
    expect(writes).toEqual([]);
    const [after] = await actions();
    expect(after?.status).toBe("removed");
    expect((await ledger())[0]?.reversedAt).toBeNull();
  });

  it("does not assign a license someone already gave back by hand", async () => {
    const { action } = await removeOne();
    liveUsers.set("u1", {
      id: "u1",
      userPrincipalName: "u1@contoso.test",
      displayName: null,
      accountEnabled: true,
      assignedLicenses: [{ skuId: E3, disabledPlans: [] }],
      licenseAssignmentStates: [],
    });
    expect(await undoReclaim(action.id)).toEqual({ ok: true });
    expect(writes).toEqual([]);
    expect((await actions())[0]?.status).toBe("restored");
  });

  it("refuses after 14 days, for viewers and in the demo", async () => {
    const { action } = await removeOne();
    member = { oid: "v", role: "viewer" };
    expect((await undoReclaim(action.id)).ok).toBe(false);
    member = { oid: "d", role: "admin", isDemo: true };
    expect((await undoReclaim(action.id)).ok).toBe(false);
    member = { oid: "carol", role: "admin" };
    await currentDb
      .update(schema.reclaimActions)
      .set({ undoUntil: new Date(Date.now() - 1000) })
      .where(eq(schema.reclaimActions.id, action.id));
    expect((await undoReclaim(action.id)).ok).toBe(false);
    expect(writes).toEqual([]);
  });
});

describe("undo review follow-ups", () => {
  const removeOne = async () => {
    const f = await seedUser("u1", [E3]);
    await fileAndApprove([f]);
    const [action] = await actions();
    liveUsers.set("u1", {
      id: "u1",
      userPrincipalName: "u1@contoso.test",
      displayName: null,
      accountEnabled: true,
      assignedLicenses: [],
      licenseAssignmentStates: [],
    });
    subscribedSkus = [
      {
        skuId: E3,
        consumedUnits: 9,
        prepaidUnits: { enabled: 10, suspended: 0, warning: 0 },
      },
    ];
    writes.length = 0;
    return { finding: f, action: action! };
  };

  it("marks reopened findings as seen at the restore, so an older sync skips them", async () => {
    const { finding, action } = await removeOne();
    const before = Date.now();
    expect(await undoReclaim(action.id)).toEqual({ ok: true });
    const f = await currentDb.query.findings.findFirst({
      where: eq(schema.findings.id, finding),
    });
    expect(f?.lastSeenAt.getTime()).toBeGreaterThanOrEqual(before);
    const [after] = await actions();
    expect(after?.undoneAt?.getTime()).toBe(f?.lastSeenAt.getTime());
  });

  it("refuses while the user is in another open request, with a clear message", async () => {
    const { action } = await removeOne();
    // A second request for the same user is waiting.
    const [other] = await currentDb
      .insert(schema.reclaimBatches)
      .values({
        tenantId: tenant.id,
        approvalMode: "two_person",
        requestedByOid: "alice",
        seats: 1,
        monthlyCents: 100,
        currency: "EUR",
      })
      .returning();
    await currentDb.insert(schema.reclaimActions).values({
      tenantId: tenant.id,
      batchId: other!.id,
      graphUserId: "u1",
      licenses: [],
      monthlyCents: 100,
    });
    const res = await undoReclaim(action.id);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/open reclaim request/);
    expect(writes).toEqual([]);
  });

  it("restores once when two undos race", async () => {
    const { action } = await removeOne();
    const [a, b] = await Promise.all([
      undoReclaim(action.id),
      undoReclaim(action.id),
    ]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(writes).toHaveLength(1);
  });

  it("keeps the removal undoable and the ledger untouched when Microsoft refuses", async () => {
    const { action } = await removeOne();
    respond = () =>
      new Response(JSON.stringify({ error: { message: "Forbidden" } }), {
        status: 403,
      });
    const res = await undoReclaim(action.id);
    expect(res.ok).toBe(false);
    const [after] = await actions();
    expect(after).toMatchObject({ status: "removed", undoneAt: null });
    expect((await ledger())[0]?.reversedAt).toBeNull();
  });

  it("records a restore Microsoft applied before refusing the retry", async () => {
    const { action } = await removeOne();
    let calls = 0;
    respond = () => {
      if (++calls === 1) {
        // The first attempt restored the license, but answered 503.
        liveUsers.set("u1", {
          id: "u1",
          userPrincipalName: "u1@contoso.test",
          displayName: null,
          accountEnabled: true,
          assignedLicenses: [{ skuId: E3, disabledPlans: [TEAMS_PLAN] }],
          licenseAssignmentStates: [],
        });
        return new Response("{}", {
          status: 503,
          headers: { "retry-after": "1" },
        });
      }
      return new Response(
        JSON.stringify({ error: { message: "License already assigned." } }),
        { status: 400 },
      );
    };
    expect(await undoReclaim(action.id)).toEqual({ ok: true });
    expect(writes).toHaveLength(2);
    expect((await actions())[0]?.status).toBe("restored");
    expect((await ledger())[0]?.reversedAt).toBeInstanceOf(Date);
  });

  it("lets an undo that was cut off be tried again", async () => {
    const { action } = await removeOne();
    await currentDb
      .update(schema.reclaimActions)
      .set({
        status: "restoring",
        undoneAt: new Date(Date.now() - 11 * 60_000),
      })
      .where(eq(schema.reclaimActions.id, action.id));
    expect(await undoReclaim(action.id)).toEqual({ ok: true });
    expect((await actions())[0]?.status).toBe("restored");
  });

  it("does not offer or run undo while write access needs attention", async () => {
    const { action } = await removeOne();
    await currentDb
      .update(schema.reclaimConnections)
      .set({ lastVerifyError: "consent" });
    const res = await undoReclaim(action.id);
    expect(res.ok).toBe(false);
    expect(writes).toEqual([]);
  });
});

describe("second review follow-ups", () => {
  const fileOnly = async (ids: string[]) => {
    member = { oid: "alice", role: "admin" };
    const res = await requestReclaim(form(ids));
    if (!res.ok) throw new Error(res.error);
    await currentDb
      .update(schema.reclaimBatches)
      .set({ status: "approved", decidedByOid: "bob", decidedAt: new Date() })
      .where(eq(schema.reclaimBatches.id, res.batchId));
    member = { oid: "bob", role: "owner" };
    return res.batchId;
  };
  const batchRow = async (id: string) =>
    (await currentDb.query.reclaimBatches.findFirst({
      where: eq(schema.reclaimBatches.id, id),
    }))!;

  it("keeps a user removing when Microsoft cannot say whether the write applied", async () => {
    const f = await seedUser("u1", [E3]);
    respond = () => {
      liveUsers.set("u1", new Error("ECONNRESET"));
      throw new TypeError("fetch failed");
    };
    const { batchId } = await fileAndApprove([f]);
    expect((await actions())[0]?.status).toBe("removing");
    expect(await ledger()).toEqual([]);
    expect((await batchRow(batchId)).status).toBe("running");
  });

  it("writes nothing after Reclaim was disconnected mid-run", async () => {
    const f = await seedUser("u1", [E3]);
    const batchId = await fileOnly([f]);
    const connection = (await currentDb.query.reclaimConnections.findFirst())!;
    await currentDb.delete(schema.reclaimConnections);
    await runReclaimBatch(
      context(),
      connection,
      await batchRow(batchId),
      Date.now() + 60_000,
    );
    expect(writes).toEqual([]);
    expect((await actions())[0]).toMatchObject({ status: "skipped" });
  });

  it("keeps a Stop even while a user is being removed", async () => {
    const a = await seedUser("u1", [E3]);
    const b = await seedUser("u2", [E3]);
    const batchId = await fileOnly([a, b]);
    await currentDb
      .update(schema.reclaimBatches)
      .set({ status: "running", startedAt: new Date() })
      .where(eq(schema.reclaimBatches.id, batchId));
    await currentDb
      .update(schema.reclaimActions)
      .set({ status: "removing" })
      .where(eq(schema.reclaimActions.graphUserId, "u1"));
    const { closeReclaim } = await import("~/app/app/(dash)/reclaim/actions");
    expect(await closeReclaim(batchId)).toEqual({ ok: true });
    const stopped = await batchRow(batchId);
    expect(stopped.status).toBe("running");
    expect(stopped.finishedAt).not.toBeNull();
    // The run that held u1 died; Microsoft still shows the license, so the
    // write never landed. The stop holds: u1 is cancelled, not queued.
    await currentDb
      .update(schema.reclaimBatches)
      .set({ startedAt: new Date(Date.now() - 11 * 60_000) })
      .where(eq(schema.reclaimBatches.id, batchId));
    await runReclaimBatch(
      context(),
      (await currentDb.query.reclaimConnections.findFirst())!,
      await batchRow(batchId),
      Date.now() + 60_000,
    );
    expect(writes).toEqual([]);
    expect(
      Object.fromEntries(
        (await actions()).map((x) => [x.graphUserId, x.status]),
      ),
    ).toEqual({ u1: "cancelled", u2: "cancelled" });
    expect((await batchRow(batchId)).status).toBe("done");
  });

  it("never starts a request that was cancelled while its run was getting ready", async () => {
    const f = await seedUser("u1", [E3]);
    const batchId = await fileOnly([f]);
    // The run read the request while it was still approved.
    const seen = await batchRow(batchId);
    const { cancelOpenRequests } = await import("./requests");
    expect(await cancelOpenRequests(tenant.id)).toBe(1);
    const res = await runReclaimBatch(
      context(),
      (await currentDb.query.reclaimConnections.findFirst())!,
      seen,
      Date.now() + 60_000,
    );
    expect(res.busy).toBe(true);
    expect(writes).toEqual([]);
    expect((await actions())[0]?.status).toBe("cancelled");
    expect((await batchRow(batchId)).status).toBe("cancelled");
  });

  it("stops a request either before or after its run claims it, never in between", async () => {
    const a = await seedUser("u1", [E3]);
    const b = await seedUser("u2", [E3]);
    const batchId = await fileOnly([a, b]);
    const { cancelOpenRequests } = await import("./requests");
    await Promise.all([
      runReclaimBatch(
        context(),
        (await currentDb.query.reclaimConnections.findFirst())!,
        await batchRow(batchId),
        Date.now() + 60_000,
      ),
      cancelOpenRequests(tenant.id),
    ]);
    const statuses = (await actions()).map((x) => x.status);
    // Every user was either reached by the run or cancelled: none is left
    // queued under a request that no longer runs.
    expect(statuses.every((s) => s === "removed" || s === "cancelled")).toBe(
      true,
    );
    expect(writes).toHaveLength(statuses.filter((s) => s === "removed").length);
    expect(["done", "cancelled"]).toContain((await batchRow(batchId)).status);
  });

  it("sends nothing when Stop lands while the user is being read", async () => {
    const f = await seedUser("u1", [E3]);
    const batchId = await fileOnly([f]);
    const { closeReclaim } = await import("~/app/app/(dash)/reclaim/actions");
    duringRead = async () => {
      expect(await closeReclaim(batchId)).toEqual({ ok: true });
    };
    await runReclaimBatch(
      context(),
      (await currentDb.query.reclaimConnections.findFirst())!,
      await batchRow(batchId),
      Date.now() + 60_000,
    );
    expect(writes).toEqual([]);
    expect((await actions())[0]?.status).toBe("cancelled");
    expect((await batchRow(batchId)).status).toBe("done");
  });

  it("says which licenses Microsoft did not remove", async () => {
    const f = await seedUser("u1", [E3, E5]);
    respond = () => {
      // Only E3 went before the answer was lost.
      liveUsers.set("u1", {
        id: "u1",
        userPrincipalName: "u1@contoso.test",
        displayName: null,
        accountEnabled: true,
        assignedLicenses: [{ skuId: E5, disabledPlans: [] }],
        licenseAssignmentStates: [
          {
            skuId: E5,
            assignedByGroup: null,
            disabledPlans: [],
            state: "Active",
          },
        ],
      });
      throw new TypeError("fetch failed");
    };
    await fileAndApprove([f]);
    const [action] = await actions();
    expect(action?.status).toBe("removed");
    expect(action?.removed).toEqual([
      { skuId: E3, disabledPlans: [TEAMS_PLAN] },
    ]);
    expect(action?.error).toMatch(/did not remove/);
  });

  it("never counts a write after a 503 as unchanged", async () => {
    const { assignLicense, ReclaimWriteError } = await import("./graph");
    const body = { addLicenses: [], removeLicenses: [E3] };
    let calls = 0;
    respond = () =>
      ++calls === 1
        ? new Response("{}", { status: 503, headers: { "retry-after": "1" } })
        : new Response("{}", {
            status: 429,
            headers: { "retry-after": "120" },
          });
    const afterBusy = await assignLicense(
      "t",
      "u1",
      body,
      Date.now() + 60_000,
    ).catch((e: unknown) => e);
    expect(afterBusy).toBeInstanceOf(ReclaimWriteError);
    expect(
      (afterBusy as InstanceType<typeof ReclaimWriteError>).unchanged,
    ).toBe(false);
    respond = () =>
      new Response("{}", { status: 429, headers: { "retry-after": "120" } });
    const refused = await assignLicense(
      "t",
      "u1",
      body,
      Date.now() + 60_000,
    ).catch((e: unknown) => e);
    expect((refused as InstanceType<typeof ReclaimWriteError>).unchanged).toBe(
      true,
    );
  });

  it("asks Microsoft after a 503 even when the retry is refused", async () => {
    const f = await seedUser("u1", [E3]);
    let calls = 0;
    respond = () => {
      if (++calls === 1) {
        // The first attempt was applied, but answered 503.
        liveUsers.set("u1", {
          id: "u1",
          userPrincipalName: "u1@contoso.test",
          displayName: null,
          accountEnabled: true,
          assignedLicenses: [],
          licenseAssignmentStates: [],
        });
        return new Response("{}", {
          status: 503,
          headers: { "retry-after": "1" },
        });
      }
      return new Response(
        JSON.stringify({ error: { message: "License not assigned." } }),
        { status: 400 },
      );
    };
    await fileAndApprove([f]);
    const [action] = await actions();
    expect(writes).toHaveLength(2);
    expect(action).toMatchObject({
      status: "removed",
      removed: [{ skuId: E3, disabledPlans: [TEAMS_PLAN] }],
    });
    expect(await ledger()).toHaveLength(1);
  });

  it("skips a request when its finding was deleted meanwhile", async () => {
    const f = await seedUser("u1", [E3]);
    const batchId = await fileOnly([f]);
    await currentDb.delete(schema.findings).where(eq(schema.findings.id, f));
    expect(await continueReclaim(batchId)).toEqual({ ok: true });
    expect(writes).toEqual([]);
    expect((await actions())[0]).toMatchObject({
      status: "skipped",
      error: "This finding is no longer open. Nothing was changed.",
    });
    expect(await ledger()).toEqual([]);
  });
});
