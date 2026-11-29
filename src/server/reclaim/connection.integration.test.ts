import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AccessContext } from "~/server/access";
import { decryptSecret } from "~/server/crypto";
import * as schema from "~/server/db/schema";
import { entitlementOf } from "~/server/entitlement";
import { freshDb, seedTenant, type TestDb } from "~/server/mcp/testHarness";
import type * as GraphModule from "./graph";
import { ReclaimError, type ReclaimCredential } from "./graph";

/**
 * The reclaim connection against a real database: who may grant, change and
 * remove write access, and what the consent callback accepts. Only the access
 * layer and the Microsoft token check are fixtures.
 */

const TID = "11111111-2222-3333-4444-555555555555";
const APP = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const CONNECTOR_APP = "99999999-8888-7777-6666-555555555555";

let currentDb: TestDb;
let tenant: schema.TenantRow;
let member: {
  role: "viewer" | "admin" | "owner";
  isDemo: boolean;
  plan: "free" | "pro";
};

// The configured app origin; a test sets the hosted apex to check that the
// consent flow still uses the www origin its app registration lists.
let appBase = "https://licensemeter.test";

vi.mock("~/env", async () => {
  const { canonicalHostedOrigin } = await import("~/lib/publicSiteOrigin");
  return {
    env: {
      NODE_ENV: "test",
      AUTH_SECRET: "test-secret-test-secret-test-secret",
      CONNECTOR_CLIENT_ID: "99999999-8888-7777-6666-555555555555",
      RECLAIM_CLIENT_ID: "12121212-3434-5656-7878-909090909090",
      RECLAIM_CLIENT_SECRET: "managed-secret",
    },
    byoConnectorEnabled: () => true,
    appBaseUrl: () => appBase,
    siteUrl: () => appBase,
    reclaimOrigin: () => canonicalHostedOrigin(appBase),
  };
});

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

let rateLimited = false;
vi.mock("~/server/rateLimit", () => ({
  rateLimitDurable: () => Promise.resolve(!rateLimited),
}));

let sameOrigin = true;
vi.mock("~/server/auth/origin", () => ({ isSameOrigin: () => sameOrigin }));

const verifyMock = vi.fn((_cred: ReclaimCredential, _waits?: number[]) =>
  Promise.resolve(),
);
vi.mock("./graph", async (original) => ({
  ...(await original<typeof GraphModule>()),
  verifyReclaimCredential: (cred: ReclaimCredential, waits?: number[]) =>
    verifyMock(cred, waits),
}));

const RANK = { viewer: 0, admin: 1, owner: 2 } as const;

let oid = "user_1";
const context = () =>
  ({
    user: {
      oid,
      tid: TID,
      upn: "a@a.example",
      name: "A",
      isDemo: member.isDemo,
    },
    tenant: { ...tenant, isDemo: member.isDemo },
    membership: { id: "m1", role: member.role, email: "a@a.example" },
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

const {
  connectReclaimByo,
  disconnectReclaim,
  setReclaimApprovalMode,
  verifyReclaimConsent,
} = await import("~/app/app/(dash)/reclaim/actions");
const { POST: start } = await import("~/app/api/connect/reclaim/start/route");
const { GET: callback } =
  await import("~/app/api/connect/reclaim/callback/route");

const byoForm = (overrides: Record<string, string> = {}) => {
  const data = new FormData();
  data.set("appClientId", APP);
  data.set("credType", "secret");
  data.set("secret", "s3cret-value");
  data.set("noRoles", "on");
  for (const [k, v] of Object.entries(overrides)) data.set(k, v);
  return data;
};

const row = () =>
  currentDb.query.reclaimConnections.findFirst({
    where: eq(schema.reclaimConnections.tenantId, tenant.id),
  });

const audits = async () =>
  (await currentDb.query.auditLog.findMany()).map((a) => a.action);

beforeEach(async () => {
  currentDb = await freshDb();
  tenant = await seedTenant(currentDb, 1, { tid: TID });
  member = { role: "owner", isDemo: false, plan: "pro" };
  oid = "user_1";
  rateLimited = false;
  sameOrigin = true;
  appBase = "https://licensemeter.test";
  verifyMock.mockReset();
  verifyMock.mockResolvedValue(undefined);
});

describe("connectReclaimByo", () => {
  it("stores the encrypted secret only after the token check passes", async () => {
    expect(await connectReclaimByo(byoForm())).toEqual({ ok: true });
    const stored = await row();
    expect(stored).toMatchObject({
      mode: "byo",
      tid: TID,
      appClientId: APP,
      credType: "secret",
      approvalMode: "two_person",
    });
    expect(stored?.consentedAt).toBeInstanceOf(Date);
    expect(stored?.secretEnc).not.toContain("s3cret-value");
    expect(
      decryptSecret(stored!.secretEnc!, `${tenant.id}:reclaim:secretEnc`),
    ).toBe("s3cret-value");
    expect(verifyMock.mock.calls[0]?.[0]).toMatchObject({
      mode: "byo",
      tid: TID,
      clientId: APP,
    });
    expect(await audits()).toEqual(["reclaim_connected"]);
  });

  it("stores nothing when Microsoft refuses the app", async () => {
    verifyMock.mockRejectedValue(
      new ReclaimError("extra", ["User.ReadWrite.All"]),
    );
    const res = await connectReclaimByo(byoForm());
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("User.ReadWrite.All");
    expect(await row()).toBeUndefined();
  });

  it("refuses the connector, sign-in or metering app", async () => {
    const res = await connectReclaimByo(
      byoForm({ appClientId: CONNECTOR_APP }),
    );
    expect(res.ok).toBe(false);
    await currentDb.insert(schema.msConnections).values({
      tenantId: tenant.id,
      mode: "byo",
      tid: TID,
      appClientId: APP,
      credType: "secret",
      secretEnc: "enc",
    });
    expect((await connectReclaimByo(byoForm())).ok).toBe(false);
    expect(verifyMock).not.toHaveBeenCalled();
    expect(await row()).toBeUndefined();
  });

  it("is for Owners on a plan with reclaim, outside the demo", async () => {
    member.role = "admin";
    expect((await connectReclaimByo(byoForm())).ok).toBe(false);
    member = { role: "owner", isDemo: false, plan: "free" };
    expect((await connectReclaimByo(byoForm())).ok).toBe(false);
    member = { role: "owner", isDemo: true, plan: "pro" };
    expect((await connectReclaimByo(byoForm())).ok).toBe(false);
    expect(verifyMock).not.toHaveBeenCalled();
    expect(await row()).toBeUndefined();
  });

  it("needs a connected Microsoft tenant", async () => {
    await currentDb
      .update(schema.tenants)
      .set({ tid: null })
      .where(eq(schema.tenants.id, tenant.id));
    tenant = { ...tenant, tid: null };
    expect((await connectReclaimByo(byoForm())).ok).toBe(false);
  });
});

describe("approval mode and disconnect", () => {
  beforeEach(async () => {
    await connectReclaimByo(byoForm());
  });

  it("lets only an Owner change the approval rule, with an audit entry", async () => {
    member.role = "admin";
    expect((await setReclaimApprovalMode("single_admin")).ok).toBe(false);
    member.role = "owner";
    expect(await setReclaimApprovalMode("single_admin")).toEqual({ ok: true });
    expect((await row())?.approvalMode).toBe("single_admin");
    expect((await setReclaimApprovalMode("anyone" as "two_person")).ok).toBe(
      false,
    );
    expect(await audits()).toContain("reclaim_approval_mode_changed");
  });

  it("lets an Admin remove write access, also after a downgrade", async () => {
    member = { role: "viewer", isDemo: false, plan: "pro" };
    expect((await disconnectReclaim()).ok).toBe(false);
    member = { role: "admin", isDemo: false, plan: "free" };
    expect(await disconnectReclaim()).toEqual({ ok: true });
    expect(await row()).toBeUndefined();
    expect(await audits()).toContain("reclaim_disconnected");
  });
});

describe("managed consent callback", () => {
  const seedManaged = async () => {
    const [connection] = await currentDb
      .insert(schema.reclaimConnections)
      .values({ tenantId: tenant.id, mode: "managed", tid: TID })
      .returning();
    const state = crypto.randomUUID();
    await currentDb.insert(schema.reclaimConsentStates).values({
      state,
      tenantId: tenant.id,
      connectionId: connection!.id,
      oid: "user_1",
      tid: TID,
    });
    return state;
  };
  const call = (params: Record<string, string>) =>
    callback({
      nextUrl: new URL(
        `https://licensemeter.test/api/connect/reclaim/callback?${new URLSearchParams(params)}`,
      ),
    } as never);

  it("connects once the token proves consent, and consumes the state", async () => {
    const state = await seedManaged();
    const res = await call({ state, tenant: TID, admin_consent: "True" });
    expect(res.headers.get("location")).toContain("connected=1");
    expect((await row())?.consentedAt).toBeInstanceOf(Date);
    expect(verifyMock.mock.calls[0]?.[0]).toEqual({
      mode: "managed",
      tid: TID,
    });
    expect(await currentDb.query.reclaimConsentStates.findMany()).toEqual([]);
    const again = await call({ state, tenant: TID, admin_consent: "True" });
    expect(again.headers.get("location")).toContain("error=invalid_state");
  });

  it("returns to the www reclaim page when APP_BASE_URL names the apex", async () => {
    appBase = "https://licensemeter.com";
    const state = await seedManaged();
    const res = await call({ state, tenant: TID, admin_consent: "True" });
    expect(res.headers.get("location")).toBe(
      "https://www.licensemeter.com/app/reclaim?connected=1",
    );
  });

  it("refuses another tenant without asking Microsoft", async () => {
    const state = await seedManaged();
    const res = await call({
      state,
      tenant: "00000000-0000-0000-0000-000000000000",
      admin_consent: "True",
    });
    expect(res.headers.get("location")).toContain("error=wrong_tenant");
    expect(verifyMock).not.toHaveBeenCalled();
    expect((await row())?.consentedAt).toBeNull();
  });

  it("keeps the connection unverified when the token lacks the permission", async () => {
    verifyMock.mockRejectedValue(new ReclaimError("consent"));
    const state = await seedManaged();
    const res = await call({ state, tenant: TID, admin_consent: "True" });
    expect(res.headers.get("location")).toContain("error=consent");
    expect(await row()).toMatchObject({
      consentedAt: null,
      lastVerifyError: "consent",
    });
  });

  it("is bound to the Owner who started it", async () => {
    const state = await seedManaged();
    member.role = "admin";
    const res = await call({ state, tenant: TID, admin_consent: "True" });
    expect(res.headers.get("location")).toContain("error=owner_required");
    expect(verifyMock).not.toHaveBeenCalled();
  });

  it("can be finished later with Verify consent", async () => {
    await seedManaged();
    expect(await verifyReclaimConsent()).toEqual({ ok: true });
    expect((await row())?.consentedAt).toBeInstanceOf(Date);
    expect(await audits()).toEqual(["reclaim_connected"]);
  });
});

describe("managed consent start", () => {
  const post = async () =>
    (
      await start(
        new Request("https://licensemeter.test/x", { method: "POST" }),
      )
    ).headers.get("location") ?? "";

  it("creates the managed row and a state bound to the Owner, then sends them to Microsoft", async () => {
    const location = await post();
    const url = new URL(location);
    expect(url.host).toBe("login.microsoftonline.com");
    expect(url.pathname).toBe(`/${TID}/v2.0/adminconsent`);
    expect(url.searchParams.get("client_id")).toBe(
      "12121212-3434-5656-7878-909090909090",
    );
    const [state] = await currentDb.query.reclaimConsentStates.findMany();
    expect(state).toMatchObject({ oid: "user_1", tid: TID });
    expect(url.searchParams.get("state")).toBe(state!.state);
    expect((await row())?.consentedAt).toBeNull();
    // A second start reuses the row.
    await post();
    expect(await currentDb.query.reclaimConnections.findMany()).toHaveLength(1);
  });

  it("sends Microsoft the www callback even when APP_BASE_URL names the apex", async () => {
    // Production sets APP_BASE_URL to the apex, which only redirects to www;
    // the reclaim app registration lists the www callback alone, so an apex
    // redirect_uri fails with AADSTS50011.
    appBase = "https://licensemeter.com";
    const location =
      (
        await start(
          new Request("https://licensemeter.com/x", { method: "POST" }),
        )
      ).headers.get("location") ?? "";
    expect(new URL(location).searchParams.get("redirect_uri")).toBe(
      "https://www.licensemeter.com/api/connect/reclaim/callback",
    );
    // Errors land on www too.
    member.role = "admin";
    expect(await post()).toBe(
      "https://www.licensemeter.com/app/reclaim?error=owner_required",
    );
  });

  it("keeps a self-hosted APP_BASE_URL as the callback origin", async () => {
    appBase = "https://licenses.example.org";
    const location = await post();
    expect(new URL(location).searchParams.get("redirect_uri")).toBe(
      "https://licenses.example.org/api/connect/reclaim/callback",
    );
  });

  it("refuses non-Owners, Free, the demo, other origins and a missing tenant", async () => {
    member.role = "admin";
    expect(await post()).toContain("error=owner_required");
    member = { role: "owner", isDemo: false, plan: "free" };
    expect(await post()).toContain("error=plan_required");
    member = { role: "owner", isDemo: true, plan: "pro" };
    expect(await post()).toContain("error=demo");
    member = { role: "owner", isDemo: false, plan: "pro" };
    rateLimited = true;
    expect(await post()).toContain("error=rate_limited");
    rateLimited = false;
    sameOrigin = false;
    expect(
      (await start(new Request("https://x.test", { method: "POST" }))).status,
    ).toBe(403);
    sameOrigin = true;
    tenant = { ...tenant, tid: null };
    expect(await post()).toContain("error=microsoft_first");
    expect(await row()).toBeUndefined();
  });

  it("does not replace a connected own app", async () => {
    await connectReclaimByo(byoForm());
    expect(await post()).toContain("error=byo_connected");
    expect((await row())?.mode).toBe("byo");
  });

  it("lets an unfinished managed consent give way to your own app", async () => {
    await post();
    expect(await connectReclaimByo(byoForm())).toEqual({ ok: true });
    expect((await row())?.mode).toBe("byo");
    expect(await currentDb.query.reclaimConsentStates.findMany()).toEqual([]);
  });
});

describe("managed consent edge cases", () => {
  const begin = async () => {
    await start(new Request("https://licensemeter.test/x", { method: "POST" }));
    const [state] = await currentDb.query.reclaimConsentStates.findMany();
    return state!.state;
  };
  const call = (params: Record<string, string>) =>
    callback({
      nextUrl: new URL(
        `https://licensemeter.test/api/connect/reclaim/callback?${new URLSearchParams(params)}`,
      ),
    } as never);

  it("is bound to the Owner who started it, not any Owner", async () => {
    const state = await begin();
    oid = "other_owner";
    const res = await call({ state, tenant: TID, admin_consent: "True" });
    expect(res.headers.get("location")).toContain("error=invalid_state");
    expect(verifyMock).not.toHaveBeenCalled();
  });

  it("ends a declined consent and connects nothing", async () => {
    const state = await begin();
    const res = await call({ state, error: "access_denied" });
    expect(res.headers.get("location")).toContain("error=consent_declined");
    expect(await currentDb.query.reclaimConsentStates.findMany()).toEqual([]);
    expect((await row())?.consentedAt).toBeNull();
  });

  it("refuses the demo and Free in the callback", async () => {
    const state = await begin();
    member = { role: "owner", isDemo: true, plan: "pro" };
    expect(
      (await call({ state, tenant: TID, admin_consent: "True" })).headers.get(
        "location",
      ),
    ).toContain("error=demo");
    member = { role: "owner", isDemo: false, plan: "free" };
    expect(
      (await call({ state, tenant: TID, admin_consent: "True" })).headers.get(
        "location",
      ),
    ).toContain("error=plan_required");
    expect(verifyMock).not.toHaveBeenCalled();
  });

  it("records why Verify consent failed", async () => {
    await begin();
    verifyMock.mockRejectedValue(new ReclaimError("directory_role", ["x"]));
    const res = await verifyReclaimConsent();
    expect(res.ok).toBe(false);
    expect(await row()).toMatchObject({
      consentedAt: null,
      lastVerifyError: "directory_role",
    });
  });

  it("needs a verified connection before the approval rule can change", async () => {
    await begin();
    expect((await setReclaimApprovalMode("single_admin")).ok).toBe(false);
    expect((await row())?.approvalMode).toBe("two_person");
  });
});

describe("binding checks after review", () => {
  const post = async () =>
    (
      await start(
        new Request("https://licensemeter.test/x", { method: "POST" }),
      )
    ).headers.get("location") ?? "";

  it("never sends the connector's own app to write consent", async () => {
    await currentDb.insert(schema.msConnections).values({
      tenantId: tenant.id,
      mode: "byo",
      tid: TID,
      appClientId: "12121212-3434-5656-7878-909090909090",
      credType: "secret",
      secretEnc: "enc",
    });
    expect(await post()).toContain("error=configuration");
    expect(await currentDb.query.reclaimConsentStates.findMany()).toEqual([]);
  });

  it("keeps the first connection date and logs one connect for two consents", async () => {
    await post();
    await post();
    const states = await currentDb.query.reclaimConsentStates.findMany();
    expect(states).toHaveLength(2);
    const call = (state: string) =>
      callback({
        nextUrl: new URL(
          `https://licensemeter.test/api/connect/reclaim/callback?${new URLSearchParams({ state, tenant: TID, admin_consent: "True" })}`,
        ),
      } as never);
    await call(states[0]!.state);
    const first = (await row())?.consentedAt;
    await call(states[1]!.state);
    expect((await row())?.consentedAt).toEqual(first);
    expect(await audits()).toEqual(["reclaim_connected"]);
  });

  it("treats a connection whose last check found extra power as not ready", async () => {
    await connectReclaimByo(byoForm());
    await currentDb
      .update(schema.reclaimConnections)
      .set({ lastVerifyError: "directory_role" });
    expect((await setReclaimApprovalMode("single_admin")).ok).toBe(false);
    await currentDb
      .update(schema.reclaimConnections)
      .set({ lastVerifyError: "unavailable" });
    expect(await setReclaimApprovalMode("single_admin")).toEqual({ ok: true });
  });

  it("does not bring back a connection disconnected while the new app was checked", async () => {
    await connectReclaimByo(byoForm());
    verifyMock.mockImplementationOnce(async () => {
      // An Admin disconnects while Microsoft is being asked.
      await currentDb.delete(schema.reclaimConnections);
    });
    const res = await connectReclaimByo(byoForm({ secret: "rotated" }));
    expect(res.ok).toBe(false);
    expect(await row()).toBeUndefined();
  });

  it("needs the Owner to confirm the app holds no Entra role, and logs it", async () => {
    const unticked = byoForm();
    unticked.delete("noRoles");
    for (const form of [unticked, byoForm({ noRoles: "" })]) {
      const res = await connectReclaimByo(form);
      expect(res).toEqual({
        ok: false,
        error: "Confirm that the app has no Microsoft Entra role assignments.",
      });
    }
    // Refused before Microsoft is asked or anything is stored.
    expect(verifyMock).not.toHaveBeenCalled();
    expect(await row()).toBeUndefined();
    expect(await currentDb.query.auditLog.findMany()).toEqual([]);

    const before = Date.now();
    expect(await connectReclaimByo(byoForm())).toEqual({ ok: true });
    const [entry] = await currentDb.query.auditLog.findMany();
    // Who, when and for which app.
    expect(entry).toMatchObject({
      action: "reclaim_connected",
      actorEmail: "a@a.example",
      detail: {
        mode: "byo",
        credType: "secret",
        appClientId: APP,
        noRoleAssignmentsConfirmed: true,
      },
    });
    expect(entry!.actorOid.length).toBeGreaterThan(0);
    expect(entry!.createdAt.getTime()).toBeGreaterThanOrEqual(before - 1_000);
  });

  it("never connects the app without the confirmation record", async () => {
    // The activity log refuses the write: the connection must roll back.
    await currentDb.execute(sql`
      create function refuse_audit() returns trigger language plpgsql as $$
      begin raise exception 'audit unavailable'; end $$`);
    await currentDb.execute(sql`
      create trigger refuse_audit before insert on audit_log
      for each row execute function refuse_audit()`);
    expect(await connectReclaimByo(byoForm())).toEqual({
      ok: false,
      error: "Could not save the app. Nothing was saved. Try again.",
    });
    expect(await row()).toBeUndefined();
  });
});
