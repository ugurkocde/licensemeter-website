import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CONSENT_MISSING_VERIFY_ERROR } from "~/lib/msAuthError";
import * as schema from "~/server/db/schema";
import {
  GraphHttpError,
  PremiumLicenseRequiredError,
} from "~/server/graph/types";
import type {
  GraphClient,
  GraphSubscribedSku,
  GraphUser,
} from "~/server/graph/types";
import {
  parseActivationsUserDetail,
  parseM365AppUserDetail,
  parseMailboxUsageDetail,
} from "~/server/graph/reportCsv";
import type { SaasSeat } from "~/server/types";
import { DOWNGRADE_PATHS } from "~/server/waste/rightSize";

/**
 * Integration test for the sync lifecycle racing tenant teardown.
 *
 * The DB is a real
 * Drizzle/PGlite instance (fresh in-memory database per test, schema generated
 * straight from the Drizzle definitions), so the sync_runs_one_running_idx
 * partial unique index, the FK cascade rules and the diffFindings transaction
 * all execute with genuine Postgres semantics. Everything that leaves the
 * process is stubbed: Graph (injected fake client), MSAL,
 * email and ops notifications, and the Next.js request
 * surface (apiAccess, headers, revalidate, redirect, after).
 *
 * Covered contracts:
 *  - one-running-sync lock: a concurrent runSync gets the in-flight run back
 *  - stale-run reaper: a dead "running" row is force-failed, the new run wins
 *  - runSync for a deleted tenant id: clean rejection, no rows written
 *  - tenant deleted mid-flight: the run resolves "failed" (no unhandled
 *    rejection) and the cascade leaves zero orphaned rows
 *  - disconnectMicrosoft during a running sync: dataset and Microsoft-rule
 *    findings purged, the running sync_runs row is left in place (tenant
 *    survives)
 *  - a workspace without any Microsoft credential but with a SaaS connection
 *    syncs: Microsoft steps skipped, seats persisted, run not failed
 *  - the same workspace with a CSV-imported directory: the leak rules use the
 *    stored users and the findings stay stable across repeated syncs
 *  - disconnectTenant during a running sync: the delete SUCCEEDS and the
 *    running run cascades away regardless of historical payment state
 */

// --- mutable test state, captured by the vi.mock factories below ------------

let currentDb: ReturnType<typeof makeDb>;

/** Minimal AccessContext shape; apiAccess is mocked to return this. */
type TestCtx = {
  user: {
    oid: string;
    tid: string;
    upn: string;
    name: string;
    isDemo: boolean;
  };
  tenant: typeof schema.tenants.$inferSelect;
  membership: {
    id: string;
    tenantId: string;
    oid: string | null;
    email: string;
    name: string | null;
    role: "viewer" | "admin" | "owner";
    createdAt: Date;
  };
  workspaces: never[];
  entitlement: Record<string, unknown>;
};
let currentCtx: TestCtx | null = null;

const notifyOpsMock = vi.fn(() => Promise.resolve());
const sendWorkspaceDeletedMock = vi.fn(() => Promise.resolve());
const workspaceAdminEmailsMock = vi.fn(() => Promise.resolve([] as string[]));
const revalidatePathMock = vi.fn();
// Deferred callbacks are captured, never executed: the disconnect paths under
// test do not depend on them (email is disabled via the ~/server/email mock).
const afterMock = vi.fn();
// Next's redirect throws by design; the sentinel lets tests assert on it.
const redirectMock = vi.fn((url: string): never => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});

vi.mock("~/env", () => ({
  env: { NODE_ENV: "test", AUTH_SECRET: "test-secret-test-secret-test-secret" },
  byoConnectorEnabled: () => true,
  siteUrl: () => "http://localhost:3000",
  appBaseUrl: () => "http://localhost:3000",
}));

// Stable proxy so every module's `import { db }` binding always hits currentDb.
vi.mock("~/server/db", () => {
  const proxy = new Proxy(
    {},
    {
      get: (_t, prop) =>
        (currentDb as unknown as Record<string | symbol, unknown>)[prop],
    },
  );
  return { db: proxy, schema };
});

vi.mock("~/server/access", () => ({
  apiAccess: vi.fn(() => Promise.resolve(currentCtx)),
  WORKSPACE_COOKIE: "lm_ws",
  workspaceCookieOptions: () => ({}),
}));

vi.mock("~/server/ops", () => ({
  notifyOps: (...args: unknown[]) => notifyOpsMock(...(args as [])),
}));

vi.mock("~/server/email", () => ({
  emailEnabled: () => false,
  sendEmail: vi.fn(() => Promise.resolve()),
  leakAlertHtml: () => "",
  inviteHtml: () => "",
}));

vi.mock("~/server/workspaceEmail", () => ({
  sendWorkspaceDeleted: (...args: unknown[]) =>
    sendWorkspaceDeletedMock(...(args as [])),
  workspaceAdminEmails: (...args: unknown[]) =>
    workspaceAdminEmailsMock(...(args as [])),
}));

vi.mock("~/server/welcome", () => ({
  maybeSendWelcome: vi.fn(() => Promise.resolve()),
}));

// actions.ts is imported for disconnect coverage; currency conversion itself
// is outside this suite and its server-only ECB client must not be evaluated.
vi.mock("~/server/exchangeRates", () => ({
  fetchEcbReferenceRates: vi.fn(() =>
    Promise.resolve({ asOf: "2026-07-09", perEur: { EUR: 1 } }),
  ),
}));

// Stub the live factory for tests that exercise client selection.
const msGraphClientForTenantMock = vi.fn<
  (...args: unknown[]) => Promise<GraphClient>
>(() => {
  throw new Error("msGraphClientForTenant must not be called in tests");
});
vi.mock("~/server/graph/msConnection", () => ({
  msGraphClientForTenant: (...args: unknown[]) =>
    msGraphClientForTenantMock(...args),
}));

// SaaS connectors are stubbed per test; the registry's other exports are real.
const buildSaasClientMock =
  vi.fn<() => Promise<{ getSeats: () => Promise<SaasSeat[]> }>>();
vi.mock("~/server/saas/registry", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  buildSaasClient: () => buildSaasClientMock(),
}));

// Connector secrets are stored encrypted; the fake client never needs them.
vi.mock("~/server/crypto", () => ({
  decryptSecret: () => "secret",
  encryptSecret: () => "enc",
  secretAad: () => "aad",
}));

vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));
vi.mock("next/headers", () => ({
  cookies: vi.fn(() =>
    Promise.resolve({ get: () => undefined, set: () => undefined }),
  ),
  headers: vi.fn(() => Promise.resolve(new Headers())),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => redirectMock(url),
}));
vi.mock("next/server", () => ({
  after: (...args: unknown[]) => {
    afterMock(...(args as []));
  },
}));

// --- DB harness --------------------------------------------------------------

/** DDL generated from the Drizzle schema, applied to fresh PGlite per test. */
let cachedDdl: string[] | null = null;
async function schemaDdl(): Promise<string[]> {
  cachedDdl ??= await generateMigration(
    generateDrizzleJson({}),
    generateDrizzleJson(schema),
  );
  return cachedDdl;
}

async function seedSchema(client: PGlite): Promise<void> {
  for (const stmt of await schemaDdl()) await client.exec(stmt);
}

const logQuery = vi.fn<(query: string) => void>();

function makeDb(client: PGlite) {
  return drizzle(client, { schema, logger: { logQuery } });
}

// --- fixtures ----------------------------------------------------------------

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const UNKNOWN_TENANT_ID = "99999999-9999-9999-9999-999999999999";
const TID = "eeeeeeee-0000-0000-0000-000000000001";

const SKU: GraphSubscribedSku = {
  skuId: "sku-e3",
  skuPartNumber: "ENTERPRISEPACK",
  capabilityStatus: "Enabled",
  consumedUnits: 1,
  prepaidUnits: { enabled: 5, suspended: 0, warning: 0 },
};

const GRAPH_USER: GraphUser = {
  id: "graph-user-1",
  displayName: "Test User",
  userPrincipalName: "user1@contoso.test",
  accountEnabled: true,
  userType: "Member",
  createdDateTime: "2024-01-01T00:00:00Z",
  assignedLicenses: [{ skuId: "sku-e3", disabledPlans: [] }],
  licenseAssignmentStates: null,
  signInActivity: {
    lastSignInDateTime: new Date().toISOString(),
    lastNonInteractiveSignInDateTime: null,
  },
};

const usageReport = (users: GraphUser[], date: string | null = null) => ({
  rows: users.map((user) => ({
    userPrincipalName: user.userPrincipalName,
    exchangeLastActivityDate: date,
    oneDriveLastActivityDate: null,
    sharePointLastActivityDate: null,
    teamsLastActivityDate: null,
  })),
  hasHeader: true,
  dataRowCount: users.length,
  reportRefreshDate: null,
});

/** A healthy fake Graph client; overrides let a test hook individual calls. */
function makeGraphClient(overrides: Partial<GraphClient> = {}): GraphClient {
  return {
    getOrganizationName: vi.fn(() => Promise.resolve<string | null>("Contoso")),
    getSubscribedSkus: vi.fn(() => Promise.resolve([SKU])),
    getReportConcealment: vi.fn(() => Promise.resolve<boolean | null>(false)),
    listUsers: vi.fn(() => Promise.resolve([GRAPH_USER])),
    getActiveUserDetail: vi.fn(() =>
      Promise.resolve(usageReport([GRAPH_USER])),
    ),
    getCopilotUsage: vi.fn(() => Promise.resolve([])),
    ...overrides,
  };
}

/** Insert a tenant and return the full row; overrides patch the defaults. */
async function seedTenant(
  overrides: Partial<typeof schema.tenants.$inferInsert> = {},
): Promise<typeof schema.tenants.$inferSelect> {
  const [row] = await currentDb
    .insert(schema.tenants)
    .values({ id: TENANT_ID, name: "Acme", ...overrides })
    .returning();
  return row!;
}

it("preserves synced group kinds on lookup failure and marks them unknown when consent is missing", async () => {
  await seedTenant({ tid: TID, consentedAt: new Date() });
  const groupId = "00000000-0000-4000-8000-000000000033";
  const assignment = {
    skuId: SKU.skuId,
    assignedByGroup: groupId,
    disabledPlans: [],
    state: "Active",
  };
  const listUsers = () =>
    Promise.resolve([
      {
        ...GRAPH_USER,
        licenseAssignmentStates: [
          assignment,
          { ...assignment, assignedByGroup: null },
          assignment,
        ],
      },
    ]);
  const getLicenseGroupKinds = vi
    .fn<NonNullable<GraphClient["getLicenseGroupKinds"]>>()
    .mockResolvedValueOnce({
      granted: true,
      kinds: new Map([[groupId, "dynamic"]]),
    })
    .mockRejectedValueOnce(new Error("Group metadata lookup failed"))
    .mockResolvedValueOnce({ granted: false, kinds: new Map() });
  const client = makeGraphClient({ listUsers, getLicenseGroupKinds });
  const first = await runSync(TENANT_ID, { client });
  expect(first.steps).toContainEqual(
    expect.objectContaining({ step: "groupClassification", status: "ok" }),
  );
  expect(getLicenseGroupKinds).toHaveBeenCalledWith(
    [groupId],
    expect.any(Number),
  );
  expect(await currentDb.query.licenseAssigningGroups.findMany()).toMatchObject(
    [{ groupId, kind: "dynamic" }],
  );
  const second = await runSync(TENANT_ID, { client });
  expect(second.status).toBe("success");
  expect(second.steps).toContainEqual(
    expect.objectContaining({ step: "groupClassification", status: "warning" }),
  );
  expect(await currentDb.query.licenseAssigningGroups.findMany()).toMatchObject(
    [{ groupId, kind: "dynamic" }],
  );
  const third = await runSync(TENANT_ID, { client });
  expect(third.status).toBe("success");
  expect(third.steps).toContainEqual(
    expect.objectContaining({ step: "groupClassification", status: "skipped" }),
  );
  expect(await currentDb.query.licenseAssigningGroups.findMany()).toMatchObject(
    [{ groupId, kind: "unknown" }],
  );
});

it("preserves synced group kinds when the user pull fails or is empty and group consent is missing", async () => {
  await seedTenant({ tid: TID, consentedAt: new Date() });
  const groupId = "00000000-0000-4000-8000-000000000033";
  const listUsers = vi
    .fn<GraphClient["listUsers"]>()
    .mockResolvedValueOnce([
      {
        ...GRAPH_USER,
        licenseAssignmentStates: [
          {
            skuId: SKU.skuId,
            assignedByGroup: groupId,
            disabledPlans: [],
            state: "Active",
          },
        ],
      },
    ])
    .mockRejectedValueOnce(new Error("User pull failed"))
    .mockResolvedValueOnce([]);
  const getLicenseGroupKinds = vi
    .fn<NonNullable<GraphClient["getLicenseGroupKinds"]>>()
    .mockResolvedValueOnce({
      granted: true,
      kinds: new Map([[groupId, "dynamic"]]),
    })
    .mockResolvedValueOnce({ granted: false, kinds: new Map() });
  const client = makeGraphClient({ listUsers, getLicenseGroupKinds });

  await runSync(TENANT_ID, { client });
  expect(await currentDb.query.licenseAssigningGroups.findMany()).toMatchObject(
    [{ groupId, kind: "dynamic" }],
  );

  const second = await runSync(TENANT_ID, { client });
  expect(second.steps).toContainEqual(
    expect.objectContaining({ step: "users", status: "failed" }),
  );
  expect(await currentDb.query.licenseAssigningGroups.findMany()).toMatchObject(
    [{ groupId, kind: "dynamic" }],
  );

  const third = await runSync(TENANT_ID, { client });
  expect(third.steps).toContainEqual(
    expect.objectContaining({ step: "groupClassification", status: "skipped" }),
  );
  expect(await currentDb.query.licenseAssigningGroups.findMany()).toMatchObject(
    [{ groupId, kind: "dynamic" }],
  );
});

/** Insert a syncRuns row in status "running" and return its id. */
async function seedRunningRun(startedAt = new Date()): Promise<string> {
  const [row] = await currentDb
    .insert(schema.syncRuns)
    .values({ tenantId: TENANT_ID, status: "running", startedAt })
    .returning({ id: schema.syncRuns.id });
  return row!.id;
}

/** Seed the full Microsoft dataset a connected tenant carries. */
async function seedMicrosoftData(): Promise<void> {
  await currentDb.insert(schema.msConnections).values({
    tenantId: TENANT_ID,
    mode: "managed",
    tid: TID,
  });
  await currentDb.insert(schema.tenantUsers).values({
    tenantId: TENANT_ID,
    graphId: "graph-user-1",
    upn: "user1@contoso.test",
  });
  await currentDb.insert(schema.tenantSkus).values({
    tenantId: TENANT_ID,
    skuId: "sku-e3",
    skuPartNumber: "ENTERPRISEPACK",
  });
  await currentDb.insert(schema.snapshots).values({
    tenantId: TENANT_ID,
    day: "2026-07-01",
  });
  await currentDb.insert(schema.findings).values({
    tenantId: TENANT_ID,
    dedupeKey: "inactive_90d|graph-user-1|sku-e3",
    rule: "inactive_90d",
    title: "Inactive user holds a license",
  });
}

function makeCtx(
  tenant: typeof schema.tenants.$inferSelect,
  role: "admin" | "owner",
): TestCtx {
  return {
    user: {
      oid: "oid-1",
      tid: TID,
      upn: "admin@contoso.test",
      name: "Admin",
      isDemo: false,
    },
    tenant,
    membership: {
      id: "22222222-2222-2222-2222-222222222222",
      tenantId: tenant.id,
      oid: "oid-1",
      email: "admin@contoso.test",
      name: "Admin",
      role,
      createdAt: new Date(),
    },
    workspaces: [],
    entitlement: {},
  };
}

// Imported after the mocks are registered (top-level vi.mock is hoisted).
const { diffFindings, runAnalysis, runSync } =
  await import("~/server/sync/runSync");
const { disconnectMicrosoft, disconnectTenant, triggerSync, updatePrice } =
  await import("~/server/actions");

// --- helpers to read state ---------------------------------------------------

const countRows = async (table: PgTable): Promise<number> =>
  (await currentDb.select().from(table)).length;

const getRuns = () => currentDb.select().from(schema.syncRuns);

// --- per-test setup ----------------------------------------------------------

beforeEach(async ({ onTestFinished }) => {
  currentCtx = null;
  const client = new PGlite();
  onTestFinished(() => client.close());
  await seedSchema(client);
  currentDb = makeDb(client);

  notifyOpsMock.mockClear();
  sendWorkspaceDeletedMock.mockClear();
  workspaceAdminEmailsMock.mockClear();
  revalidatePathMock.mockClear();
  afterMock.mockClear();
  redirectMock.mockClear();
  msGraphClientForTenantMock.mockClear();
  buildSaasClientMock.mockReset();
});

describe("runSync missing consent", () => {
  const consentError =
    "invalid_client: AADSTS7000229: The client application is missing service principal in the tenant.";
  const consentAlert = { key: `sync:consent-missing:${TENANT_ID}` };

  beforeEach(async () => {
    await seedTenant();
    await currentDb.insert(schema.msConnections).values({
      tenantId: TENANT_ID,
      mode: "managed",
      tid: TID,
    });
  });

  const failSync = (message: string) =>
    runSync(TENANT_ID, {
      client: makeGraphClient({
        getSubscribedSkus: () => Promise.reject(new Error(message)),
      }),
    });
  const verificationError = async () =>
    (
      await currentDb.query.msConnections.findFirst({
        where: eq(schema.msConnections.tenantId, TENANT_ID),
      })
    )?.lastVerifyError;

  it("alerts once for repeated loss and alerts again after a healthy sync", async ({
    onTestFinished,
  }) => {
    expect((await failSync(consentError)).status).toBe("failed");
    expect(await verificationError()).toBe(CONSENT_MISSING_VERIFY_ERROR);
    const logError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    onTestFinished(() => logError.mockRestore());
    expect((await failSync(consentError)).status).toBe("failed");
    expect(logError).not.toHaveBeenCalled();
    expect(
      (await getRuns()).filter((run) => run.status === "failed"),
    ).toHaveLength(2);
    expect(notifyOpsMock).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("Nightly sync is paused"),
      consentAlert,
    );

    expect(
      (await runSync(TENANT_ID, { client: makeGraphClient() })).status,
    ).toBe("success");
    expect(await verificationError()).toBeNull();
    expect((await failSync(consentError)).status).toBe("failed");
    expect(notifyOpsMock).toHaveBeenCalledTimes(2);
    expect(notifyOpsMock).toHaveBeenLastCalledWith(
      expect.any(String),
      consentAlert,
    );
  });

  it("passes no token waits when testing a paused connection", async () => {
    await failSync(consentError);
    msGraphClientForTenantMock.mockResolvedValueOnce(
      makeGraphClient({
        getSubscribedSkus: () => Promise.reject(new Error(consentError)),
      }),
    );
    expect((await runSync(TENANT_ID)).status).toBe("failed");
    expect(msGraphClientForTenantMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: TENANT_ID }),
      undefined,
      { waits: [] },
    );
  });

  it("keeps the existing alert and marker for credential failures", async () => {
    await failSync(
      "AADSTS7000222: The provided client secret keys are expired.",
    );
    expect(await verificationError()).toContain(
      "Microsoft rejected the stored credential",
    );
    expect(notifyOpsMock).toHaveBeenCalledExactlyOnceWith(expect.any(String), {
      key: `sync:${TENANT_ID}`,
      cooldownMs: 30 * 60 * 1000,
    });
  });
});

describe("runSync concurrency lock (sync_runs_one_running_idx)", () => {
  it("a second sync while one is running returns the in-flight run instead of starting another", async () => {
    await seedTenant();
    const inFlightId = await seedRunningRun();
    const getOrganizationName = vi.fn(() =>
      Promise.resolve<string | null>("Contoso"),
    );
    const client = makeGraphClient({ getOrganizationName });

    logQuery.mockClear();
    const result = await runSync(TENANT_ID, { client });
    const statements = logQuery.mock.calls.map(([query]) => query);
    const lock = statements.findIndex(
      (query) =>
        query.includes('from "tenants"') && query.endsWith("for no key update"),
    );
    const claim = statements.findIndex((query) =>
      query.startsWith('insert into "sync_runs"'),
    );
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(statements[lock + 1]).toBe("set local lock_timeout = '0'");
    expect(claim).toBeGreaterThan(lock);

    expect(result.status).toBe("running");
    expect(result.runId).toBe(inFlightId);
    expect(result.steps).toEqual([]);
    // The partial unique index rejected the second insert: still exactly one
    // run, still running, and the second caller never pulled from Graph.
    const runs = await getRuns();
    expect(runs).toHaveLength(1);
    expect(runs[0]!.status).toBe("running");
    expect(getOrganizationName).not.toHaveBeenCalled();
  });

  it("returns an in-flight status and a retry message when repair holds the tenant lock", async ({
    onTestFinished,
  }) => {
    const tenant = await seedTenant();
    currentCtx = makeCtx(tenant, "admin");
    // PGlite has one connection. Simulate the PostgreSQL error at the
    // locking statement, regardless of which savepoint issues it.
    logQuery.mockImplementation((query) => {
      if (/from "tenants".*for no key update/.test(query)) {
        throw Object.assign(
          new Error("canceling statement due to lock timeout"),
          {
            code: "55P03",
          },
        );
      }
    });
    onTestFinished(() => {
      logQuery.mockReset();
    });
    const client = makeGraphClient();
    logQuery.mockClear();
    await expect(runSync(TENANT_ID, { client })).resolves.toEqual({
      runId: null,
      status: "running",
      steps: [],
    });
    await expect(runAnalysis(TENANT_ID)).rejects.toThrow("then retry");
    expect(
      logQuery.mock.calls.filter(
        ([query]) => query === "set local lock_timeout = '5s'",
      ),
    ).toHaveLength(2);
    expect(await getRuns()).toEqual([]);
    // Avoid the fake connector's authenticated-client factory in the action.
    await currentDb.update(schema.tenants).set({ tid: null });
    await expect(triggerSync()).resolves.toMatchObject({
      ok: false,
      error: "Wait for the current workspace update to finish, then retry",
    });

    await currentDb.insert(schema.priceBook).values({
      tenantId: TENANT_ID,
      skuId: SKU.skuId,
      monthlyPriceCents: 900,
      source: "default",
    });
    await expect(updatePrice(SKU.skuId, "12.50")).resolves.toEqual({
      ok: false,
      error: "Wait for the current workspace update to finish, then retry",
    });
    expect(await currentDb.query.priceBook.findFirst()).toMatchObject({
      monthlyPriceCents: 1250,
      source: "custom",
    });
    expect(revalidatePathMock).toHaveBeenCalledWith("/app", "layout");
  });

  it("a stale running run is force-failed and the new sync proceeds", async () => {
    await seedTenant();
    // Older than the 20-minute STALE_RUN_MS threshold in runSync.
    const staleId = await seedRunningRun(new Date(Date.now() - 25 * 60 * 1000));

    const result = await runSync(TENANT_ID, { client: makeGraphClient() });

    expect(result.status).toBe("success");
    const runs = await getRuns();
    expect(runs).toHaveLength(2);
    const stale = runs.find((r) => r.id === staleId);
    expect(stale?.status).toBe("failed");
    expect(stale?.error).toBe("stale run");
    expect(stale?.finishedAt).not.toBeNull();
    const fresh = runs.find((r) => r.id === result.runId);
    expect(fresh?.status).toBe("success");
    // The new run's writes actually landed.
    expect(await countRows(schema.tenantUsers)).toBe(1);
    expect(await countRows(schema.tenantSkus)).toBe(1);
    expect(await countRows(schema.snapshots)).toBe(1);
  });
});

describe("runSync failure alerts", () => {
  it("never forwards a value that a database error echoes", async () => {
    await seedTenant();
    const client = makeGraphClient({
      listUsers: vi.fn(async () => {
        // Postgres echoes the rejected value in its message.
        await currentDb.execute(sql`select ${"Alex Example"}::integer`);
        return [GRAPH_USER];
      }),
    });

    const result = await runSync(TENANT_ID, { client });

    expect(result.status).toBe("failed");
    const alerts = JSON.stringify(notifyOpsMock.mock.calls);
    expect(alerts).toContain("sync FAILED for workspace");
    expect(alerts).toContain("Database error 22P02");
    expect(alerts).not.toContain("Alex Example");
  });
});

describe("runSync against a deleted tenant", () => {
  it("an unknown tenant id rejects with a clean error and writes nothing", async () => {
    await expect(runSync(UNKNOWN_TENANT_ID)).rejects.toThrow(/Unknown tenant/);
    expect(await countRows(schema.syncRuns)).toBe(0);
  });

  it("tenant deleted mid-flight: the run resolves failed and the cascade leaves no orphans", async () => {
    await seedTenant();
    // The tenant vanishes during the pull phase (after the running row was
    // inserted), exactly what a concurrent disconnectTenant produces.
    const client = makeGraphClient({
      listUsers: vi.fn(async () => {
        await currentDb
          .delete(schema.tenants)
          .where(eq(schema.tenants.id, TENANT_ID));
        return [GRAPH_USER];
      }),
    });

    // Resolves (status "failed"), never an unhandled rejection: the persist
    // phase hits an FK violation (tenant row gone) that the outer catch
    // converts into a failed-run result.
    const result = await runSync(TENANT_ID, { client });

    expect(result.status).toBe("failed");
    // The running sync_runs row was cascade-deleted with the tenant, and the
    // catch-block finalizer updates zero rows instead of resurrecting it.
    // Nothing the sync wrote survives: zero orphaned rows anywhere.
    for (const table of [
      schema.tenants,
      schema.syncRuns,
      schema.tenantUsers,
      schema.tenantSkus,
      schema.snapshots,
      schema.findings,
    ]) {
      expect(await countRows(table)).toBe(0);
    }
    // The failure was reported to ops.
    expect(notifyOpsMock).toHaveBeenCalled();
  });
});

describe("runSync when Microsoft is disconnected mid-flight", () => {
  it("writes nothing for Microsoft and leaves a CSV import made in between intact", async () => {
    await seedTenant({ tid: TID });
    const { purgeMicrosoftSource } = await import("~/server/connectorPurge");
    // The owner disconnects Microsoft and an admin imports a CSV directory
    // right after the run has loaded the tenant row (tid still set), before
    // it reads anything else.
    const transaction = currentDb.transaction.bind(currentDb);
    vi.spyOn(currentDb, "transaction").mockImplementationOnce(
      async (run, config) => {
        const row = await transaction(run, config);
        await purgeMicrosoftSource(TENANT_ID);
        await currentDb.insert(schema.tenantSkus).values({
          tenantId: TENANT_ID,
          skuId: "sku-csv",
          skuPartNumber: "SPE_E5",
        });
        await currentDb.insert(schema.tenantUsers).values({
          tenantId: TENANT_ID,
          graphId: "csv-user-1",
          upn: "csv@example.com",
        });
        return row;
      },
    );
    const client = makeGraphClient();

    await runSync(TENANT_ID, { client });

    const skus = await currentDb.select().from(schema.tenantSkus);
    const users = await currentDb.select().from(schema.tenantUsers);
    expect(skus.map((r) => r.skuId)).toEqual(["sku-csv"]);
    expect(users.map((r) => r.graphId)).toEqual(["csv-user-1"]);
    expect(await countRows(schema.snapshots)).toBe(0);
    const tenant = await currentDb.query.tenants.findFirst({
      where: eq(schema.tenants.id, TENANT_ID),
    });
    expect(tenant?.tid).toBeNull();
    expect(tenant?.activitySignal).toBeNull();
    const findingRows = await currentDb.select().from(schema.findings);
    expect(findingRows.some((f) => f.graphUserId === GRAPH_USER.id)).toBe(
      false,
    );
  });
});

describe("runSync when a connector is reconnected mid-flight", () => {
  it("does not write what it read under the previous connection", async () => {
    await seedTenant({ tid: null, consentedAt: null });
    const { purgeSaasSource } = await import("~/server/connectorPurge");
    const zoom = {
      tenantId: TENANT_ID,
      provider: "zoom" as const,
      orgRef: "acct-1",
      clientId: "client",
      secretEnc: "enc",
    };
    await currentDb.insert(schema.saasConnections).values(zoom);
    // While the run reads Zoom, the admin disconnects it and connects the
    // same account again: same orgRef, new generation.
    const getSeats = vi.fn(async () => {
      await purgeSaasSource(TENANT_ID, "zoom");
      await currentDb.insert(schema.saasConnections).values(zoom);
      return [
        {
          email: "zoe@contoso.test",
          displayName: "Zoe",
          status: "active",
          products: ["Licensed"],
          lastActiveAt: new Date(Date.now() - 200 * 24 * 60 * 60 * 1000),
        },
      ];
    });
    buildSaasClientMock.mockImplementation(() => Promise.resolve({ getSeats }));

    await runSync(TENANT_ID);

    expect(await countRows(schema.saasSeats)).toBe(0);
    expect(await countRows(schema.findings)).toBe(0);
    const prices = await currentDb.select().from(schema.priceBook);
    expect(prices.some((p) => p.skuId.startsWith("zoom:"))).toBe(false);
    // The new connection itself is kept, and the old run does not stamp it.
    const conns = await currentDb.select().from(schema.saasConnections);
    expect(conns).toHaveLength(1);
    expect(conns[0]!.lastSyncStatus).toBeNull();
  });
});

describe("runSync when credentials are replaced mid-flight", () => {
  it("leaves the connector's existing findings open", async () => {
    await seedTenant({ tid: null, consentedAt: null });
    await currentDb.insert(schema.saasConnections).values({
      tenantId: TENANT_ID,
      provider: "zoom",
      orgRef: "acct-1",
      clientId: "client",
      secretEnc: "enc",
    });
    await currentDb.insert(schema.saasSeats).values({
      tenantId: TENANT_ID,
      provider: "zoom",
      email: "zoe@contoso.test",
    });
    await currentDb.insert(schema.findings).values({
      tenantId: TENANT_ID,
      dedupeKey: "saas_inactive|zoom:zoe@contoso.test|-",
      rule: "saas_inactive",
      title: "Zoom seat unused",
      detail: { provider: "zoom" },
    });
    // The admin replaces the Zoom credentials while the run reads Zoom; the
    // run then sees no seats at all.
    const getSeats = vi.fn(async () => {
      await currentDb
        .update(schema.saasConnections)
        .set({ secretEnc: "enc-2", generation: sql`gen_random_uuid()` })
        .where(eq(schema.saasConnections.tenantId, TENANT_ID));
      return [];
    });
    buildSaasClientMock.mockImplementation(() => Promise.resolve({ getSeats }));

    await runSync(TENANT_ID);

    const [kept] = await currentDb.select().from(schema.findings);
    expect(kept?.status).toBe("open");
    expect(await countRows(schema.saasSeats)).toBe(1);
  });
});

describe("runSync without a Microsoft connection", () => {
  it("prefills GitHub Copilot USD prices and preserves assignment evidence and custom prices", async () => {
    await seedTenant({
      tid: null,
      consentedAt: null,
      currency: "USD",
      currencyRatePpm: 1_200_000,
    });
    await currentDb.insert(schema.saasConnections).values({
      tenantId: TENANT_ID,
      provider: "github",
      orgRef: "your-org",
      secretEnc: "enc",
    });
    const assignedAt = new Date(Date.now() - 70 * 86_400_000);
    const business: SaasSeat = {
      email: "demo-dev-01",
      displayName: null,
      status: "active",
      products: ["Copilot Business"],
      lastActiveAt: null,
      assignedAt,
    };
    buildSaasClientMock.mockResolvedValue({
      getSeats: () =>
        Promise.resolve([
          { ...business, assignedAt: new Date(Date.now() - 20 * 86_400_000) },
          { ...business, email: "DEMO-DEV-01" },
          {
            ...business,
            email: "demo-dev-02",
            products: ["Copilot Enterprise"],
          },
        ]),
    });

    expect((await runSync(TENANT_ID)).status).toBe("success");
    expect(await currentDb.query.priceBook.findMany()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          skuId: "github:Copilot Business",
          monthlyPriceCents: 1900,
          source: "default",
        }),
        expect.objectContaining({
          skuId: "github:Copilot Enterprise",
          monthlyPriceCents: 3900,
          source: "default",
        }),
      ]),
    );
    expect(await currentDb.query.saasSeats.findMany()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ email: business.email, assignedAt }),
      ]),
    );

    await currentDb
      .update(schema.priceBook)
      .set({ monthlyPriceCents: 1500, source: "custom" })
      .where(eq(schema.priceBook.skuId, "github:Copilot Business"));
    expect((await runSync(TENANT_ID)).status).toBe("success");
    await runAnalysis(TENANT_ID);
    expect(await currentDb.query.priceBook.findMany()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          skuId: "github:Copilot Business",
          monthlyPriceCents: 1500,
          source: "custom",
        }),
      ]),
    );
    const finding = await currentDb.query.findings.findFirst({
      where: eq(
        schema.findings.dedupeKey,
        "saas_inactive|github:demo-dev-01|-",
      ),
    });
    expect(finding).toMatchObject({
      status: "open",
      monthlyImpactCents: 1500,
      detail: {
        noRecordedActivity: true,
        assignedAt: assignedAt.toISOString(),
      },
    });
  });

  it("rolls back earlier seat batches when a later batch fails", async () => {
    await seedTenant({ tid: null, consentedAt: null });
    await currentDb.insert(schema.saasConnections).values({
      tenantId: TENANT_ID,
      provider: "zoom",
      orgRef: "acct-1",
      clientId: "client",
      secretEnc: "enc",
    });
    await currentDb.insert(schema.saasSeats).values({
      tenantId: TENANT_ID,
      provider: "zoom",
      email: "existing@contoso.test",
      displayName: "Original",
      status: "active",
      products: ["Licensed"],
    });
    await currentDb.execute(sql`
      create function reject_later_seat() returns trigger language plpgsql as $$
      begin
        if NEW.email = 'seat250@contoso.test' then
          raise exception 'injected later batch failure';
        end if;
        return NEW;
      end $$;
    `);
    await currentDb.execute(sql`
      create trigger reject_later_seat before insert on saas_seats
      for each row execute function reject_later_seat();
    `);
    const seats = Array.from({ length: 251 }, (_, i) => ({
      email: i === 0 ? "existing@contoso.test" : `seat${i}@contoso.test`,
      displayName: "Changed",
      status: "active",
      products: ["Licensed"],
      lastActiveAt: null,
    }));
    buildSaasClientMock.mockImplementation(() =>
      Promise.resolve({
        getSeats: () => Promise.resolve(seats),
      }),
    );
    expect((await runSync(TENANT_ID)).status).toBe("failed");
    const stored = await currentDb.select().from(schema.saasSeats);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.displayName).toBe("Original");
  });

  it("persists thousands of seats and findings without exceeding the bind limit", async () => {
    await seedTenant({ tid: null, consentedAt: null });
    await currentDb.insert(schema.saasConnections).values({
      tenantId: TENANT_ID,
      provider: "zoom",
      orgRef: "acct-1",
      clientId: "client",
      secretEnc: "enc",
    });
    const seats = Array.from({ length: 6500 }, (_, i) => ({
      email: `seat${i}@contoso.test`,
      displayName: `Seat ${i}`,
      status: "active",
      products: ["Licensed"],
      lastActiveAt: new Date(Date.now() - 200 * 86400000),
    }));
    buildSaasClientMock.mockImplementation(() =>
      Promise.resolve({
        getSeats: () => Promise.resolve(seats),
      }),
    );
    expect((await runSync(TENANT_ID)).status).toBe("success");
    expect(await countRows(schema.saasSeats)).toBe(6500);
    expect(await countRows(schema.findings)).toBe(6500);
  }, 30000);

  it("skips the Microsoft steps, syncs the SaaS connector and does not fail", async () => {
    // No tid, no ms_connections row: resolveMsCredential would reject.
    await seedTenant({ tid: null, consentedAt: null });
    await currentDb.insert(schema.saasConnections).values({
      tenantId: TENANT_ID,
      provider: "zoom",
      orgRef: "acct-1",
      clientId: "client",
      secretEnc: "enc",
    });
    const getSeats = vi.fn(() =>
      Promise.resolve([
        {
          email: "Zoe@contoso.test",
          displayName: "Zoe",
          status: "active",
          products: ["Licensed"],
          lastActiveAt: new Date(Date.now() - 200 * 24 * 60 * 60 * 1000),
        },
      ]),
    );
    buildSaasClientMock.mockImplementation(() => Promise.resolve({ getSeats }));

    const result = await runSync(TENANT_ID);

    expect(result.status).toBe("success");
    expect(msGraphClientForTenantMock).not.toHaveBeenCalled();
    const byStep = new Map(result.steps.map((s) => [s.step, s]));
    for (const step of [
      "subscribedSkus",
      "reportSettings",
      "users",
      "usageReports",
      "copilotUsage",
    ] as const) {
      expect(byStep.get(step)?.status).toBe("skipped");
    }
    expect(byStep.get("zoomSeats")).toMatchObject({ status: "ok", count: 1 });
    expect(byStep.get("wasteAnalysis")?.status).toBe("ok");
    // The seat landed and the connector was stamped.
    const seats = await currentDb.select().from(schema.saasSeats);
    expect(seats).toHaveLength(1);
    expect(seats[0]!.email).toBe("zoe@contoso.test");
    const [conn] = await currentDb.select().from(schema.saasConnections);
    expect(conn?.lastSyncStatus).toBe("ok");
    // No directory to correlate against: an inactivity finding from the
    // provider's own signal, but no orphan finding for every seat.
    const found = await currentDb.select().from(schema.findings);
    expect(found.map((f) => f.rule)).toEqual(["saas_inactive"]);
    expect(await countRows(schema.snapshots)).toBe(1);
    const [run] = await getRuns();
    expect(run?.status).toBe("success");
    expect(notifyOpsMock).not.toHaveBeenCalled();
  });

  it("correlates connector seats against a CSV-imported directory and keeps the findings stable", async () => {
    await seedTenant({ tid: null, consentedAt: null });
    await currentDb.insert(schema.saasConnections).values({
      tenantId: TENANT_ID,
      provider: "zoom",
      orgRef: "acct-1",
      clientId: "client",
      secretEnc: "enc",
    });
    // A CSV import fills tenant_users without any Microsoft connection.
    await currentDb.insert(schema.tenantUsers).values([
      {
        tenantId: TENANT_ID,
        graphId: "csv-user-1",
        upn: "zoe@contoso.test",
        displayName: "Zoe",
        accountEnabled: true,
      },
      {
        tenantId: TENANT_ID,
        graphId: "csv-user-2",
        upn: "dana@contoso.test",
        displayName: "Dana",
        accountEnabled: false,
      },
    ]);
    // All three seats were active recently, so inactivity never applies and
    // only the leak rules can produce findings.
    const recent = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const getSeats = vi.fn(() =>
      Promise.resolve(
        (
          [
            "Zoe@contoso.test",
            "dana@contoso.test",
            "ghost@contoso.test",
          ] as const
        ).map((email): SaasSeat => ({
          email,
          displayName: null,
          status: "active",
          products: ["Licensed"],
          lastActiveAt: recent,
        })),
      ),
    );
    buildSaasClientMock.mockImplementation(() => Promise.resolve({ getSeats }));

    const first = await runSync(TENANT_ID);

    expect(first.status).toBe("success");
    const byStep = new Map(first.steps.map((s) => [s.step, s]));
    for (const step of [
      "subscribedSkus",
      "reportSettings",
      "users",
      "usageReports",
      "copilotUsage",
    ] as const) {
      expect(byStep.get(step)?.status).toBe("skipped");
    }
    const afterFirst = await currentDb.select().from(schema.findings);
    expect(
      afterFirst.map((f) => [f.rule, f.dedupeKey, f.status]).sort(),
    ).toEqual([
      [
        "saas_disabled_in_entra",
        "saas_disabled_in_entra|zoom:dana@contoso.test|-",
        "open",
      ],
      ["saas_orphaned", "saas_orphaned|zoom:ghost@contoso.test|-", "open"],
    ]);
    // The enabled, recently active user matched the directory: no finding.
    expect(afterFirst.some((f) => f.graphUserId === "csv-user-1")).toBe(false);

    const second = await runSync(TENANT_ID);

    expect(second.status).toBe("success");
    // No resolve-and-recreate flip-flop: the same two rows, still open.
    const afterSecond = await currentDb.select().from(schema.findings);
    expect(afterSecond.map((f) => f.id).sort()).toEqual(
      afterFirst.map((f) => f.id).sort(),
    );
    expect(afterSecond.every((f) => f.status === "open")).toBe(true);
    expect(afterSecond.every((f) => f.resolvedAt === null)).toBe(true);
  });
});

describe("runSync live step progress", () => {
  it("writes the steps so far to the running row before the run finishes", async () => {
    await seedTenant();
    let midRun: (typeof schema.syncRuns.$inferSelect)[] = [];
    // The usage report pull runs after the SKU, settings and user steps: the
    // running row must already carry those steps when it starts.
    const client = makeGraphClient({
      getActiveUserDetail: vi.fn(async () => {
        await vi.waitFor(async () => {
          midRun = await getRuns();
          expect(midRun[0]!.steps.map((s) => s.step)).toContain("users");
        });
        return usageReport([GRAPH_USER]);
      }),
    });

    const result = await runSync(TENANT_ID, { client });

    expect(midRun).toHaveLength(1);
    expect(midRun[0]!.status).toBe("running");
    expect(midRun[0]!.finishedAt).toBeNull();
    const midSteps = midRun[0]!.steps.map((s) => s.step);
    expect(midSteps).toContain("subscribedSkus");
    expect(midSteps).not.toContain("wasteAnalysis");
    // The final write carries the full log and the final status.
    expect(result.status).toBe("success");
    const [final] = await getRuns();
    expect(final!.status).toBe("success");
    expect(final!.steps).toEqual(result.steps);
    expect(final!.steps.map((s) => s.step)).toContain("wasteAnalysis");
  });

  it("a progress write landing after the final write leaves the final row untouched", async () => {
    await seedTenant();
    const result = await runSync(TENANT_ID, { client: makeGraphClient() });
    const { persistRunSteps } = await import("~/server/sync/stepProgress");

    expect(result.runId).not.toBeNull();
    await persistRunSteps(TENANT_ID, result.runId!, [
      { step: "subscribedSkus", status: "ok" },
    ]);

    const [run] = await getRuns();
    expect(run!.status).toBe("success");
    expect(run!.steps).toEqual(result.steps);
  });

  it("failing progress writes never fail the sync", async () => {
    await seedTenant();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    // Reject every progress write (a steps-only update of sync_runs); the
    // final write, which also sets the status, goes through.
    logQuery.mockImplementation((query) => {
      if (
        query.startsWith('update "sync_runs" set "steps" =') &&
        !query.includes('"finished_at"')
      ) {
        throw new Error("progress write refused");
      }
    });

    const result = await runSync(TENANT_ID, { client: makeGraphClient() });

    expect(result.status).toBe("success");
    const [run] = await getRuns();
    expect(run!.status).toBe("success");
    expect(run!.steps).toEqual(result.steps);
    expect(warn).toHaveBeenCalledWith(
      "[sync] progress write failed",
      "progress write refused",
    );
    logQuery.mockReset();
    warn.mockRestore();
  });
});

describe("disconnectMicrosoft during a running sync", () => {
  it("purges the Microsoft dataset but leaves the running run and findings in place", async () => {
    const tenant = await seedTenant({ tid: TID, consentedAt: new Date() });
    await seedMicrosoftData();
    const runId = await seedRunningRun();
    currentCtx = makeCtx(tenant, "admin");

    const res = await disconnectMicrosoft();

    expect(res.ok).toBe(true);
    // The consent-scoped Graph dataset is gone and the tid binding released.
    expect(await countRows(schema.msConnections)).toBe(0);
    expect(await countRows(schema.tenantUsers)).toBe(0);
    expect(await countRows(schema.tenantSkus)).toBe(0);
    expect(await countRows(schema.snapshots)).toBe(0);
    const after = await currentDb.query.tenants.findFirst({
      where: eq(schema.tenants.id, TENANT_ID),
    });
    expect(after?.tid).toBeNull();
    expect(after?.consentedAt).toBeNull();
    // ACTUAL guarantee: disconnect does NOT cancel or delete the in-flight
    // run. The row stays "running" (not orphaned: the tenant survives) until
    // the run finishes on its own or the stale reaper force-fails it.
    const runs = await getRuns();
    expect(runs).toHaveLength(1);
    expect(runs[0]!.id).toBe(runId);
    expect(runs[0]!.status).toBe("running");
    // Microsoft-rule findings carry directory names and go with the dataset.
    expect(await countRows(schema.findings)).toBe(0);
    // Durable audit row recorded before the analysis re-run.
    const audits = await currentDb.select().from(schema.auditLog);
    expect(audits.some((a) => a.action === "microsoft_disconnected")).toBe(
      true,
    );
  });
});

describe("disconnectTenant during a running sync", () => {
  it("the delete succeeds and cascades away the running run, users and findings", async () => {
    const tenant = await seedTenant({ tid: TID, consentedAt: new Date() });
    await seedMicrosoftData();
    await seedRunningRun();
    currentCtx = makeCtx(tenant, "owner");

    // disconnectTenant ends in redirect("/"), which throws by design.
    await expect(disconnectTenant()).rejects.toThrow("NEXT_REDIRECT:/");

    // The running run does NOT block the delete: everything cascades.
    for (const table of [
      schema.tenants,
      schema.syncRuns,
      schema.tenantUsers,
      schema.tenantSkus,
      schema.snapshots,
      schema.findings,
      schema.msConnections,
    ]) {
      expect(await countRows(table)).toBe(0);
    }
    // Ops receives the durable deletion signal.
    expect(notifyOpsMock).toHaveBeenCalledWith(
      expect.stringContaining("workspace deleted"),
    );
  });

  it("historical payment state cannot block workspace deletion", async () => {
    const tenant = await seedTenant({
      subscriptionStatus: "past_due",
      trialStartedAt: new Date("2020-01-01"),
      paidUntil: new Date("2020-01-15"),
    });
    await seedRunningRun();
    currentCtx = makeCtx(tenant, "owner");
    await expect(disconnectTenant()).rejects.toThrow("NEXT_REDIRECT:/");
    expect(await countRows(schema.tenants)).toBe(0);
    expect(await getRuns()).toHaveLength(0);
  });
});

it("reverses a returned connector seat without a new finding only after a successful fetch", async () => {
  await seedTenant({ tid: null, consentedAt: null });
  await currentDb.insert(schema.saasConnections).values({
    tenantId: TENANT_ID,
    provider: "zoom",
    orgRef: "fixture",
    secretEnc: "enc",
  });
  await currentDb.insert(schema.priceBook).values({
    tenantId: TENANT_ID,
    skuId: "zoom:Licensed",
    monthlyPriceCents: 1500,
  });
  const member: SaasSeat = {
    email: "member@example.test",
    displayName: null,
    status: "active",
    products: ["Licensed"],
    lastActiveAt: new Date(),
  };
  const getSeats = vi
    .fn<() => Promise<SaasSeat[]>>()
    .mockResolvedValueOnce([
      { ...member, lastActiveAt: new Date(Date.now() - 200 * 86_400_000) },
    ])
    .mockResolvedValueOnce([])
    .mockRejectedValueOnce(new Error("fixture fetch failed"))
    .mockResolvedValueOnce([member]);
  buildSaasClientMock.mockImplementation(() => Promise.resolve({ getSeats }));

  await runSync(TENANT_ID);
  await runSync(TENANT_ID);
  const [original] = await currentDb.query.savingsLedger.findMany();
  expect(original).toMatchObject({
    vendor: "Zoom",
    reason: "license_removed",
    reversedAt: null,
  });

  // A cached current seat is insufficient evidence during the failed fetch.
  await currentDb.insert(schema.saasSeats).values({
    ...member,
    provider: "zoom",
    tenantId: TENANT_ID,
    syncedAt: new Date("2026-01-01T00:00:00Z"),
  });
  expect((await runSync(TENANT_ID)).steps).toContainEqual(
    expect.objectContaining({ step: "zoomSeats", status: "warning" }),
  );
  expect(await currentDb.query.savingsLedger.findMany()).toEqual([original]);
  expect(await currentDb.query.saasSeats.findFirst()).toMatchObject({
    syncedAt: new Date("2026-01-01T00:00:00Z"),
  });
  expect(await currentDb.query.findings.findMany()).toEqual([
    expect.objectContaining({ status: "resolved", rule: "saas_inactive" }),
  ]);

  expect((await runSync(TENANT_ID)).steps).toContainEqual(
    expect.objectContaining({ step: "zoomSeats", status: "ok" }),
  );
  expect(await currentDb.query.findings.findMany()).toEqual([
    expect.objectContaining({ status: "resolved", rule: "saas_inactive" }),
  ]);
  const entries = await currentDb.query.savingsLedger.findMany();
  expect(entries.map((entry) => entry.id)).toEqual([original!.id]);
  expect(entries[0]?.reversedAt).toBeInstanceOf(Date);
});

it("reverses connector credits for only the returned product, with a subject fallback for legacy credits", async () => {
  await seedTenant({ tid: null, consentedAt: null });
  await currentDb.insert(schema.saasConnections).values({
    tenantId: TENANT_ID,
    provider: "zoom",
    orgRef: "fixture",
    secretEnc: "enc",
  });
  await currentDb.insert(schema.priceBook).values([
    { tenantId: TENANT_ID, skuId: "zoom:Licensed", monthlyPriceCents: 1500 },
    { tenantId: TENANT_ID, skuId: "zoom:Add-on", monthlyPriceCents: 900 },
  ]);
  const inactive: SaasSeat = {
    email: "member@example.test",
    displayName: null,
    status: "active",
    products: ["Licensed", "Add-on"],
    lastActiveAt: new Date(Date.now() - 200 * 86_400_000),
  };
  const getSeats = vi
    .fn<() => Promise<SaasSeat[]>>()
    .mockResolvedValueOnce([inactive])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ ...inactive, products: ["LICENSED"] }])
    .mockResolvedValueOnce([
      { ...inactive, products: ["Add-on"], lastActiveAt: new Date() },
    ]);
  buildSaasClientMock.mockResolvedValue({ getSeats });

  await runSync(TENANT_ID);
  await runSync(TENANT_ID);
  const entries = await currentDb.query.savingsLedger.findMany();
  expect(entries).toHaveLength(2);
  expect(entries).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        product: "licensed",
        seats: 1,
        monthlyCents: 1500,
      }),
      expect.objectContaining({
        product: "add-on",
        seats: 1,
        monthlyCents: 900,
      }),
    ]),
  );
  const [first] = entries;
  const [legacy] = await currentDb
    .insert(schema.savingsLedger)
    .values({
      ...first!,
      id: undefined,
      product: null,
      findingId: null,
    })
    .returning({ id: schema.savingsLedger.id });

  await runSync(TENANT_ID);
  expect(await currentDb.query.findings.findMany()).toEqual([
    expect.objectContaining({ id: first!.findingId, status: "open" }),
  ]);
  const afterReturn = await currentDb.query.savingsLedger.findMany();
  const active = afterReturn.filter(({ reversedAt }) => reversedAt === null);
  expect(active.map(({ product }) => product)).toEqual(["add-on"]);
  for (const id of [
    legacy!.id,
    entries.find(({ product }) => product === "licensed")!.id,
  ]) {
    expect(
      afterReturn.find((entry) => entry.id === id)?.reversedAt,
    ).toBeInstanceOf(Date);
  }

  await runSync(TENANT_ID);
  expect(
    (await currentDb.query.savingsLedger.findMany()).find(
      ({ product }) => product === "add-on",
    )?.reversedAt,
  ).toBeInstanceOf(Date);
});

it("persists and verifies a successful connector fetch even when its status write fails", async () => {
  await seedTenant({ tid: null, consentedAt: null });
  await currentDb.insert(schema.saasConnections).values({
    tenantId: TENANT_ID,
    provider: "zoom",
    orgRef: "fixture",
    secretEnc: "enc",
  });
  await currentDb.insert(schema.priceBook).values({
    tenantId: TENANT_ID,
    skuId: "zoom:Licensed",
    monthlyPriceCents: 1500,
  });
  const getSeats = vi
    .fn<() => Promise<SaasSeat[]>>()
    .mockResolvedValueOnce([
      {
        email: "member@example.test",
        displayName: null,
        status: "active",
        products: ["Licensed"],
        lastActiveAt: new Date(Date.now() - 200 * 86_400_000),
      },
    ])
    .mockResolvedValueOnce([]);
  buildSaasClientMock.mockResolvedValue({ getSeats });
  await runSync(TENANT_ID);
  expect(await countRows(schema.saasSeats)).toBe(1);

  await currentDb.execute(
    sql`alter table saas_connections add constraint fixture_reject_status check (last_sync_status is distinct from 'ok') not valid`,
  );
  const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);
  try {
    expect(
      (await runSync(TENANT_ID)).steps.filter(
        ({ step }) => step === "zoomSeats",
      ),
    ).toEqual([expect.objectContaining({ status: "ok", count: 0 })]);
    expect(warn).toHaveBeenCalledWith(
      "[sync] connector status write failed",
      "zoom",
      expect.any(String),
    );
  } finally {
    warn.mockRestore();
  }
  expect(await countRows(schema.saasSeats)).toBe(0);
  expect(await currentDb.query.savingsLedger.findMany()).toEqual([
    expect.objectContaining({
      product: "licensed",
      reason: "license_removed",
      monthlyCents: 1500,
    }),
  ]);
});

describe("runSync with unavailable Microsoft usage data", () => {
  const emptyReport = { ...usageReport([]), bodyBytes: 42 };
  const daysAgo = (days: number) =>
    new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const user = (id: string): GraphUser => ({
    ...GRAPH_USER,
    id,
    userPrincipalName: `${id}@example.test`,
    signInActivity: null,
  });
  const active = user("active");
  const inactive = user("inactive");
  const never = user("never");
  const directory = [active, inactive, never];
  const listUsers =
    (users: GraphUser[], hasP1 = false): GraphClient["listUsers"] =>
    async ({ includeSignInActivity }) => {
      if (!hasP1 && includeSignInActivity)
        throw new PremiumLicenseRequiredError();
      return users;
    };
  const sync = (overrides: Partial<GraphClient> = {}) =>
    runSync(TENANT_ID, {
      client: makeGraphClient({
        getSubscribedSkus: vi.fn(() =>
          Promise.resolve([{ ...SKU, consumedUnits: directory.length }]),
        ),
        listUsers: listUsers(directory),
        getActiveUserDetail: async () => ({
          ...usageReport(directory),
          rows: [
            ...usageReport([active], daysAgo(2)).rows,
            ...usageReport([inactive], daysAgo(120)).rows,
            ...usageReport([never]).rows,
          ],
        }),
        ...overrides,
      }),
    });
  const storedUser = (graphId: string) =>
    currentDb.query.tenantUsers.findFirst({
      where: eq(schema.tenantUsers.graphId, graphId),
    });
  const storedTenant = () => currentDb.query.tenants.findFirst();
  const activityFindings = async () =>
    (await currentDb.query.findings.findMany())
      .filter((row) => ["inactive_90d", "never_active"].includes(row.rule))
      .sort((a, b) => a.dedupeKey.localeCompare(b.dedupeKey));

  it("keeps no activity coverage on both an initial and a repeated 403 without report history", async () => {
    await seedTenant();
    const denied = {
      getActiveUserDetail: async () => {
        throw new GraphHttpError(403, null, "Denied");
      },
    };
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await sync(denied);
      expect(
        result.steps.find((step) => step.step === "usageReports"),
      ).toMatchObject({
        status: "warning",
      });
      expect(await storedTenant()).toMatchObject({
        activitySignal: "none",
        usageReportUnavailable: false,
      });
      expect(await activityFindings()).toHaveLength(0);
    }
  });

  it("expires report history after 30 days when there are no stored dates or counts", async () => {
    await seedTenant();
    const baseline = await sync({
      getActiveUserDetail: async () => usageReport(directory),
    });
    const missing = { getActiveUserDetail: async () => emptyReport };
    await sync(missing);
    expect(await storedTenant()).toMatchObject({
      activitySignal: "unknown",
      usageReportUnavailable: true,
    });
    expect(baseline.runId).not.toBeNull();
    await currentDb
      .update(schema.syncRuns)
      .set({ startedAt: new Date(daysAgo(31)) })
      .where(eq(schema.syncRuns.id, baseline.runId!));

    await sync(missing);
    expect(await storedTenant()).toMatchObject({
      activitySignal: "none",
      usageReportUnavailable: false,
    });
  });

  it.each(["empty", "denied", "unmatched"])(
    "keeps workload dates and findings without P1 when the report is %s",
    async (kind) => {
      await seedTenant();
      await sync();
      const before = await activityFindings();
      expect(before.map((f) => [f.rule, f.graphUserId, f.status])).toEqual([
        ["inactive_90d", inactive.id, "open"],
        ["never_active", never.id, "open"],
      ]);
      const result = await sync({
        listUsers: listUsers([...directory, user("new-license")]),
        getActiveUserDetail: async () => {
          if (kind === "denied") throw new GraphHttpError(403, null, "Denied");
          return kind === "unmatched"
            ? usageReport([user("deleted")])
            : emptyReport;
        },
      });
      const step = result.steps.find((step) => step.step === "usageReports");
      expect(step?.status).toBe("warning");
      if (kind === "unmatched")
        expect(step?.message).toContain("no rows matched");
      expect(
        (await getRuns()).find((run) => run.id === result.runId)?.steps,
      ).toEqual(result.steps);
      expect(await storedUser(active.id)).toMatchObject({
        workloadActivity: { exchange: daysAgo(2) },
        lastActivity: new Date(daysAgo(2)),
      });
      expect(await storedTenant()).toMatchObject({
        activitySignal: "unknown",
        usageReportUnavailable: true,
      });
      expect(await activityFindings()).toMatchObject(
        before.map(({ id, status, lastSeenAt }) => ({
          id,
          status,
          lastSeenAt,
        })),
      );

      await sync({
        getActiveUserDetail: async () => usageReport(directory, daysAgo(1)),
      });
      expect(await storedTenant()).toMatchObject({
        activitySignal: "full",
        usageReportUnavailable: false,
      });
      expect((await activityFindings()).map((f) => f.status)).toEqual([
        "resolved",
        "resolved",
      ]);
    },
  );

  it.each(["empty", "denied"])(
    "uses fresh P1 sign-ins while preserving workloads when the report is %s",
    async (kind) => {
      await seedTenant();
      await sync({ listUsers: listUsers(directory, true) });
      await sync({
        listUsers: listUsers(
          [
            ...directory.map((entry) =>
              entry.id === inactive.id
                ? {
                    ...entry,
                    signInActivity: {
                      lastSignInDateTime: daysAgo(1),
                      lastNonInteractiveSignInDateTime: null,
                    },
                  }
                : entry,
            ),
            {
              ...user("old-sign-in"),
              signInActivity: {
                lastSignInDateTime: daysAgo(100),
                lastNonInteractiveSignInDateTime: null,
              },
            },
          ],
          true,
        ),
        getActiveUserDetail: async () => {
          if (kind === "denied") throw new GraphHttpError(403, null, "Denied");
          return emptyReport;
        },
      });
      expect(await storedTenant()).toMatchObject({
        activitySignal: "full",
        usageReportUnavailable: true,
      });
      expect(await storedUser(inactive.id)).toMatchObject({
        workloadActivity: { exchange: daysAgo(120) },
        lastActivity: new Date(daysAgo(1)),
      });
      expect(
        (await activityFindings()).map((f) => [f.graphUserId, f.status]),
      ).toEqual([
        [inactive.id, "resolved"],
        ["old-sign-in", "open"],
        [never.id, "open"],
      ]);
    },
  );

  it("resolves findings for removed licenses, deleted accounts and newly disabled users during an outage", async () => {
    await seedTenant();
    const removed = user("removed-license");
    await sync({
      listUsers: listUsers([...directory, removed]),
      getActiveUserDetail: async () => usageReport([...directory, removed]),
    });
    await sync({
      listUsers: listUsers([
        active,
        { ...never, accountEnabled: false },
        { ...removed, assignedLicenses: [] },
      ]),
      getActiveUserDetail: async () => emptyReport,
    });
    expect(await storedUser(inactive.id)).toBeUndefined();
    expect(await storedTenant()).toMatchObject({
      activitySignal: "unknown",
      usageReportUnavailable: true,
    });
    expect(
      (await activityFindings()).map((f) => [f.graphUserId, f.status]),
    ).toEqual([
      [active.id, "open"],
      [inactive.id, "resolved"],
      [never.id, "resolved"],
      [removed.id, "resolved"],
    ]);
    expect(
      await currentDb.query.findings.findFirst({
        where: eq(schema.findings.rule, "disabled_account_with_license"),
      }),
    ).toMatchObject({ graphUserId: never.id, status: "open" });
  });

  it("refreshes carried details after price and threshold changes without recording a new observation", async () => {
    await seedTenant();
    await sync();
    const neverKey = `never_active|${inactive.id}|-`;
    await currentDb.insert(schema.findings).values({
      tenantId: TENANT_ID,
      dedupeKey: neverKey,
      rule: "never_active",
      graphUserId: inactive.id,
      title: "Earlier finding",
      status: "acknowledged",
    });
    await sync({ getActiveUserDetail: async () => emptyReport });
    const before = await activityFindings();
    expect(before.filter((f) => f.graphUserId === inactive.id)).toHaveLength(2);

    await currentDb.update(schema.tenants).set({ inactiveDays: 180 });
    await currentDb
      .update(schema.priceBook)
      .set({ monthlyPriceCents: 7_500 })
      .where(eq(schema.priceBook.skuId, SKU.skuId));
    await currentDb
      .update(schema.tenantUsers)
      .set({
        displayName: "Renamed user",
        lastActivity: new Date(daysAgo(125)),
      })
      .where(eq(schema.tenantUsers.graphId, inactive.id));
    logQuery.mockClear();
    await runAnalysis(TENANT_ID);
    const statements = logQuery.mock.calls.map(([query]) => query);
    const lock = statements.findIndex((query) =>
      query.endsWith("for no key update"),
    );
    expect(lock).toBeGreaterThan(0);
    expect(statements[lock - 1]).toBe("set local lock_timeout = '5s'");
    expect(statements[lock + 1]).toBe("set local lock_timeout = '0'");
    expect(
      statements.findIndex((query) => query.startsWith('update "findings"')),
    ).toBeGreaterThan(lock + 1);

    const after = await activityFindings();
    expect(after).toMatchObject(
      before.map(({ id, dedupeKey, rule, status, lastSeenAt }) => ({
        id,
        dedupeKey,
        rule,
        status,
        lastSeenAt,
      })),
    );
    expect(after[0]).toMatchObject({
      title: "No activity for 125 days: Renamed user",
      monthlyImpactCents: 7_500,
      detail: {
        inactiveDays: 125,
        inactiveThresholdDays: 180,
        licenses: [{ skuId: SKU.skuId, monthlyPriceCents: 7_500 }],
      },
    });
    expect(after.find((f) => f.dedupeKey === neverKey)).toMatchObject({
      title: "Licensed but never active: Renamed user",
      monthlyImpactCents: 7_500,
      status: "acknowledged",
    });
  });

  it.each(["license removal", "exclusion"])(
    "retains the last concealed aggregate during an outage until %s",
    async (change) => {
      await seedTenant();
      const concealed = {
        listUsers: listUsers([never]),
        getReportConcealment: async () => true,
      };
      await sync({
        ...concealed,
        getActiveUserDetail: async () =>
          usageReport([{ ...never, userPrincipalName: "a".repeat(32) }]),
      });
      const aggregate = () =>
        currentDb.query.findings.findFirst({
          where: eq(schema.findings.rule, "inactive_90d"),
        });
      const before = await aggregate();
      expect(before).toMatchObject({
        graphUserId: null,
        status: "open",
        detail: { aggregate: true },
      });

      await sync({
        ...concealed,
        getActiveUserDetail: async () => emptyReport,
      });
      await runAnalysis(TENANT_ID);
      expect(await aggregate()).toMatchObject({
        id: before?.id,
        status: "open",
        lastSeenAt: before?.lastSeenAt,
        detail: { aggregate: true },
      });
      expect(await storedTenant()).toMatchObject({
        concealedNames: true,
        usageReportUnavailable: true,
      });

      if (change === "license removal") {
        await sync({
          ...concealed,
          listUsers: listUsers([{ ...never, assignedLicenses: [] }]),
          getActiveUserDetail: async () => emptyReport,
        });
      } else {
        await currentDb
          .update(schema.tenants)
          .set({ findingExclusions: [never.userPrincipalName] });
        await runAnalysis(TENANT_ID);
      }
      expect(await aggregate()).toMatchObject({
        id: before?.id,
        status: "resolved",
      });
    },
  );

  it("does not reopen a concealed aggregate during an outage with an empty directory", async () => {
    await seedTenant();
    const listNoUsers = listUsers([]);
    await sync({
      listUsers: listNoUsers,
      getActiveUserDetail: async () =>
        usageReport([{ ...never, userPrincipalName: "a".repeat(32) }]),
    });
    expect(await activityFindings()).toMatchObject([{ status: "open" }]);

    await sync({
      listUsers: listNoUsers,
      getActiveUserDetail: async () => emptyReport,
    });
    expect(await storedTenant()).toMatchObject({
      activitySignal: "unknown",
      usageReportUnavailable: true,
    });
    expect(await activityFindings()).toMatchObject([{ status: "resolved" }]);
    await runAnalysis(TENANT_ID);
    expect(await activityFindings()).toMatchObject([{ status: "resolved" }]);
  });

  it("keeps a concealed aggregate when a licensed user appears during an outage", async () => {
    await seedTenant();
    await sync({
      listUsers: listUsers([]),
      getActiveUserDetail: async () =>
        usageReport([{ ...never, userPrincipalName: "a".repeat(32) }]),
    });
    const [before] = await activityFindings();
    expect(before).toMatchObject({ status: "open" });

    await sync({
      listUsers: listUsers([never]),
      getActiveUserDetail: async () => emptyReport,
    });
    expect(await storedTenant()).toMatchObject({
      activitySignal: "unknown",
      usageReportUnavailable: true,
    });
    expect(await activityFindings()).toMatchObject([
      { id: before?.id, status: "open" },
    ]);
    await runAnalysis(TENANT_ID);
    expect(await activityFindings()).toMatchObject([
      { id: before?.id, status: "open" },
    ]);
  });

  it("accepts a report with a licensed match and a deleted user's row", async () => {
    await seedTenant();
    await sync();
    const result = await sync({
      getActiveUserDetail: async () =>
        usageReport([active, user("deleted")], daysAgo(1)),
    });
    expect(
      result.steps.find((step) => step.step === "usageReports"),
    ).toMatchObject({
      status: "ok",
      count: 2,
    });
    expect(await storedUser(active.id)).toMatchObject({
      workloadActivity: { exchange: daysAgo(1) },
    });
    expect(await storedTenant()).toMatchObject({
      usageReportUnavailable: false,
    });
  });

  it.each(["Entra-only license", "unlicensed user with consumed inventory"])(
    "accepts header-only history for a tenant with an %s",
    async (scenario) => {
      await seedTenant();
      const entraSku = {
        ...SKU,
        skuId: "sku-entra",
        skuPartNumber: "AAD_PREMIUM",
      };
      const list = [
        {
          ...active,
          assignedLicenses: scenario.startsWith("Entra")
            ? [{ skuId: entraSku.skuId, disabledPlans: [] }]
            : [],
        },
      ];
      const result = await sync({
        listUsers: listUsers(list, scenario.startsWith("Entra")),
        getSubscribedSkus: async () => [entraSku],
        getActiveUserDetail: async () => emptyReport,
      });
      expect(
        result.steps.find((step) => step.step === "usageReports"),
      ).toMatchObject({
        status: "ok",
        count: 0,
      });
      expect(await storedTenant()).toMatchObject({
        usageReportUnavailable: false,
      });
    },
  );
});

describe("right-sizing sync safeguards", () => {
  const sourceSku = "6fd2c87f-b296-42f0-b197-1e91e994b900";
  const targetSku = "18181a46-0d4e-45cd-891e-60aabd171b4e";
  const makeUser = (id: string): GraphUser => ({
    ...GRAPH_USER,
    id,
    userPrincipalName: `${id}@example.test`,
    assignedLicenses: [{ skuId: sourceSku, disabledPlans: [] }],
  });
  const firstUser = makeUser("first");
  const day = (daysAgo: number, refMs = Date.now()) =>
    new Date(refMs - daysAgo * 86_400_000).toISOString().slice(0, 10);
  const csv = (header: string, rows: string[]) =>
    new TextEncoder().encode([header, ...rows].join("\n")).buffer;
  const reportFailure = () => Promise.reject(new Error("Report unavailable"));
  const runRightSizing = ({
    users = [firstUser],
    noP1 = false,
    activityFailed = false,
    appFailed = false,
    appDesktop = false,
    refMs = Date.now(),
    mailboxRefreshDate = day(1, refMs),
    subscriptions,
  }: {
    users?: GraphUser[];
    noP1?: boolean;
    activityFailed?: boolean;
    appFailed?: boolean;
    appDesktop?: boolean;
    refMs?: number;
    mailboxRefreshDate?: string;
    subscriptions?: GraphClient["getSubscriptions"];
  } = {}) =>
    runSync(TENANT_ID, {
      client: makeGraphClient({
        getSubscribedSkus: async () => [
          { ...SKU, skuId: sourceSku, consumedUnits: users.length },
        ],
        listUsers: async ({ includeSignInActivity }) => {
          if (noP1 && includeSignInActivity)
            throw new PremiumLicenseRequiredError();
          return users.map((user) =>
            noP1 ? { ...user, signInActivity: null } : user,
          );
        },
        getActiveUserDetail: activityFailed
          ? reportFailure
          : async () => usageReport(users, day(1, refMs)),
        getOffice365ActivationsUserDetail: async () =>
          parseActivationsUserDetail(
            csv(
              "Report Refresh Date,User Principal Name,Product Type,Windows,Mac",
              users.map(
                (user) =>
                  `${day(2, refMs)},${user.userPrincipalName},Microsoft 365 Apps for enterprise,0,0`,
              ),
            ),
          ),
        getM365AppUserDetail: appFailed
          ? reportFailure
          : async () =>
              parseM365AppUserDetail(
                csv(
                  "Report Refresh Date,User Principal Name,Last Activity Date,Windows,Mac",
                  users.map(
                    (user) =>
                      `${day(3, refMs)},${user.userPrincipalName},${day(2, refMs)},${appDesktop ? "Yes" : "No"},No`,
                  ),
                ),
              ),
        getMailboxUsageDetail: async () =>
          parseMailboxUsageDetail(
            csv(
              "Report Refresh Date,User Principal Name,Storage Used (Byte),Has Archive,Recipient Type",
              users.map(
                (user) =>
                  `${mailboxRefreshDate},${user.userPrincipalName},5000000000,False,User`,
              ),
            ),
          ),
        getSubscriptions: subscriptions,
      }),
    });

  const rightSizeRows = () =>
    currentDb.query.findings.findMany({
      where: eq(schema.findings.rule, "right_size"),
    });

  it("stores each report's refresh date and rejects a weeks-old mailbox for usage and proven findings", async () => {
    await seedTenant();
    const refMs = Date.now();
    const proven = makeUser("proven");
    proven.assignedLicenses[0]!.disabledPlans = [
      ...DOWNGRADE_PATHS.find((path) => path.fromSkuId === sourceSku)!
        .differentiatingPlans,
    ];
    await runRightSizing({
      users: [firstUser, proven],
      refMs,
      mailboxRefreshDate: day(25, refMs),
    });
    expect(await rightSizeRows()).toHaveLength(0);
    const stored = await currentDb.query.tenantUsers.findFirst({
      where: eq(schema.tenantUsers.graphId, firstUser.id),
    });
    expect(stored?.usageProfile).toMatchObject({
      activationsObservedAt: day(2, refMs),
      appUsageObservedAt: day(3, refMs),
      mailboxObservedAt: day(25, refMs),
      observedAt: day(2, refMs),
    });
  });

  it.each([false, true])(
    "carries only open results during app outage (combined outage: %s)",
    async (combinedOutage) => {
      await seedTenant();
      const refMs = Date.now();
      const resolvedUser = makeUser("resolved");
      const newUser = makeUser("new");
      const users = [firstUser, resolvedUser, newUser];
      await runRightSizing({ users, noP1: combinedOutage, refMs });
      const baseline = await rightSizeRows();
      expect(baseline).toHaveLength(3);
      const original = baseline.find(
        (row) => row.graphUserId === firstUser.id,
      )!;
      await currentDb
        .update(schema.findings)
        .set({ status: "resolved", resolvedAt: new Date() })
        .where(
          eq(
            schema.findings.id,
            baseline.find((row) => row.graphUserId === resolvedUser.id)!.id,
          ),
        );
      await currentDb
        .delete(schema.findings)
        .where(
          eq(
            schema.findings.id,
            baseline.find((row) => row.graphUserId === newUser.id)!.id,
          ),
        );

      await runRightSizing({
        users,
        noP1: combinedOutage,
        activityFailed: combinedOutage,
        appFailed: true,
        refMs,
      });
      const rows = await rightSizeRows();
      expect(rows).toHaveLength(2);
      expect(rows.find((row) => row.id === original.id)).toMatchObject({
        status: "open",
        lastSeenAt: original.lastSeenAt,
        detail: { carriedForward: true, evidenceObservedAt: day(3, refMs) },
      });
      expect(
        rows.find((row) => row.graphUserId === resolvedUser.id)?.status,
      ).toBe("resolved");
      if (combinedOutage) {
        expect(
          (await currentDb.query.tenants.findFirst())?.activitySignal,
        ).toBe("unknown");
        const unlicensed = { ...firstUser, assignedLicenses: [] };
        await runRightSizing({
          users: [unlicensed, resolvedUser, newUser],
          noP1: true,
          activityFailed: true,
          appFailed: true,
          refMs,
        });
        expect(
          (await rightSizeRows()).find((row) => row.id === original.id)?.status,
        ).toBe("resolved");
      }
    },
  );

  it("reprices a stale carried finding using the last sync's coverage, then resolves it on contrary report evidence", async () => {
    await seedTenant();
    const refMs = Date.now();
    await runRightSizing({ refMs });
    const [original] = await rightSizeRows();
    expect(original?.status).toBe("open");
    await currentDb.update(schema.tenantUsers).set({
      usageProfile: {
        ...(await currentDb.query.tenantUsers.findFirst())!.usageProfile!,
        appUsageObservedAt: day(25, refMs),
      },
    });
    await runRightSizing({ appFailed: true, refMs });
    await currentDb.insert(schema.priceBook).values([
      {
        tenantId: TENANT_ID,
        skuId: targetSku,
        source: "custom",
        monthlyPriceCents: 1300,
      },
    ]);
    await currentDb
      .update(schema.priceBook)
      .set({ source: "custom", monthlyPriceCents: 3000 })
      .where(eq(schema.priceBook.skuId, sourceSku));
    await runAnalysis(TENANT_ID);
    expect(await rightSizeRows()).toMatchObject([
      {
        status: "open",
        lastSeenAt: original!.lastSeenAt,
        monthlyImpactCents: 1700,
        detail: { carriedForward: true },
      },
    ]);

    await runRightSizing({ appDesktop: true, refMs });
    await runAnalysis(TENANT_ID);
    expect(await rightSizeRows()).toMatchObject([{ status: "resolved" }]);
  });

  it("retains a carried renewal date on subscription failure and clears it after a successful empty response", async () => {
    await seedTenant();
    const refMs = Date.now();
    const renewal = new Date(refMs + 30 * 86_400_000).toISOString();
    await runRightSizing({
      refMs,
      subscriptions: async () => [
        {
          skuId: sourceSku,
          skuPartNumber: SKU.skuPartNumber,
          status: "Enabled",
          isTrial: false,
          totalLicenses: 5,
          nextLifecycleDateTime: renewal,
        },
      ],
    });
    await runRightSizing({
      appFailed: true,
      refMs,
      subscriptions: reportFailure,
    });
    expect(await rightSizeRows()).toMatchObject([
      {
        status: "open",
        detail: { carriedForward: true, renewalDate: renewal.slice(0, 10) },
      },
    ]);
    await runRightSizing({
      appFailed: true,
      refMs,
      subscriptions: async () => [],
    });
    const [carried] = await rightSizeRows();
    expect(carried).toMatchObject({
      status: "open",
      detail: { carriedForward: true },
    });
    expect(carried?.detail).not.toHaveProperty("renewalDate");
  });

  it("skips optional right-sizing reports when sync time is inside the reserve", async () => {
    await seedTenant({ tid: TID, consentedAt: new Date() });
    await currentDb.insert(schema.msConnections).values({
      tenantId: TENANT_ID,
      mode: "managed",
      tid: TID,
    });
    const activationsSpy = vi.fn();
    const appUsageSpy = vi.fn();
    const mailboxSpy = vi.fn();
    msGraphClientForTenantMock.mockResolvedValueOnce(
      makeGraphClient({
        getOffice365ActivationsUserDetail: activationsSpy,
        getM365AppUserDetail: appUsageSpy,
        getMailboxUsageDetail: mailboxSpy,
      }),
    );

    const result = await runSync(TENANT_ID, {
      deadline: Date.now() + 10_000,
    });
    expect(activationsSpy).not.toHaveBeenCalled();
    expect(appUsageSpy).not.toHaveBeenCalled();
    expect(mailboxSpy).not.toHaveBeenCalled();
    for (const stepName of [
      "activationsReport",
      "m365AppUsage",
      "mailboxUsage",
    ] as const) {
      const step = result.steps.find((s) => s.step === stepName);
      expect(step).toMatchObject({
        step: stepName,
        status: "skipped",
      });
      expect(step?.message).toContain("Not enough sync time left");
    }
  });

  it("only treats right_size findings with carriedForward=true as carried in diffFindings", async () => {
    await seedTenant();
    const t0 = new Date("2026-12-01T10:00:00Z");
    const t1 = new Date("2026-12-02T10:00:00Z");
    const t2 = new Date("2026-12-03T10:00:00Z");
    const dedupeKey = "right_size|u1|6fd2c87f-b296-42f0-b197-1e91e994b900";

    await currentDb.insert(schema.findings).values({
      tenantId: TENANT_ID,
      dedupeKey,
      rule: "right_size",
      graphUserId: "u1",
      skuId: "6fd2c87f-b296-42f0-b197-1e91e994b900",
      title: "Right-size User: Office 365 E3 to Office 365 E1",
      detail: { tier: "usage", usageKind: "desktop_apps" },
      monthlyImpactCents: 1300,
      status: "resolved",
      resolutionReason: "other",
      firstSeenAt: t0,
      lastSeenAt: t0,
      resolvedAt: t0,
    });

    // Carried-forward finding must NOT reopen a resolved row or advance lastSeenAt.
    await diffFindings(
      TENANT_ID,
      [
        {
          dedupeKey,
          rule: "right_size",
          graphUserId: "u1",
          skuId: "6fd2c87f-b296-42f0-b197-1e91e994b900",
          title: "Right-size User: Office 365 E3 to Office 365 E1",
          detail: {
            tier: "usage",
            usageKind: "desktop_apps",
            carriedForward: true,
          },
          monthlyImpactCents: 1300,
        },
      ],
      t1,
    );
    let [row] = await currentDb.select().from(schema.findings);
    expect(row?.status).toBe("resolved");
    expect(row?.lastSeenAt.toISOString()).toBe(t0.toISOString());

    // Fresh proven result (no carriedForward flag) MUST reopen and advance lastSeenAt.
    await diffFindings(
      TENANT_ID,
      [
        {
          dedupeKey,
          rule: "right_size",
          graphUserId: "u1",
          skuId: "6fd2c87f-b296-42f0-b197-1e91e994b900",
          title: "Right-size User: Office 365 E3 to Office 365 E1",
          detail: { tier: "proven", usageKind: null },
          monthlyImpactCents: 1300,
        },
      ],
      t2,
    );
    [row] = await currentDb.select().from(schema.findings);
    expect(row?.status).toBe("open");
    expect(row?.resolvedAt).toBeNull();
    expect(row?.lastSeenAt.toISOString()).toBe(t2.toISOString());
  });
});

it("commits first-seen findings and their notification outbox atomically", async () => {
  await seedTenant();
  await currentDb.insert(schema.chatIntegrations).values({
    tenantId: TENANT_ID,
    provider: "slack",
    webhookUrlEnc: "not-used-for-enqueue",
    urlHint: "example/…",
  });
  const finding = {
    dedupeKey: "notification-atomic",
    rule: "licensed_guest" as const,
    graphUserId: null,
    skuId: null,
    title: "Account name must not leave the app",
    detail: {},
    monthlyImpactCents: 500,
  };
  await currentDb.execute(
    sql`create function reject_notification_test() returns trigger language plpgsql as $$ begin raise exception 'test notification storage failure'; end $$`,
  );
  await currentDb.execute(
    sql`create trigger reject_notification_test before insert on chat_deliveries for each row execute function reject_notification_test()`,
  );
  await expect(
    diffFindings(TENANT_ID, [finding], new Date()),
  ).rejects.toThrow();
  expect(await countRows(schema.findings)).toBe(0);
  expect(await countRows(schema.chatDeliveries)).toBe(0);
  await currentDb.execute(
    sql`drop trigger reject_notification_test on chat_deliveries`,
  );
  await diffFindings(TENANT_ID, [finding], new Date());
  await diffFindings(TENANT_ID, [finding], new Date());
  expect(await countRows(schema.findings)).toBe(1);
  const deliveries = await currentDb.select().from(schema.chatDeliveries);
  expect(deliveries).toHaveLength(1);
  expect(deliveries[0]).toMatchObject({
    eventType: "waste",
    status: "pending",
    attempts: 0,
  });
  expect(JSON.stringify(deliveries[0]?.payload)).not.toContain(finding.title);
});
