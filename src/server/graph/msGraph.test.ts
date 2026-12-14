import { afterEach, describe, expect, it, vi } from "vitest";
import { GROUP_READ_SCOPE } from "~/lib/licenseGroups";
import { CONNECTOR_SCOPES } from "~/lib/scopes";

const { mocks } = vi.hoisted(() => ({
  mocks: {
    // One token per call, standing in for Entra. The mocked client caches per
    // instance, so constructing a fresh client really does mint again.
    mint: vi.fn(),
    clientsCreated: 0,
  },
}));

vi.mock("@azure/msal-node", () => ({
  ConfidentialClientApplication: class {
    private cached: string | undefined;
    constructor() {
      mocks.clientsCreated += 1;
    }
    async acquireTokenByClientCredential(): Promise<{ accessToken: string }> {
      if (this.cached === undefined) {
        const result = (await mocks.mint()) as { accessToken: string };
        this.cached = result.accessToken;
      }
      return { accessToken: this.cached };
    }
  },
}));

vi.mock("~/env", () => ({
  env: {
    NODE_ENV: "test",
    CONNECTOR_CLIENT_ID: "connector-client-id",
    CONNECTOR_CLIENT_SECRET: "connector-client-secret",
  },
}));

import {
  DelegatedGraphClient,
  MsGraphClient,
  parseRetryAfter,
  verifyManagedConsent,
  verifyMsCredential,
} from "./msGraph";
import { GraphHttpError, type GraphClient } from "./types";

const NOW = Date.parse("2026-09-18T12:00:00Z");

/**
 * When admin consent lands, the connector app's service principal can take a
 * minute to appear. Until then Entra mints an app-only token without the `oid`
 * claim and Graph rejects it with Authorization_IdentityNotFound ("The identity
 * of the calling application could not be established"). The sync waits for the
 * identity, the consent probe waits through a token-endpoint propagation error
 * but accepts an issued token with the required roles, and a test connection
 * answers immediately.
 */

const b64 = (value: unknown): string =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

const appJwt = (payload: Record<string, unknown>): string =>
  `${b64({ alg: "none", typ: "JWT" })}.${b64(payload)}.signature`;

const withoutOid = (): string => appJwt({ roles: [] });
const withOid = (): string =>
  appJwt({ oid: "service-principal-oid", roles: [] });

const managedCred = (tid: string) => ({ mode: "managed" as const, tid });

it("batches group metadata reads and retries only throttled subrequests", async () => {
  const first = "00000000-0000-4000-8000-000000000033";
  const second = "00000000-0000-4000-8000-000000000034";
  mocks.mint.mockResolvedValue({
    accessToken: appJwt({ oid: "sp", roles: ["GroupMember.Read.All"] }),
  });
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        responses: [
          {
            id: first,
            status: 200,
            body: { id: first, isAssignableToRole: true },
          },
          { id: second, status: 429, headers: { "Retry-After": "0" } },
        ],
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        responses: [
          {
            id: second,
            status: 200,
            body: { id: second, groupTypes: ["Unified"] },
          },
        ],
      }),
    );
  vi.stubGlobal("fetch", fetchMock);
  const client = new MsGraphClient(managedCred("classify-groups"));
  const result = await client.getLicenseGroupKinds(
    [first, second],
    Date.now() + 10_000,
  );
  expect(result.kinds).toEqual(
    new Map([
      [first, "role_assignable"],
      [second, "microsoft365"],
    ]),
  );
  expect(fetchMock.mock.calls[0]?.[0]).toBe(
    "https://graph.microsoft.com/v1.0/$batch",
  );
  expect(JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string)).toEqual({
    requests: [
      {
        id: second,
        method: "GET",
        url: `/groups/${second}?$select=id,groupTypes,membershipRule,onPremisesSyncEnabled,isAssignableToRole,mailEnabled,securityEnabled`,
      },
    ],
  });
});

it("bounds transitive membership and never reads it without the connector role", async () => {
  const group = "00000000-0000-4000-8000-000000000035";
  const member = "00000000-0000-4000-8000-000000000036";
  const next = "https://graph.microsoft.com/v1.0/groups/next";
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({ value: [{ id: member }], "@odata.nextLink": next }),
    )
    .mockResolvedValueOnce(Response.json({ value: [] }))
    .mockResolvedValueOnce(
      Response.json({
        value: Array.from({ length: 20_001 }, () => ({ id: member })),
      }),
    );
  vi.stubGlobal("fetch", fetchMock);
  mocks.mint.mockResolvedValue({
    accessToken: appJwt({ oid: "sp", roles: [] }),
  });
  const denied = new MsGraphClient(managedCred("group-role-missing"));
  expect(
    await denied.getExcludedGroupMembers([group], Date.now() + 10_000),
  ).toEqual({ reason: "group_scope_missing" });
  expect(fetchMock).not.toHaveBeenCalled();
  mocks.mint.mockResolvedValue({
    accessToken: appJwt({ oid: "sp", roles: ["GroupMember.Read.All"] }),
  });
  const client = new MsGraphClient(managedCred("group-role-present"));
  expect(
    await client.getExcludedGroupMembers([group], Date.now() + 10_000),
  ).toEqual({ users: new Set([member]) });
  expect(fetchMock.mock.calls[1]?.[0]).toBe(next);
  expect(
    await client.getExcludedGroupMembers([group], Date.now() + 10_000),
  ).toEqual({ reason: "group_member_limit" });
});

const stubSkusFetch = () =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ value: [] })),
  );

/**
 * Graph's answer to a token whose roles claim lacks the permission, as
 * returned by GET /v1.0/subscribedSkus app-only (verified 2026-11-03).
 */
const deniedResponse = (): Response =>
  new Response(
    JSON.stringify({
      error: {
        code: "Authorization_RequestDenied",
        message: "Insufficient privileges to complete the operation.",
      },
    }),
    { status: 403, headers: { "content-type": "application/json" } },
  );

// Well past the full 15s + 30s + 45s propagation schedule.
const advancePastPropagation = () => vi.advanceTimersByTimeAsync(120_000);

afterEach(() => {
  mocks.mint.mockReset();
  mocks.clientsCreated = 0;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("parseRetryAfter", () => {
  it("reads delta-seconds", () => {
    expect(parseRetryAfter("2", NOW)).toBe(2000);
    expect(parseRetryAfter(" 7 ", NOW)).toBe(7000);
    expect(parseRetryAfter("0", NOW)).toBe(0);
  });

  it("reads an HTTP-date relative to now", () => {
    expect(parseRetryAfter("Fri, 18 Sep 2026 12:00:05 GMT", NOW)).toBe(5000);
    // A date in the past means retry immediately, never a negative sleep.
    expect(parseRetryAfter("Fri, 18 Sep 2026 11:59:00 GMT", NOW)).toBe(0);
  });

  it("clamps to 30 seconds", () => {
    expect(parseRetryAfter("120", NOW)).toBe(30_000);
    expect(parseRetryAfter("Fri, 18 Sep 2026 13:00:00 GMT", NOW)).toBe(30_000);
  });

  it("returns null for absent or unparsable headers so callers use a default", () => {
    expect(parseRetryAfter(null, NOW)).toBeNull();
    expect(parseRetryAfter("", NOW)).toBeNull();
    expect(parseRetryAfter("soon", NOW)).toBeNull();
    expect(parseRetryAfter("NaN", NOW)).toBeNull();
    expect(parseRetryAfter("-5", NOW)).toBeNull();
  });
});

describe("service principal propagation on the sync path", () => {
  it("fails on the first token rejection when propagation waits are disabled", async () => {
    const error = new Error(
      "AADSTS7000229: missing service principal in the tenant",
    );
    mocks.mint.mockRejectedValue(error);
    const client = new MsGraphClient(
      managedCred(crypto.randomUUID()),
      undefined,
      { waits: [] },
    );

    await expect(client.getSubscribedSkus()).rejects.toThrow(error.message);
    expect(mocks.mint).toHaveBeenCalledTimes(1);
  });

  it("discards the identity-less token, mints a fresh one and finishes the sync", async () => {
    vi.useFakeTimers();
    stubSkusFetch();
    mocks.mint
      .mockResolvedValueOnce({ accessToken: withoutOid() })
      .mockResolvedValueOnce({ accessToken: withOid() });

    const client = new MsGraphClient(
      managedCred("11111111-1111-1111-1111-111111111111"),
    );
    const pending = client.getSubscribedSkus();
    await advancePastPropagation();

    await expect(pending).resolves.toEqual([]);
    expect(mocks.mint).toHaveBeenCalledTimes(2);
    // A second client was built: the first, with its cached bad token, was dropped.
    expect(mocks.clientsCreated).toBe(2);
  });

  it("surfaces the identity error once the waits are exhausted, leaving no cached token", async () => {
    vi.useFakeTimers();
    stubSkusFetch();
    mocks.mint.mockResolvedValue({ accessToken: withoutOid() });

    const cred = managedCred("22222222-2222-2222-2222-222222222222");
    const pending = new MsGraphClient(cred).getSubscribedSkus();
    const assertion = expect(pending).rejects.toThrow(
      "The identity of the calling application could not be established",
    );
    await advancePastPropagation();
    await assertion;

    expect(mocks.mint).toHaveBeenCalledTimes(4);
    expect(mocks.clientsCreated).toBe(4);

    // The rejected client was not left cached: the next call builds a fresh one.
    await verifyMsCredential(cred);
    expect(mocks.clientsCreated).toBe(5);
  });

  it("retries when Graph itself rejects the app identity", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => {
      if (fetchMock.mock.calls.length === 1) {
        return new Response(
          JSON.stringify({
            error: {
              code: "Authorization_IdentityNotFound",
              message:
                "The identity of the calling application could not be established.",
            },
          }),
          { status: 401, headers: { "content-type": "application/json" } },
        );
      }
      return Response.json({ value: [] });
    });
    vi.stubGlobal("fetch", fetchMock);
    mocks.mint.mockResolvedValue({ accessToken: withOid() });

    const client = new MsGraphClient(
      managedCred("77777777-7777-7777-7777-777777777777"),
    );
    const pending = client.getSubscribedSkus();
    await advancePastPropagation();

    await expect(pending).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(mocks.clientsCreated).toBe(2);
  });

  it("evicts the client even when a Graph identity rejection persists", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: {
                code: "Authorization_IdentityNotFound",
                message:
                  "The identity of the calling application could not be established.",
              },
            }),
            { status: 401, headers: { "content-type": "application/json" } },
          ),
      ),
    );
    mocks.mint.mockResolvedValue({ accessToken: withOid() });

    const cred = managedCred("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa");
    const pending = new MsGraphClient(cred).getSubscribedSkus();
    const assertion = expect(pending).rejects.toThrow(
      "The identity of the calling application could not be established",
    );
    await advancePastPropagation();
    await assertion;

    // Initial attempt plus the two Graph waits.
    expect(mocks.clientsCreated).toBe(3);

    // The rejected client was not left cached: the next call builds a fresh one.
    await verifyMsCredential(cred);
    expect(mocks.clientsCreated).toBe(4);
  });

  it("re-mints and retries the SKU read when a fresh consent's roles have not reached the token", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => {
      if (fetchMock.mock.calls.length === 1) return deniedResponse();
      return Response.json({ value: [] });
    });
    vi.stubGlobal("fetch", fetchMock);
    mocks.mint.mockResolvedValue({ accessToken: withOid() });

    const client = new MsGraphClient(
      managedCred("12121212-1212-1212-1212-121212121212"),
    );
    const pending = client.getSubscribedSkus();
    await advancePastPropagation();

    await expect(pending).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // The denied token's client was dropped, so the retry minted a new token.
    expect(mocks.clientsCreated).toBe(2);
    expect(mocks.mint).toHaveBeenCalledTimes(2);
  });

  it("surfaces a persistent denial after the waits without keeping the denied token", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => deniedResponse());
    vi.stubGlobal("fetch", fetchMock);
    mocks.mint.mockResolvedValue({ accessToken: withOid() });

    const cred = managedCred("13131313-1313-1313-1313-131313131313");
    const pending = new MsGraphClient(cred).getSubscribedSkus();
    const assertion = expect(pending).rejects.toThrow(
      "Insufficient privileges to complete the operation.",
    );
    await advancePastPropagation();
    await assertion;

    // Initial attempt plus the two Graph waits.
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(mocks.clientsCreated).toBe(3);

    // The next sync starts from a fresh client instead of the denied token.
    await verifyMsCredential(cred);
    expect(mocks.clientsCreated).toBe(4);
  });

  it("does not wait on a denial outside the SKU read, but still drops the token", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => deniedResponse());
    vi.stubGlobal("fetch", fetchMock);
    mocks.mint.mockResolvedValue({ accessToken: withOid() });

    const cred = managedCred("14141414-1414-1414-1414-141414141414");
    await expect(
      new MsGraphClient(cred).listUsers({ includeSignInActivity: false }),
    ).rejects.toThrow("Insufficient privileges to complete the operation.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    await verifyMsCredential(cred);
    expect(mocks.clientsCreated).toBe(2);
  });

  it("does not retry other 403s on the SKU read", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: { code: "Forbidden", message: "Something else" },
          }),
          { status: 403, headers: { "content-type": "application/json" } },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    mocks.mint.mockResolvedValue({ accessToken: withOid() });

    await expect(
      new MsGraphClient(
        managedCred("15151515-1515-1515-1515-151515151515"),
      ).getSubscribedSkus(),
    ).rejects.toThrow("Something else");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("settles the SKU read by the deadline when a re-minted token is slow", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => deniedResponse());
    vi.stubGlobal("fetch", fetchMock);
    mocks.mint
      .mockResolvedValueOnce({ accessToken: withOid() })
      // The token after the first wait never arrives.
      .mockReturnValueOnce(new Promise(() => undefined));

    const client = new MsGraphClient(
      managedCred("16161616-1616-1616-1616-161616161616"),
      Date.now() + 20_000,
    );
    const pending = client.getSubscribedSkus();
    const outcome = expect(pending).rejects.toMatchObject({
      status: 504,
      code: "deadline_exceeded",
    });
    await vi.advanceTimersByTimeAsync(20_000);
    await outcome;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("drops a token Graph denied on the organization read without waiting", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => deniedResponse()),
    );
    mocks.mint.mockResolvedValue({ accessToken: withOid() });

    const cred = managedCred("17171717-1717-1717-1717-171717171717");
    await expect(
      new MsGraphClient(cred).getOrganizationName(),
    ).resolves.toBeNull();

    await verifyMsCredential(cred);
    expect(mocks.clientsCreated).toBe(2);
  });

  it("does not treat an opaque token as identity-less", async () => {
    stubSkusFetch();
    mocks.mint.mockResolvedValue({ accessToken: "opaque-token" });

    const client = new MsGraphClient(
      managedCred("55555555-5555-5555-5555-555555555555"),
    );

    await expect(client.getSubscribedSkus()).resolves.toEqual([]);
    expect(mocks.mint).toHaveBeenCalledTimes(1);
  });

  it("fails the non-critical organization read fast instead of waiting", async () => {
    mocks.mint.mockResolvedValue({ accessToken: withoutOid() });

    await expect(
      new MsGraphClient(
        managedCred("88888888-8888-8888-8888-888888888888"),
      ).getOrganizationName(),
    ).resolves.toBeNull();
    expect(mocks.mint).toHaveBeenCalledTimes(1);
  });

  it("stops retrying once the propagation deadline has passed", async () => {
    vi.useFakeTimers();
    stubSkusFetch();
    mocks.mint.mockResolvedValue({ accessToken: withoutOid() });

    const client = new MsGraphClient(
      managedCred("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"),
      Date.now() + 10_000,
    );
    // Move past the deadline before the pull starts.
    await vi.advanceTimersByTimeAsync(20_000);

    const pending = client.getSubscribedSkus();
    const assertion = expect(pending).rejects.toThrow(
      "The identity of the calling application could not be established",
    );
    await vi.advanceTimersByTimeAsync(1_000);
    await assertion;

    // The first identity-less token ended the run: no retry sleep was taken.
    expect(mocks.mint).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("fails before the request when the deadline has already passed", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => Response.json({ value: [] }));
    vi.stubGlobal("fetch", fetchMock);
    mocks.mint.mockResolvedValue({ accessToken: withOid() });

    const client = new MsGraphClient(
      managedCred("dddddddd-dddd-dddd-dddd-dddddddddddd"),
      Date.now() - 1,
    );

    await expect(client.getSubscribedSkus()).rejects.toThrow(
      "Sync deadline reached before the request could start",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not sleep on a throttle wait that does not fit the deadline", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      async () =>
        new Response("", { status: 429, headers: { "retry-after": "30" } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    mocks.mint.mockResolvedValue({ accessToken: withOid() });

    const client = new MsGraphClient(
      managedCred("cccccccc-cccc-cccc-cccc-cccccccccccc"),
      Date.now() + 5_000,
    );

    await expect(client.getSubscribedSkus()).rejects.toThrow(
      "Graph throttling persisted",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("Graph HTTP retries", () => {
  const graphError = (status: number, message = "Request failed") =>
    Response.json({ error: { code: "RequestFailed", message } }, { status });

  it.each([500, 502, 504])("retries a transient %i", async (status) => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(graphError(status))
      .mockResolvedValueOnce(Response.json({ value: [] }));
    vi.stubGlobal("fetch", fetchMock);

    const client = new DelegatedGraphClient("test-token");
    const result = expect(client.getSubscribedSkus()).resolves.toEqual([]);
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await result;
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("throws the last Graph error after four unsuccessful tries", async () => {
    vi.useFakeTimers();
    let attempt = 0;
    const fetchMock = vi.fn(async () =>
      graphError(502, `Failure on attempt ${++attempt}`),
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = new DelegatedGraphClient("test-token");
    const pending = client.getSubscribedSkus();
    const result = Promise.all([
      expect(pending).rejects.toBeInstanceOf(GraphHttpError),
      expect(pending).rejects.toMatchObject({
        status: 502,
        code: "RequestFailed",
        message: "Failure on attempt 4",
      }),
    ]);
    await vi.advanceTimersByTimeAsync(6_999);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    await result;
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not sleep when a 5xx Retry-After wait exceeds the deadline", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () =>
      Response.json(
        { error: { code: "Unavailable", message: "Report unavailable" } },
        { status: 504, headers: { "retry-after": "30" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = new DelegatedGraphClient("test-token", Date.now() + 5_000);
    await expect(client.getSubscribedSkus()).rejects.toMatchObject({
      status: 504,
      code: "Unavailable",
      message: "Report unavailable",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("preserves a 502 when the retry wait would exhaust the deadline", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => graphError(502, "Bad gateway"));
    vi.stubGlobal("fetch", fetchMock);

    const client = new DelegatedGraphClient("test-token", Date.now() + 1_000);
    const result = expect(client.getSubscribedSkus()).rejects.toMatchObject({
      status: 502,
      code: "RequestFailed",
      message: "Bad gateway",
    });
    await Promise.all([result, vi.advanceTimersByTimeAsync(1_000)]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([400, 404])("does not retry HTTP %i", async (status) => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => graphError(status));
    vi.stubGlobal("fetch", fetchMock);

    const client = new DelegatedGraphClient("test-token");
    await expect(client.getSubscribedSkus()).rejects.toMatchObject({ status });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("immediate paths before the sync", () => {
  it("accepts BYO credentials missing only the optional group read permission", async () => {
    const roles = CONNECTOR_SCOPES.map(({ scope }) => scope).filter(
      (scope) => scope !== GROUP_READ_SCOPE,
    );
    mocks.mint.mockResolvedValue({
      accessToken: appJwt({ oid: "service-principal-oid", roles }),
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response()));

    const result = await verifyMsCredential({
      mode: "byo",
      credType: "secret",
      tid: "22222222-2222-2222-2222-222222222222",
      clientId: "test-client",
      secret: "test-secret",
    });

    expect(result).toMatchObject({ ok: true, complete: true });
    if (!result.ok) throw new Error(result.error);
    expect(result.checklist.filter(({ granted }) => !granted)).toEqual([
      { scope: GROUP_READ_SCOPE, granted: false },
    ]);
  });

  it("answers a test connection now with the service principal message", async () => {
    mocks.mint.mockResolvedValue({ accessToken: withoutOid() });

    const result = await verifyMsCredential(
      managedCred("33333333-3333-3333-3333-333333333333"),
    );

    expect(result).toEqual({
      ok: false,
      error:
        "The app has no service principal in that tenant yet. Grant admin consent for the app, then try again.",
    });
    expect(mocks.mint).toHaveBeenCalledTimes(1);
  });

  it("does not leave the identity-less token cached across test connections", async () => {
    mocks.mint.mockResolvedValue({ accessToken: withoutOid() });

    await verifyMsCredential(
      managedCred("44444444-4444-4444-4444-444444444444"),
    );
    await verifyMsCredential(
      managedCred("44444444-4444-4444-4444-444444444444"),
    );

    // The bad token was evicted each time, so each call built a fresh client.
    expect(mocks.clientsCreated).toBe(2);
  });
});

describe("consent probe", () => {
  const requiredRoles = ["LicenseAssignment.Read.All", "User.Read.All"];

  it("leaves identity propagation to first sync when both critical roles are present", async () => {
    mocks.mint.mockResolvedValue({
      accessToken: appJwt({ roles: requiredRoles }),
    });

    await expect(
      verifyManagedConsent("66666666-6666-6666-6666-666666666666"),
    ).resolves.toBe("verified");
    expect(mocks.mint).toHaveBeenCalledTimes(1);
  });

  it.each([
    { roles: ["Directory.Read.All"] },
    { roles: ["Directory.ReadWrite.All"] },
    { roles: ["Organization.Read.All", "User.ReadWrite.All"] },
    { roles: ["Organization.ReadWrite.All", "User.Read.All"] },
    { roles: ["LicenseAssignment.ReadWrite.All", "User.Read.All"] },
  ])(
    "accepts roles covering both critical reads: $roles",
    async ({ roles }) => {
      mocks.mint.mockResolvedValue({
        accessToken: appJwt({ oid: "sp", roles }),
      });

      await expect(verifyManagedConsent(crypto.randomUUID())).resolves.toBe(
        "verified",
      );
      expect(mocks.mint).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    { roles: ["LicenseAssignment.Read.All"] },
    { roles: ["User.Read.All"] },
    { roles: ["Reports.Read.All", "AuditLog.Read.All"] },
    { roles: [] },
  ])(
    "returns pending after exhausting retries for $roles",
    async ({ roles }) => {
      vi.useFakeTimers();
      mocks.mint.mockResolvedValue({
        accessToken: appJwt({ oid: "sp", roles }),
      });

      const pending = verifyManagedConsent(crypto.randomUUID());
      await vi.advanceTimersByTimeAsync(44_999);
      expect(mocks.mint).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);

      await expect(pending).resolves.toBe("pending_roles");
      expect(mocks.mint).toHaveBeenCalledTimes(3);
      expect(mocks.clientsCreated).toBe(3);
    },
  );

  it("skips a retry that would use the time reserved for binding and first sync", async () => {
    vi.useFakeTimers();
    mocks.mint.mockResolvedValue({ accessToken: withoutOid() });
    const now = Date.now();

    const pending = verifyManagedConsent(crypto.randomUUID(), now + 75_000);
    await vi.advanceTimersByTimeAsync(0);

    await expect(pending).resolves.toBe("pending_roles");
    expect(Date.now()).toBe(now);
    expect(mocks.mint).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("settles at the probe deadline when the retry mint stalls", async () => {
    vi.useFakeTimers();
    const now = Date.now();
    const stalledMint = new Promise<{ accessToken: string }>(() => {
      // Leave the token request pending past the deadline.
    });
    mocks.mint
      .mockResolvedValueOnce({ accessToken: withoutOid() })
      .mockReturnValueOnce(stalledMint);

    const pending = verifyManagedConsent(crypto.randomUUID(), now + 80_000);
    await vi.advanceTimersByTimeAsync(20_000);

    await expect(pending).resolves.toBe("pending_roles");
    expect(Date.now()).toBe(now + 20_000);
    expect(mocks.mint).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("waits through a token-endpoint propagation error before answering", async () => {
    vi.useFakeTimers();
    mocks.mint
      .mockRejectedValueOnce(
        new Error("AADSTS7000229: missing service principal in the tenant"),
      )
      .mockResolvedValueOnce({
        accessToken: appJwt({ oid: "sp", roles: requiredRoles }),
      });

    const pending = verifyManagedConsent(
      "99999999-9999-9999-9999-999999999999",
    );
    await advancePastPropagation();

    await expect(pending).resolves.toBe("verified");
    expect(mocks.mint).toHaveBeenCalledTimes(2);
  });
});

describe("directory reads", () => {
  const requestedUrls = (fetchMock: ReturnType<typeof vi.fn>): URL[] =>
    fetchMock.mock.calls.map((call) => new URL(String(call[0])));

  it("pages users at Graph's maximum of 999 in both clients", async () => {
    const fetchMock = vi.fn(async () => Response.json({ value: [] }));
    vi.stubGlobal("fetch", fetchMock);
    mocks.mint.mockResolvedValue({ accessToken: withOid() });

    await new MsGraphClient(
      managedCred("88888888-8888-8888-8888-888888888888"),
    ).listUsers({ includeSignInActivity: true });
    await new DelegatedGraphClient("delegated-token").listUsers({
      includeSignInActivity: false,
    });

    const [appOnly, delegated] = requestedUrls(fetchMock);
    expect(appOnly?.searchParams.get("$top")).toBe("999");
    expect(appOnly?.searchParams.get("$select")).toContain("signInActivity");
    expect(delegated?.searchParams.get("$top")).toBe("999");
    // Unlicensed users stay in the result: the connector leak rules need them.
    expect(appOnly?.searchParams.has("$filter")).toBe(false);
  });

  it("reads trial flags and renewal dates from /directory/subscriptions", async () => {
    const subscription = {
      skuId: "sku-1",
      skuPartNumber: "SPE_E3",
      status: "Enabled",
      isTrial: true,
      totalLicenses: 25,
      nextLifecycleDateTime: "2026-12-01T00:00:00Z",
    };
    const fetchMock = vi.fn(async () =>
      Response.json({ value: [subscription] }),
    );
    vi.stubGlobal("fetch", fetchMock);
    mocks.mint.mockResolvedValue({ accessToken: withOid() });

    const rows = await new MsGraphClient(
      managedCred("99999999-9999-9999-9999-999999999999"),
    ).getSubscriptions(Date.now() + 20_000);

    expect(rows).toEqual([subscription]);
    const [url] = requestedUrls(fetchMock);
    expect(url?.pathname).toBe("/v1.0/directory/subscriptions");
    expect(url?.searchParams.get("$select")).toBe(
      "skuId,skuPartNumber,status,isTrial,totalLicenses,nextLifecycleDateTime",
    );
  });

  it("gives up on throttled subscriptions within its own budget and leaves the rest of the sync budget intact", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (url: string | URL) => {
      if (String(url).includes("/directory/subscriptions")) {
        return new Response(null, {
          status: 429,
          headers: { "retry-after": "5" },
        });
      }
      return Response.json({ value: [] });
    });
    vi.stubGlobal("fetch", fetchMock);
    mocks.mint.mockResolvedValue({ accessToken: withOid() });
    const client = new MsGraphClient(
      managedCred("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"),
      Date.now() + 240_000,
    );

    const pending = client.getSubscriptions(Date.now() + 12_000);
    const outcome = expect(pending).rejects.toMatchObject({
      status: 429,
      code: "throttled",
    });
    // Settles inside its 12 s budget: two 5 s waits fit, the third does not.
    await vi.advanceTimersByTimeAsync(12_000);
    await outcome;
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // The client's own deadline is untouched: the users pull still runs.
    await expect(
      client.listUsers({ includeSignInActivity: false }),
    ).resolves.toEqual([]);
  });

  it("settles by its deadline while the token is still being acquired", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => Response.json({ value: [] }));
    vi.stubGlobal("fetch", fetchMock);
    let deliverToken: ((value: { accessToken: string }) => void) | undefined;
    mocks.mint.mockReturnValue(
      new Promise((resolve) => {
        deliverToken = resolve;
      }),
    );
    const client = new MsGraphClient(
      managedCred("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"),
      Date.now() + 240_000,
    );

    const pending = client.getSubscriptions(Date.now() + 50);
    const outcome = expect(pending).rejects.toMatchObject({
      status: 504,
      code: "deadline_exceeded",
    });
    await vi.advanceTimersByTimeAsync(50);
    await outcome;

    // The token arrives late: the abandoned call must not reach Graph.
    deliverToken!({ accessToken: withOid() });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("leaves subscriptions out of the delegated instant scan", () => {
    const client: GraphClient = new DelegatedGraphClient("delegated-token");
    expect("getSubscriptions" in client).toBe(false);
  });
});
