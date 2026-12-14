import { PGlite } from "@electric-sql/pglite";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import * as schema from "~/server/db/schema";
import type * as GraphModule from "~/server/graph/msGraph";
import type * as OpsModule from "~/server/ops";

// Exercise tenant binding against a PGlite database with the managed consent
// probe stubbed.
const TENANT_ID = "11111111-1111-1111-1111-00000000000a";
const HOME_TID = "22222222-2222-2222-2222-00000000000b";
const VICTIM_TID = "33333333-3333-3333-3333-00000000000c";
const OID = "44444444-4444-4444-4444-00000000000d";
const APPROVER_OID = "44444444-4444-4444-4444-00000000001d";
const HANDOFF = "handoff.55555555-5555-4555-8555-00000000000e";
const STATE = "55555555-5555-5555-5555-00000000000e";

const client = new PGlite();
const currentDb = drizzle(client, { schema });
const apiAccess = vi.fn();
const auth = vi.fn();
const verifyManagedConsent = vi.fn();
const getOrganizationName = vi.fn(async () => "Contoso Ltd");
const notifyOps = vi.fn<typeof OpsModule.notifyOps>();
const runSync = vi.fn();
const setCookie = vi.fn();
const readHandoffProof = vi.fn();
const clearHandoffProof = vi.fn();
const setHandoffCompletion = vi.fn();
const allowHandoffRequest = vi.fn();
const after = vi.fn<(task: () => Promise<void>) => void>();
// notifyOps hands its delivery promise to after(); only functions are
// scheduled background work such as the first sync.
const scheduledWork = () =>
  after.mock.calls
    .map(([task]) => task as unknown)
    .filter((task): task is () => Promise<void> => typeof task === "function");

const env = vi.hoisted(
  (): {
    NODE_ENV: string;
    CONNECTOR_CLIENT_ID: string;
    CONNECTOR_CLIENT_SECRET: string | undefined;
  } => ({
    NODE_ENV: "test",
    CONNECTOR_CLIENT_ID: "connector-client-id",
    CONNECTOR_CLIENT_SECRET: "connector-client-secret",
  }),
);
const mintToken = vi.hoisted(() =>
  vi.fn<() => Promise<{ accessToken: string }>>(),
);
vi.mock("@azure/msal-node", () => ({
  ConfidentialClientApplication: class {
    private token: { accessToken: string } | undefined;

    async acquireTokenByClientCredential() {
      this.token ??= await mintToken();
      return this.token;
    }
  },
}));
vi.mock("~/env", () => ({ env }));
vi.mock("~/server/db", () => ({ db: currentDb, schema }));
vi.mock("~/server/access", () => ({
  apiAccess,
  WORKSPACE_COOKIE: "lm_ws",
  workspaceCookieOptions: () => ({}),
}));
vi.mock("~/server/auth/consentHandoff", () => ({
  handoffFailurePath: (code: string) => `/connect/approve/error?error=${code}`,
  readHandoffProof,
  clearHandoffProof,
  setHandoffCompletion,
  allowHandoffRequest,
}));
vi.mock("~/server/auth", () => ({ auth }));
vi.mock("~/server/graph/msGraph", () => ({
  verifyManagedConsent,
  MsGraphClient: class {
    getOrganizationName = getOrganizationName;
  },
}));
vi.mock("~/server/ops", async (importOriginal) => {
  const ops = await importOriginal<typeof OpsModule>();
  return { ...ops, notifyOps: notifyOps.mockImplementation(ops.notifyOps) };
});
vi.mock("~/server/sync/runSync", () => ({ runSync }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ set: setCookie }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock("next/server", () => ({ after }));

const { GET } = await import("./route");
const { detectConsentStalls } = await import("~/server/consentState");

const callback = (tid: string, state = STATE) =>
  ({
    nextUrl: new URL(
      `http://localhost/api/connect/callback?state=${state}&tenant=${tid}&admin_consent=True`,
    ),
  }) as never;

const callbackWith = (query: string) =>
  ({
    nextUrl: new URL(`http://localhost/api/connect/callback?${query}`),
  }) as never;

const rejectionAlerts = () =>
  notifyOps.mock.calls.filter(([text]) =>
    text.startsWith("consent callback rejected"),
  );

const seedState = async (
  email = "admin@example.com",
  tid: string | null = HOME_TID,
) => {
  await currentDb
    .insert(schema.tenants)
    .values({ id: TENANT_ID, name: "Attacker Workspace" });
  await currentDb.insert(schema.consentStates).values({
    state: STATE,
    tenantId: TENANT_ID,
    oid: OID,
    tid,
    email,
    name: "Admin",
  });
};

beforeAll(async () => {
  const ddl = await generateMigration(
    generateDrizzleJson({}),
    generateDrizzleJson(schema),
  );
  for (const stmt of ddl) await client.exec(stmt);
});

beforeEach(async () => {
  await currentDb.delete(schema.tenants);
  await currentDb.delete(schema.consentStates);
  vi.clearAllMocks();
  allowHandoffRequest.mockResolvedValue(true);
  readHandoffProof.mockResolvedValue({
    phase: "grant",
    token: HANDOFF,
    tid: HOME_TID,
    oid: APPROVER_OID,
  });
  env.CONNECTOR_CLIENT_SECRET = "connector-client-secret";
  auth.mockResolvedValue({ user: { oid: OID, tid: HOME_TID, isDemo: false } });
  apiAccess.mockResolvedValue({
    user: { oid: OID, isDemo: false },
    tenant: { id: TENANT_ID, tid: null, isDemo: false },
    membership: { oid: OID, tenantId: TENANT_ID },
  });
});

afterAll(async () => client.close());

describe("admin consent handoff", () => {
  const seedHandoff = async (
    values: Partial<typeof schema.consentStates.$inferInsert> = {},
  ) => {
    await currentDb
      .insert(schema.tenants)
      .values({ id: TENANT_ID, name: "Contoso Test" });
    await currentDb.insert(schema.memberships).values({
      tenantId: TENANT_ID,
      oid: OID,
      role: "admin",
      email: "alex@example.com",
    });
    await currentDb.insert(schema.consentStates).values({
      state: HANDOFF,
      tenantId: TENANT_ID,
      oid: OID,
      tid: HOME_TID,
      kind: "handoff",
      email: "alex@example.com",
      name: "Alex Rivera",
      createdAt: new Date(Date.now() - 6 * 86_400_000),
      ...values,
    });
    verifyManagedConsent.mockResolvedValue("verified");
  };

  it("binds once, redirects publicly, and schedules first sync without a workspace session", async () => {
    await seedHandoff();
    await expect(GET(callback(HOME_TID, HANDOFF))).rejects.toThrow(
      "redirect:/connect/approve/complete",
    );
    expect(auth).not.toHaveBeenCalled();
    expect(apiAccess).not.toHaveBeenCalled();
    expect(setCookie).not.toHaveBeenCalled();
    expect(readHandoffProof).toHaveBeenCalledOnce();
    expect(clearHandoffProof).toHaveBeenCalledOnce();
    expect(setHandoffCompletion).toHaveBeenCalledWith(
      HANDOFF,
      expect.any(Date),
    );
    expect(await currentDb.query.auditLog.findFirst()).toMatchObject({
      action: "microsoft_connected_by_approval",
      actorOid: APPROVER_OID,
      detail: { grantedTid: HOME_TID, approverSignInOid: APPROVER_OID },
    });
    expect(verifyManagedConsent).toHaveBeenCalledWith(
      HOME_TID,
      expect.any(Number),
    );
    expect(await currentDb.query.tenants.findFirst()).toMatchObject({
      id: TENANT_ID,
      tid: HOME_TID,
    });
    expect(await currentDb.query.msConnections.findFirst()).toMatchObject({
      tenantId: TENANT_ID,
      mode: "managed",
      tid: HOME_TID,
    });
    expect(
      (await currentDb.query.consentStates.findFirst())?.usedAt,
    ).toBeInstanceOf(Date);
    expect(notifyOps).not.toHaveBeenCalled();

    await expect(GET(callback(HOME_TID, HANDOFF))).rejects.toThrow(
      "redirect:/connect/approve/error?error=invalid_state",
    );
    expect(scheduledWork()).toHaveLength(1);
    await scheduledWork()[0]!();
    expect(notifyOps).toHaveBeenCalledWith(
      expect.stringContaining(`workspace ${TENANT_ID} completed`),
      {
        logLevel: "info",
        workspace: { id: TENANT_ID, name: "Contoso Ltd", tid: HOME_TID },
      },
    );
    expect(runSync).toHaveBeenCalledWith(TENANT_ID, {
      deadline: expect.any(Number) as number,
    });
  });

  it.each([
    ["expired_state", { createdAt: new Date(Date.now() - 8 * 86_400_000) }],
    ["invalid_state", { usedAt: new Date() }],
    ["invalid_state", { kind: "self" as const }],
  ])("rejects %s before checking Microsoft", async (code, values) => {
    await seedHandoff(values);
    await expect(GET(callback(HOME_TID, HANDOFF))).rejects.toThrow(
      `redirect:/connect/approve/error?error=${code}`,
    );
    expect(verifyManagedConsent).not.toHaveBeenCalled();
  });

  it("refuses a handoff when the managed app is unavailable", async () => {
    await seedHandoff();
    env.CONNECTOR_CLIENT_SECRET = undefined;
    await expect(GET(callback(HOME_TID, HANDOFF))).rejects.toThrow(
      "redirect:/connect/approve/error?error=not_configured",
    );
    expect(verifyManagedConsent).not.toHaveBeenCalled();
  });

  it.each([
    null,
    { phase: "grant", token: HANDOFF, tid: VICTIM_TID },
    { phase: "confirm", token: HANDOFF, tid: HOME_TID },
    { phase: "grant", token: STATE, tid: HOME_TID },
  ])(
    "refuses an absent or mismatched tenant admin proof (%j)",
    async (proof) => {
      await seedHandoff();
      readHandoffProof.mockResolvedValue(proof);
      await expect(GET(callback(HOME_TID, HANDOFF))).rejects.toThrow(
        "redirect:/connect/approve/error?error=approval_identity",
      );
      expect(verifyManagedConsent).not.toHaveBeenCalled();
    },
  );

  it("requires app-only consent proof even after tenant admin verification", async () => {
    await seedHandoff();
    verifyManagedConsent.mockResolvedValue("not_granted");
    await expect(GET(callback(HOME_TID, HANDOFF))).rejects.toThrow(
      "redirect:/connect/approve/error?error=consent_not_granted",
    );
    expect(await currentDb.query.consentStates.findFirst()).toMatchObject({
      usedAt: null,
    });
    expect(clearHandoffProof).not.toHaveBeenCalled();

    verifyManagedConsent.mockResolvedValue("verified");
    await expect(GET(callback(HOME_TID, HANDOFF))).rejects.toThrow(
      "redirect:/connect/approve/complete",
    );
    expect(clearHandoffProof).toHaveBeenCalledOnce();
  });

  it("leaves a declined handoff unused and returns a public failure", async () => {
    await seedHandoff();
    await expect(
      GET(
        callbackWith(
          `state=${HANDOFF}&error=access_denied&error_description=AADSTS65004`,
        ),
      ),
    ).rejects.toThrow("redirect:/connect/approve/error?error=consent_declined");
    expect(await currentDb.query.consentStates.findFirst()).toMatchObject({
      usedAt: null,
    });
  });

  it("keeps the handoff retryable when the required roles have not arrived", async () => {
    await seedHandoff();
    verifyManagedConsent.mockResolvedValueOnce("pending_roles");
    await expect(GET(callback(HOME_TID, HANDOFF))).rejects.toThrow(
      "redirect:/connect/approve/error?error=consent_pending",
    );
    expect(await currentDb.query.consentStates.findFirst()).toMatchObject({
      usedAt: null,
    });
    expect(await currentDb.query.msConnections.findFirst()).toBeUndefined();
    expect(setHandoffCompletion).not.toHaveBeenCalled();
    expect(clearHandoffProof).not.toHaveBeenCalled();
    expect(scheduledWork()).toEqual([]);
    expect(rejectionAlerts()[0]?.[1]).toMatchObject({ logLevel: "info" });

    verifyManagedConsent.mockResolvedValueOnce("verified");
    await expect(GET(callback(HOME_TID, HANDOFF))).rejects.toThrow(
      "redirect:/connect/approve/complete",
    );
  });

  it("binds in the same callback when the retry picks up the remaining roles", async () => {
    await seedHandoff();
    const graph = await vi.importActual<typeof GraphModule>(
      "~/server/graph/msGraph",
    );
    verifyManagedConsent.mockImplementationOnce(graph.verifyManagedConsent);
    const token = (roles: string[]) => ({
      accessToken: `header.${Buffer.from(JSON.stringify({ oid: "sp", roles })).toString("base64url")}.signature`,
    });
    mintToken
      .mockResolvedValueOnce(token(["LicenseAssignment.Read.All"]))
      .mockResolvedValueOnce(
        token(["LicenseAssignment.Read.All", "User.Read.All"]),
      );

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const completed = expect(
        GET(callback(HOME_TID, HANDOFF)),
      ).rejects.toThrow("redirect:/connect/approve/complete");
      await vi.waitFor(() => expect(mintToken).toHaveBeenCalledTimes(1));
      await vi.advanceTimersByTimeAsync(15_000);
      await completed;
    } finally {
      vi.useRealTimers();
    }

    expect(mintToken).toHaveBeenCalledTimes(2);
    expect(await currentDb.query.msConnections.findFirst()).toMatchObject({
      tenantId: TENANT_ID,
      tid: HOME_TID,
    });
    expect(scheduledWork()).toHaveLength(1);
  });

  it("refuses to take a tenant from another workspace", async () => {
    await seedHandoff();
    await currentDb
      .insert(schema.tenants)
      .values({ tid: HOME_TID, name: "Other Test" });
    await expect(GET(callback(HOME_TID, HANDOFF))).rejects.toThrow(
      "redirect:/connect/approve/error?error=tenant_taken",
    );
    expect(await currentDb.query.consentStates.findFirst()).toMatchObject({
      usedAt: null,
    });
  });

  it.each(["tid", "connection"])(
    "refuses to replace an existing %s",
    async (binding) => {
      await seedHandoff();
      if (binding === "tid") {
        await currentDb.update(schema.tenants).set({ tid: HOME_TID });
      } else {
        await currentDb
          .insert(schema.msConnections)
          .values({ tenantId: TENANT_ID, tid: HOME_TID, mode: "managed" });
      }
      await expect(GET(callback(HOME_TID, HANDOFF))).rejects.toThrow(
        "redirect:/connect/approve/error?error=already_connected",
      );
      expect(await currentDb.query.consentStates.findFirst()).toMatchObject({
        usedAt: null,
      });
    },
  );

  it("runs first sync once when two handoff callbacks arrive together", async () => {
    await seedHandoff();
    const responses = await Promise.allSettled([
      GET(callback(HOME_TID, HANDOFF)),
      GET(callback(HOME_TID, HANDOFF)),
    ]);
    const redirects = responses.map((result) =>
      result.status === "rejected" ? String(result.reason) : "",
    );
    expect(
      redirects.filter((url) => url.endsWith("/connect/approve/complete")),
    ).toHaveLength(1);
    expect(
      redirects.filter((url) =>
        /error=(invalid_state|already_connected)$/.test(url),
      ),
    ).toHaveLength(1);
    expect(scheduledWork()).toHaveLength(1);
  });

  it("rejects a grant and admin proof from a tenant other than the requester’s", async () => {
    await seedHandoff();
    readHandoffProof.mockResolvedValue({
      phase: "grant",
      token: HANDOFF,
      tid: VICTIM_TID,
      oid: APPROVER_OID,
    });
    await expect(GET(callback(VICTIM_TID, HANDOFF))).rejects.toThrow(
      "redirect:/connect/approve/error?error=approval_tenant",
    );
    expect(verifyManagedConsent).not.toHaveBeenCalled();
    expect(await currentDb.query.msConnections.findFirst()).toBeUndefined();
  });

  it("rejects a handoff with no recorded requester tenant", async () => {
    await seedHandoff({ tid: null });
    await expect(GET(callback(HOME_TID, HANDOFF))).rejects.toThrow(
      "redirect:/connect/approve/error?error=approval_tenant",
    );
    expect(verifyManagedConsent).not.toHaveBeenCalled();
  });

  it("rejects a handoff from a requester who lost admin access before binding", async () => {
    await seedHandoff();
    verifyManagedConsent.mockImplementationOnce(async () => {
      await currentDb.update(schema.memberships).set({ role: "viewer" });
      return "verified";
    });
    await expect(GET(callback(HOME_TID, HANDOFF))).rejects.toThrow(
      "redirect:/connect/approve/error?error=not_allowed",
    );
    expect(await currentDb.query.msConnections.findFirst()).toBeUndefined();
    expect(setHandoffCompletion).not.toHaveBeenCalled();
  });

  it("preserves the proof and refuses a throttled callback before checking consent", async () => {
    allowHandoffRequest.mockResolvedValue(false);
    await expect(GET(callback(HOME_TID, HANDOFF))).rejects.toThrow(
      "redirect:/connect/approve/error?error=rate_limited",
    );
    expect(readHandoffProof).not.toHaveBeenCalled();
    expect(clearHandoffProof).not.toHaveBeenCalled();
    expect(verifyManagedConsent).not.toHaveBeenCalled();
  });

  it("keeps the legacy self callback live when the kind column is absent", async () => {
    await seedState();
    await currentDb.execute(sql`alter table consent_states drop column kind`);
    try {
      verifyManagedConsent.mockResolvedValue("verified");
      await expect(GET(callback(HOME_TID))).rejects.toThrow(
        "redirect:/app/connectors/microsoft?status=syncing",
      );
      expect(await currentDb.query.tenants.findFirst()).toMatchObject({
        tid: HOME_TID,
      });
    } finally {
      await currentDb.execute(
        sql`alter table consent_states add column kind text not null default 'self'`,
      );
      await currentDb.execute(
        sql`alter table consent_states add constraint consent_states_kind_check check (kind in ('self', 'handoff'))`,
      );
    }
  });
});

describe("admin-consent callback tenant binding", () => {
  it("refuses a matching tenant the connector app has no consent in", async () => {
    await seedState();
    verifyManagedConsent.mockResolvedValue("not_granted");

    await expect(GET(callback(HOME_TID))).rejects.toThrow(
      /redirect:.*consent_not_granted/,
    );

    const [tenant] = await currentDb
      .select()
      .from(schema.tenants)
      .where(eq(schema.tenants.id, TENANT_ID));
    expect(tenant?.tid ?? null).toBeNull();
    const conns = await currentDb.select().from(schema.msConnections);
    expect(conns).toHaveLength(0);
    const [state] = await currentDb
      .select()
      .from(schema.consentStates)
      .where(eq(schema.consentStates.state, STATE));
    expect(state?.usedAt ?? null).toBeNull();
  });

  it.each([
    { reason: "a different home tenant", tid: HOME_TID },
    { reason: "no recorded home tenant", tid: null },
  ])("rejects a managed self callback with $reason", async ({ tid }) => {
    await seedState(undefined, tid);
    verifyManagedConsent.mockResolvedValue("verified");

    await expect(GET(callback(VICTIM_TID))).rejects.toThrow(
      "redirect:/app/connectors/microsoft?error=not_allowed",
    );

    expect(verifyManagedConsent).not.toHaveBeenCalled();
    expect(await currentDb.query.tenants.findFirst()).toMatchObject({
      tid: null,
    });
    expect(await currentDb.query.msConnections.findMany()).toEqual([]);
    expect(await currentDb.query.consentStates.findFirst()).toMatchObject({
      state: STATE,
      usedAt: null,
    });
  });

  it("binds a case-insensitive tenant match once the connector app confirms consent", async () => {
    await seedState(undefined, HOME_TID.toUpperCase());
    verifyManagedConsent.mockResolvedValue("verified");

    await expect(GET(callback(HOME_TID))).rejects.toThrow(
      /redirect:.*status=syncing/,
    );

    expect(verifyManagedConsent).toHaveBeenCalledWith(
      HOME_TID,
      expect.any(Number),
    );
    const [tenant] = await currentDb
      .select()
      .from(schema.tenants)
      .where(eq(schema.tenants.id, TENANT_ID));
    expect(tenant?.tid).toBe(HOME_TID);
    const conns = await currentDb
      .select()
      .from(schema.msConnections)
      .where(eq(schema.msConnections.tenantId, TENANT_ID));
    expect(conns).toHaveLength(1);
    expect(conns[0]).toMatchObject({ mode: "managed", tid: HOME_TID });
    const state = await currentDb.query.consentStates.findFirst();
    expect(state?.usedAt).toBeInstanceOf(Date);
  });

  it("logs a successful connection at info without a rejection alert", async () => {
    await seedState();
    verifyManagedConsent.mockResolvedValue("verified");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "");
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    try {
      await expect(GET(callback(HOME_TID))).rejects.toThrow(
        /redirect:.*status=syncing/,
      );
      expect(notifyOps).not.toHaveBeenCalled();
      expect(scheduledWork()).toHaveLength(1);
      await scheduledWork()[0]!();
      expect(getOrganizationName).toHaveBeenCalledOnce();
      expect(notifyOps).toHaveBeenCalledWith(
        `workspace ${TENANT_ID} connected its Microsoft tenant, first sync starting`,
        {
          logLevel: "info",
          workspace: { id: TENANT_ID, name: "Contoso Ltd", tid: HOME_TID },
        },
      );
      expect(notifyOps).toHaveBeenCalledBefore(runSync);
      expect(info).toHaveBeenCalledExactlyOnceWith(
        `[ops] workspace ${TENANT_ID} connected its Microsoft tenant, first sync starting`,
      );
      expect(error).not.toHaveBeenCalled();
      expect(rejectionAlerts()).toHaveLength(0);
    } finally {
      info.mockRestore();
      error.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it("notifies ops and starts the first sync when the organization lookup fails", async () => {
    await seedState();
    verifyManagedConsent.mockResolvedValue("verified");
    getOrganizationName.mockRejectedValueOnce(new Error("graph down"));

    await expect(GET(callback(HOME_TID))).rejects.toThrow(
      /redirect:.*status=syncing/,
    );
    expect(scheduledWork()).toHaveLength(1);
    await scheduledWork()[0]!();

    expect(notifyOps).toHaveBeenCalledWith(
      `workspace ${TENANT_ID} connected its Microsoft tenant, first sync starting`,
      {
        logLevel: "info",
        workspace: { id: TENANT_ID, name: undefined, tid: HOME_TID },
      },
    );
    expect(runSync).toHaveBeenCalledOnce();
    expect(notifyOps).toHaveBeenCalledBefore(runSync);
  });
});

describe("admin-consent callback rejection alerts", () => {
  const OTHER_OID = "66666666-6666-6666-6666-00000000000f";
  const OTHER_TENANT_ID = "77777777-7777-7777-7777-000000000010";
  const OTHER_TID = "88888888-8888-8888-8888-000000000011";

  const stateUsed = async () => {
    const [row] = await currentDb
      .select()
      .from(schema.consentStates)
      .where(eq(schema.consentStates.state, STATE));
    return row?.usedAt != null;
  };

  it("alerts the code, workspace and granted tenant without naming the initiator", async () => {
    await seedState();
    verifyManagedConsent.mockResolvedValue("not_granted");

    await expect(GET(callback(HOME_TID))).rejects.toThrow(
      /redirect:.*consent_not_granted/,
    );

    expect(rejectionAlerts()).toHaveLength(1);
    const [text, opts] = rejectionAlerts()[0]!;
    expect(text).toBe(
      `consent callback rejected: consent_not_granted for workspace ${TENANT_ID} (no app-only token for the granted tenant; granted ${HOME_TID})`,
    );
    expect(opts).toEqual({
      key: `consent-callback:${TENANT_ID}:consent_not_granted:no app-only token for the granted tenant`,
      cooldownMs: 15 * 60 * 1000,
    });
    expect(await stateUsed()).toBe(false);
  });

  it("keys a replayed rejection identically so the cooldown holds", async () => {
    await seedState();

    for (const tid of [VICTIM_TID, OTHER_TID]) {
      await expect(GET(callback(tid))).rejects.toThrow(
        /redirect:.*error=not_allowed/,
      );
    }

    const keys = rejectionAlerts().map(([, opts]) => opts);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toEqual(keys[1]);
  });

  it("consumes an explicit decline and reduces Microsoft's error fields to codes", async () => {
    await seedState();
    const query = new URLSearchParams({
      state: STATE,
      error: "access_denied",
      error_description:
        "AADSTS65004: User declined to consent.\r\n<!channel> <https://evil.example|Reconnect> [x](https://evil.example)",
    });

    await expect(GET(callbackWith(query.toString()))).rejects.toThrow(
      /redirect:.*consent_declined/,
    );

    expect(rejectionAlerts()).toHaveLength(1);
    const [text] = rejectionAlerts()[0]!;
    expect(text).toBe(
      `consent callback rejected: consent_declined for workspace ${TENANT_ID} (Microsoft: access_denied AADSTS65004)`,
    );
    expect(await stateUsed()).toBe(true);
    expect(
      await detectConsentStalls(TENANT_ID, Date.now() + 31 * 60_000),
    ).toEqual([]);
  });

  it.each([
    {
      error: "consent_required",
      error_description: "AADSTS65004: Request denied.",
    },
    {
      error: "access_denied",
      error_description: "AADSTS90094: Admin approval required.",
    },
    { error_description: "AADSTS90094: Admin approval required." },
  ])(
    "offers approval immediately and preserves the stall for %j",
    async (params) => {
      await seedState();
      const query = new URLSearchParams({
        state: STATE,
        error_description: params.error_description,
      });
      if (params.error) query.set("error", params.error);
      await expect(GET(callbackWith(query.toString()))).rejects.toThrow(
        `redirect:/app/connectors/microsoft?error=approval_required&approvalWorkspace=${TENANT_ID}`,
      );
      expect(rejectionAlerts()[0]?.[1]).toMatchObject({
        key: `consent-callback:${TENANT_ID}:approval_required:`,
        logLevel: "info",
      });
      expect(await stateUsed()).toBe(false);
      const stalls = await detectConsentStalls(
        TENANT_ID,
        Date.now() + 31 * 60_000,
      );
      expect(stalls.map(({ tenantId }) => tenantId)).toEqual([TENANT_ID]);
    },
  );

  it("keeps an ambiguous denial eligible for a stall", async () => {
    await seedState();
    await expect(
      GET(callbackWith(`state=${STATE}&error=access_denied`)),
    ).rejects.toThrow(/redirect:.*consent_incomplete/);
    expect(await stateUsed()).toBe(false);
  });

  it("keeps self-consent retryable while the app roles propagate", async () => {
    await seedState();
    verifyManagedConsent.mockResolvedValueOnce("pending_roles");
    await expect(GET(callback(HOME_TID))).rejects.toThrow(
      "redirect:/app/connectors/microsoft?error=consent_pending",
    );
    expect(await stateUsed()).toBe(false);
    expect(scheduledWork()).toEqual([]);
  });

  it("does not echo an error value that is not an OAuth code", async () => {
    await seedState();
    const query = new URLSearchParams({
      state: STATE,
      error: `x\n[ops] forged line <!channel> ${"y".repeat(5000)}`,
    });

    await expect(GET(callbackWith(query.toString()))).rejects.toThrow(
      /redirect:.*consent_incomplete/,
    );

    const [text] = rejectionAlerts()[0]!;
    expect(text).toContain("(Microsoft: unrecognized error)");
    expect(text).not.toMatch(/[\r\n<>[\]]/);
    expect(text).not.toContain("forged");
  });

  it("reports a code-like error outside the known codes as unrecognized", async () => {
    await seedState();

    await expect(
      GET(callbackWith(`state=${STATE}&error=alex_example`)),
    ).rejects.toThrow(/redirect:.*consent_incomplete/);

    const [text] = rejectionAlerts()[0]!;
    expect(text).toContain("(Microsoft: unrecognized error)");
    expect(JSON.stringify(rejectionAlerts())).not.toContain("alex");
  });

  it("keeps an AADSTS code when Microsoft sends no error code", async () => {
    await seedState();

    await expect(
      GET(
        callbackWith(
          `state=${STATE}&error_description=${encodeURIComponent("AADSTS65001: Consent is missing.")}`,
        ),
      ),
    ).rejects.toThrow(/redirect:.*consent_incomplete/);

    expect(rejectionAlerts()[0]![0]).toContain("(Microsoft: AADSTS65001)");
  });

  it.each([
    "_ops_ <!channel>@example.com",
    "x`@evil.example",
    "a\nb@example.com",
    `${"a".repeat(65)}@example.com`,
    "[click](https://evil.example)",
    "jane_contoso.com#EXT#@fabrikam.onmicrosoft.com",
  ])("never names the initiator, even as %j", async (email) => {
    await seedState(email);

    await expect(
      GET(callbackWith(`state=${STATE}&error=access_denied`)),
    ).rejects.toThrow(/redirect:.*consent_incomplete/);

    const [text, opts] = rejectionAlerts()[0]!;
    expect(text).not.toContain(email);
    expect(text).not.toContain(OID);
    expect(text).not.toContain(" by ");
    expect(JSON.stringify(opts)).not.toContain(email);
    expect(text).not.toMatch(/[\r\n<>[\]`]/);
  });

  it("alerts a state without a workspace under a literal key", async () => {
    await seedState();
    await currentDb
      .update(schema.consentStates)
      .set({ tenantId: null })
      .where(eq(schema.consentStates.state, STATE));

    await expect(GET(callback(HOME_TID))).rejects.toThrow(
      /redirect:.*error=not_allowed/,
    );

    const [text, opts] = rejectionAlerts()[0]!;
    expect(text).toContain("for workspace unknown (");
    expect(opts).toEqual({
      key: "consent-callback:unknown:not_allowed:state predates Entra sign-in",
      cooldownMs: 15 * 60 * 1000,
    });
    expect(JSON.stringify(rejectionAlerts())).not.toContain(STATE);
  });

  it("alerts an incomplete consent and a malformed tenant", async () => {
    await seedState();

    await expect(
      GET(callbackWith(`state=${STATE}&tenant=${HOME_TID}`)),
    ).rejects.toThrow(/redirect:.*consent_incomplete/);
    await expect(GET(callback("not-a-guid"))).rejects.toThrow(
      /redirect:.*consent_incomplete/,
    );

    const texts = rejectionAlerts().map(([text]) => text);
    expect(texts).toHaveLength(2);
    expect(texts[0]).toMatch(/consent_incomplete for workspace [^(]*$/);
    expect(texts[1]).toContain("(granted tenant is not a GUID)");
    expect(await stateUsed()).toBe(false);
  });

  // Each not_allowed check gets its own reason and dedup key. The first three
  // run before the nonce is consumed and must leave it reusable.
  it.each([
    {
      why: "state predates Entra sign-in",
      consumes: false,
      setup: async () => {
        await currentDb
          .update(schema.consentStates)
          .set({ oid: null })
          .where(eq(schema.consentStates.state, STATE));
      },
    },
    {
      why: "browser session is not the user who started the flow",
      consumes: false,
      setup: async () => {
        auth.mockResolvedValue({ user: { oid: OTHER_OID, isDemo: false } });
      },
    },
    {
      why: "granted tenant is not the initiator's home tenant",
      grantedTid: VICTIM_TID,
      consumes: false,
      setup: async () => {
        env.CONNECTOR_CLIENT_SECRET = undefined;
      },
    },
    {
      why: "not an admin of the active workspace",
      consumes: true,
      setup: async () => {
        apiAccess.mockResolvedValue(null);
      },
    },
    {
      why: "membership is not the user who started the flow",
      consumes: true,
      setup: async () => {
        apiAccess.mockResolvedValue({
          user: { oid: OID, isDemo: false },
          tenant: { id: TENANT_ID, tid: null, isDemo: false },
          membership: { oid: OTHER_OID, tenantId: TENANT_ID },
        });
      },
    },
    {
      why: "active workspace is not the one the flow started from",
      consumes: true,
      setup: async () => {
        apiAccess.mockResolvedValue({
          user: { oid: OID, isDemo: false },
          tenant: { id: OTHER_TENANT_ID, tid: null, isDemo: false },
          membership: { oid: OID, tenantId: OTHER_TENANT_ID },
        });
      },
    },
  ])(
    "alerts not_allowed: $why",
    async ({ why, grantedTid = HOME_TID, consumes, setup }) => {
      await seedState();
      verifyManagedConsent.mockResolvedValue("verified");
      await setup();

      await expect(GET(callback(grantedTid))).rejects.toThrow(
        /redirect:.*error=not_allowed/,
      );

      expect(rejectionAlerts()).toHaveLength(1);
      const [text, opts] = rejectionAlerts()[0]!;
      expect(text).toBe(
        `consent callback rejected: not_allowed for workspace ${TENANT_ID} (${why})`,
      );
      expect(opts).toEqual({
        key: `consent-callback:${TENANT_ID}:not_allowed:${why}`,
        cooldownMs: 15 * 60 * 1000,
      });
      expect(await stateUsed()).toBe(consumes);
      expect(runSync).not.toHaveBeenCalled();
    },
  );

  it("alerts a tenant already bound to another workspace", async () => {
    await seedState();
    await currentDb
      .insert(schema.tenants)
      .values({ id: OTHER_TENANT_ID, name: "Other", tid: HOME_TID });
    verifyManagedConsent.mockResolvedValue("verified");

    await expect(GET(callback(HOME_TID))).rejects.toThrow(
      /redirect:.*tenant_taken/,
    );

    const [text] = rejectionAlerts()[0]!;
    expect(text).toContain(
      `(granted tenant belongs to another workspace; granted ${HOME_TID}, owner ${OTHER_TENANT_ID})`,
    );
  });

  it("alerts a workspace already bound to a different tenant", async () => {
    await seedState();
    verifyManagedConsent.mockResolvedValue("verified");
    apiAccess.mockResolvedValue({
      user: { oid: OID, isDemo: false },
      tenant: { id: TENANT_ID, tid: OTHER_TID, isDemo: false },
      membership: { oid: OID, tenantId: TENANT_ID },
    });

    await expect(GET(callback(HOME_TID))).rejects.toThrow(
      /redirect:.*already_connected/,
    );

    const [text] = rejectionAlerts()[0]!;
    expect(text).toContain(
      `(workspace is bound to a different tenant; bound ${OTHER_TID}, granted ${HOME_TID})`,
    );
  });

  it("alerts an expired state", async () => {
    await seedState();
    await currentDb
      .update(schema.consentStates)
      .set({ createdAt: new Date(Date.now() - 16 * 60 * 1000) })
      .where(eq(schema.consentStates.state, STATE));

    await expect(GET(callback(HOME_TID))).rejects.toThrow(
      /redirect:.*expired_state/,
    );

    expect(rejectionAlerts()).toHaveLength(1);
    const [text, opts] = rejectionAlerts()[0]!;
    expect(text).toBe(
      `consent callback rejected: expired_state for workspace ${TENANT_ID}`,
    );
    expect(opts).toEqual({
      key: `consent-callback:${TENANT_ID}:expired_state:`,
      cooldownMs: 15 * 60 * 1000,
    });
    expect(await stateUsed()).toBe(false);
  });

  it("stays silent for a missing or unknown state", async () => {
    await seedState();

    await expect(GET(callbackWith("tenant=x"))).rejects.toThrow(
      /redirect:.*missing_state/,
    );
    await expect(
      GET(callbackWith(`state=${crypto.randomUUID()}&admin_consent=True`)),
    ).rejects.toThrow(/redirect:.*invalid_state/);

    expect(notifyOps).not.toHaveBeenCalled();
  });

  it("stays silent when a consumed state is replayed", async () => {
    await seedState();
    verifyManagedConsent.mockResolvedValue("verified");

    await expect(GET(callback(HOME_TID))).rejects.toThrow(
      /redirect:.*status=syncing/,
    );
    await expect(GET(callback(HOME_TID))).rejects.toThrow(
      /redirect:.*invalid_state/,
    );

    expect(rejectionAlerts()).toHaveLength(0);
  });

  it("stays silent for the loser of a concurrent duplicate callback", async () => {
    await seedState();
    // Both callbacks pass every pre-consume check before either consumes.
    verifyManagedConsent.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve("verified"), 20)),
    );

    const results = await Promise.allSettled([
      GET(callback(HOME_TID)),
      GET(callback(HOME_TID)),
    ]);

    const redirects = results
      .map((r) => (r.status === "rejected" ? String(r.reason) : ""))
      .sort();
    expect(redirects).toEqual([
      expect.stringMatching(/error=invalid_state/),
      expect.stringMatching(/status=syncing/),
    ]);
    expect(verifyManagedConsent).toHaveBeenCalledTimes(2);
    expect(rejectionAlerts()).toHaveLength(0);
  });
});
