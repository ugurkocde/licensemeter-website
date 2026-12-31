import { createHash } from "node:crypto";

import { ConfidentialClientApplication } from "@azure/msal-node";

import { env } from "~/env";
import { AADSTS, aadsts } from "~/lib/msAuthError";
import { CONNECTOR_SCOPES } from "~/lib/scopes";
import { GROUP_READ_SCOPE, type GroupKind } from "~/lib/licenseGroups";
import { GUID } from "~/lib/metering";
import { classifyGroup } from "./groupKind";
import { requestDeadline, withinDeadline } from "~/server/sync/deadline";
import { parseCopilotUsage, type CopilotUsageResponse } from "./copilotUsage";
import {
  parseActivationsUserDetail,
  parseActiveUserDetail,
  parseM365AppUserDetail,
  parseMailboxUsageDetail,
} from "./reportCsv";
import {
  GraphHttpError,
  PremiumLicenseRequiredError,
  type ActivationsReport,
  type ActiveUserDetailReport,
  type CopilotUsageRow,
  type GraphClient,
  type GraphSubscribedSku,
  type GraphSubscription,
  type GraphUser,
  type M365AppUsageReport,
  type MailboxUsageReport,
} from "./types";
import { logErrorText } from "~/server/opsError";

const GRAPH = "https://graph.microsoft.com/v1.0";

/**
 * How a workspace's app-only Graph token is obtained. Managed uses the central
 * connector app (env creds) keyed by tid; BYO uses the customer's own app reg
 * with either a client secret or a certificate (private key + thumbprint).
 */
export type MsCredential =
  | { mode: "managed"; tid: string }
  | {
      mode: "byo";
      credType: "secret";
      tid: string;
      clientId: string;
      secret: string;
    }
  | {
      mode: "byo";
      credType: "cert";
      tid: string;
      clientId: string;
      privateKey: string;
      thumbprint: string;
    };

/**
 * One confidential client per credential; MSAL caches tokens internally. The
 * Map is bounded so it cannot grow without limit across many tenants, and
 * entries expire so decrypted credential material is not retained indefinitely
 * past a rotation. Eviction is LRU (re-inserting on hit moves a key to the end)
 * plus a TTL; the cache key itself is unchanged, so rotating a credential still
 * yields a fresh key and never reuses a stale client.
 */
const MSAL_CACHE_MAX = 256;
const MSAL_CACHE_TTL_MS = 30 * 60 * 1000;
const msalApps = new Map<
  string,
  { app: ConfidentialClientApplication; createdAt: number }
>();

const getCachedApp = (
  cacheKey: string,
): ConfidentialClientApplication | undefined => {
  const entry = msalApps.get(cacheKey);
  if (!entry) return undefined;
  if (Date.now() - entry.createdAt > MSAL_CACHE_TTL_MS) {
    msalApps.delete(cacheKey);
    return undefined;
  }
  // LRU touch: re-insert so this key becomes the most-recently-used.
  msalApps.delete(cacheKey);
  msalApps.set(cacheKey, entry);
  return entry.app;
};

const setCachedApp = (
  cacheKey: string,
  app: ConfidentialClientApplication,
): void => {
  msalApps.set(cacheKey, { app, createdAt: Date.now() });
  // Evict the oldest entries (insertion order = LRU order) over the cap.
  while (msalApps.size > MSAL_CACHE_MAX) {
    const oldest = msalApps.keys().next().value;
    if (oldest === undefined) break;
    msalApps.delete(oldest);
  }
};

/**
 * Right after admin consent, the freshly created service principal can take a
 * minute to propagate to the token service, so first syncs would always fail
 * without a retry on this class of error.
 */
const CONSENT_PROPAGATION_PATTERNS = new RegExp(
  `could not be established|${aadsts(AADSTS.applicationNotFound, AADSTS.missingServicePrincipal)}|was not found in the directory`,
  "i",
);

/**
 * Waits between token attempts while a new service principal propagates after
 * admin consent: 15s + 30s + 45s = 90s before giving up. A test connection
 * passes no waits so it answers immediately.
 */
const CONSENT_PROPAGATION_WAITS_MS = [15_000, 30_000, 45_000] as const;

/**
 * Waits between Graph calls when Graph itself reports the app identity is
 * unknown even though a token was minted (the service principal was deleted or
 * recreated, or the token was cached before it was visible).
 */
const APP_IDENTITY_WAITS_MS = [15_000, 30_000] as const;

/**
 * Consent probe waits: enough to absorb the initial propagation of a just
 * consented tenant, kept short because the probe runs in a browser-facing
 * callback whose tenant id is caller-supplied.
 */
const CONSENT_PROBE_WAITS_MS = [15_000, 30_000] as const;
// Allow the full retry schedule plus time for the token requests themselves.
const CONSENT_PROBE_BUDGET_MS = 60_000;
// The callback still needs to bind the tenant and run the first sync in after().
const CONSENT_SYNC_RESERVE_MS = 60_000;

/**
 * Cache key that changes when the underlying credential changes, so rotating a
 * BYO secret never reuses an MSAL client holding the stale secret.
 */
const appCacheKey = (cred: MsCredential): string => {
  if (cred.mode === "managed") return `managed:${cred.tid}`;
  const material = cred.credType === "secret" ? cred.secret : cred.privateKey;
  const fp = createHash("sha256").update(material).digest("hex").slice(0, 12);
  return `byo:${cred.tid}:${cred.clientId}:${cred.credType}:${fp}`;
};

const buildApp = (cred: MsCredential): ConfidentialClientApplication => {
  const authority = `https://login.microsoftonline.com/${cred.tid}`;
  if (cred.mode === "managed") {
    if (!env.CONNECTOR_CLIENT_ID || !env.CONNECTOR_CLIENT_SECRET) {
      throw new Error(
        "CONNECTOR_CLIENT_ID / CONNECTOR_CLIENT_SECRET are not configured",
      );
    }
    return new ConfidentialClientApplication({
      auth: {
        clientId: env.CONNECTOR_CLIENT_ID,
        clientSecret: env.CONNECTOR_CLIENT_SECRET,
        authority,
      },
    });
  }
  if (cred.credType === "secret") {
    return new ConfidentialClientApplication({
      auth: { clientId: cred.clientId, clientSecret: cred.secret, authority },
    });
  }
  return new ConfidentialClientApplication({
    auth: {
      clientId: cred.clientId,
      authority,
      clientCertificate: {
        thumbprint: cred.thumbprint,
        privateKey: cred.privateKey,
      },
    },
  });
};

export type AcquireTokenOptions = {
  /**
   * Waits between attempts when the service principal is not visible yet.
   * Absent uses the full consent propagation schedule; empty answers now.
   */
  waits?: readonly number[];
  /**
   * Accept a token that lacks the service principal identity. Only the consent
   * probe does this: it asks whether a token was issued at all, while the sync
   * path is what waits for the identity to appear.
   */
  acceptIdentityLessToken?: boolean;
  /**
   * Absolute time (ms since epoch) after which no further wait is allowed, so
   * stacked token and Graph retries stay inside the route budget.
   */
  deadline?: number;
};

const acquireToken = async (
  cred: MsCredential,
  opts: AcquireTokenOptions = {},
): Promise<string> => {
  const waits = opts.waits ?? CONSENT_PROPAGATION_WAITS_MS;
  const cacheKey = appCacheKey(cred);
  let app = getCachedApp(cacheKey);
  if (!app) {
    app = buildApp(cred);
    setCachedApp(cacheKey, app);
  }
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await app.acquireTokenByClientCredential({
        scopes: ["https://graph.microsoft.com/.default"],
      });
      if (!result?.accessToken) {
        throw new Error(
          `Failed to acquire app-only token for tenant ${cred.tid}`,
        );
      }
      if (hasServicePrincipalIdentity(result.accessToken)) {
        return result.accessToken;
      }
      // No SP identity: the tenant had no service principal when the token was
      // minted, so Graph rejects it with Authorization_IdentityNotFound. Drop
      // the client MSAL cached that token in so no later attempt reuses it.
      msalApps.delete(cacheKey);
      if (opts.acceptIdentityLessToken) return result.accessToken;
      if (
        attempt >= waits.length ||
        !withinDeadline(opts.deadline, waits[attempt]!)
      ) {
        throw new Error(
          "The identity of the calling application could not be established",
        );
      }
      app = buildApp(cred);
      setCachedApp(cacheKey, app);
      await sleep(waits[attempt]!);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (
        attempt < waits.length &&
        withinDeadline(opts.deadline, waits[attempt]!) &&
        CONSENT_PROPAGATION_PATTERNS.test(message)
      ) {
        await sleep(waits[attempt]!);
        continue;
      }
      throw err;
    }
  }
};

/** Decoded JWT payload, or null when the token is malformed. */
const decodeJwtPayload = (jwt: string): Record<string, unknown> | null => {
  const parts = jwt.split(".");
  if (parts.length < 2 || !parts[1]) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8"),
    ) as unknown;
    return payload && typeof payload === "object"
      ? (payload as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

/** App-only token's granted application permissions, from the JWT `roles` claim. */
const decodeRoles = (jwt: string): string[] => {
  const roles = decodeJwtPayload(jwt)?.roles;
  return Array.isArray(roles)
    ? roles.filter((r): r is string => typeof r === "string")
    : [];
};

/**
 * Whether an app-only token carries the calling service principal's identity.
 * A token minted while the SP wasn't yet visible in the tenant has no `oid`
 * claim (service-principal-less authentication, retired March 2026), and Graph
 * rejects it with Authorization_IdentityNotFound: "The identity of the calling
 * application could not be established". Detecting it here applies the consent
 * propagation wait before the unusable token reaches Graph.
 *
 * An undecodable token is left to Graph rather than treated as identity-less,
 * so a valid opaque token is never rejected locally.
 */
const hasServicePrincipalIdentity = (jwt: string): boolean => {
  const payload = decodeJwtPayload(jwt);
  if (payload === null) return true;
  return typeof payload.oid === "string";
};

export type MsVerifyResult =
  | {
      ok: true;
      /** Per-scope checklist; granted=false means the role is missing. */
      checklist: { scope: string; granted: boolean }[];
      /** True when every required scope is present in the token's roles claim. */
      complete: boolean;
      /**
       * Live Reports API probe. The roles claim says the permission is granted,
       * but the Reports endpoints have quirks (tenant-level toggles, propagation)
       * not visible in the token, so we additionally call one for real. Absent
       * when Reports.Read.All is not granted (nothing to probe).
       */
      reportsProbe?: { ok: boolean; message?: string };
    }
  | { ok: false; error: string };

/** One live Reports API call: confirms the granted scope actually works. */
const probeReports = async (
  token: string,
): Promise<{ ok: boolean; message?: string }> => {
  try {
    const res = await fetch(
      `${GRAPH}/reports/getOffice365ActiveUserDetail(period='D7')`,
      {
        headers: { Authorization: `Bearer ${token}` },
        redirect: "follow",
        signal: AbortSignal.timeout(REPORT_TIMEOUT_MS),
      },
    );
    if (res.ok) return { ok: true };
    return { ok: false, message: `Reports API returned ${res.status}` };
  } catch {
    return { ok: false, message: "Reports API probe failed" };
  }
};

const SUBSCRIBED_SKU_READ_ROLES = [
  "LicenseAssignment.Read.All",
  "LicenseAssignment.ReadWrite.All",
  "Organization.Read.All",
  "Organization.ReadWrite.All",
  "Directory.Read.All",
  "Directory.ReadWrite.All",
];

const USER_READ_ROLES = [
  "User.Read.All",
  "User.ReadWrite.All",
  "Directory.Read.All",
  "Directory.ReadWrite.All",
];

/**
 * Whether the configured central connector app holds admin consent in this
 * tenant. Used by the admin-consent callback: the plaintext `tenant` and
 * `admin_consent` query params are forgeable, so the binding is allowed only
 * after the token carries the roles for the two critical sync steps, SKU and
 * user reads. The first sync still retries service-principal propagation.
 */
export const verifyManagedConsent = async (
  tid: string,
  deadline: number = requestDeadline(),
): Promise<"verified" | "not_granted" | "pending_roles"> => {
  if (!env.CONNECTOR_CLIENT_ID || !env.CONNECTOR_CLIENT_SECRET)
    return "not_granted";
  const cred = { mode: "managed", tid } as const;
  const cacheKey = appCacheKey(cred);
  const probeDeadline = Math.min(
    Date.now() + CONSENT_PROBE_BUDGET_MS,
    deadline - CONSENT_SYNC_RESERVE_MS,
  );
  let result: "not_granted" | "pending_roles" = "not_granted";
  let errorMessage: string | undefined;

  for (let attempt = 0; Date.now() < probeDeadline; attempt++) {
    try {
      const token = await settleBy(
        acquireToken(cred, { waits: [], acceptIdentityLessToken: true }),
        probeDeadline,
      );
      const roles = decodeRoles(token);
      if (
        Date.now() < probeDeadline &&
        SUBSCRIBED_SKU_READ_ROLES.some((role) => roles.includes(role)) &&
        USER_READ_ROLES.some((role) => roles.includes(role))
      ) {
        return "verified";
      }
      result = "pending_roles";
      errorMessage = undefined;
    } catch (err) {
      errorMessage = logErrorText(err);
    }
    // Evict incomplete tokens even if the schedule or deadline prevents a retry.
    msalApps.delete(cacheKey);
    const wait = CONSENT_PROBE_WAITS_MS[attempt];
    if (
      wait === undefined ||
      Date.now() + wait >= probeDeadline ||
      (errorMessage !== undefined &&
        !CONSENT_PROPAGATION_PATTERNS.test(errorMessage))
    ) {
      break;
    }
    await sleep(wait);
  }
  // Log only the message; never echo the raw MSAL error.
  if (errorMessage !== undefined) {
    console.error("[connect] managed consent probe failed:", errorMessage);
  }
  return result;
};

/**
 * Test-connection for a Microsoft credential: acquires an app-only token with
 * the given creds and checks the token's `roles` claim contains every required
 * application permission. The roles claim is authoritative for app-only tokens
 * (verified end-to-end against a real tenant via Lokka): granted permissions
 * appear, ungranted ones are absent, so this needs no extra Graph call.
 *
 * On an auth failure (wrong/expired secret, unknown app) it returns a clean,
 * non-leaking message; the underlying AADSTS error is for server logs only.
 */
export const verifyMsCredential = async (
  cred: MsCredential,
): Promise<MsVerifyResult> => {
  let token: string;
  try {
    // A test connection must answer now rather than wait for propagation.
    token = await acquireToken(cred, { waits: [] });
  } catch (err) {
    const message = logErrorText(err);
    // Log only the message: MSAL error objects can carry request context, and
    // the raw secret/key must never reach the logs.
    console.error("[ms verify] token acquisition failed:", message);
    // Map the common, safe-to-surface AADSTS causes; never echo the raw error.
    if (
      new RegExp(
        `${AADSTS.invalidClientSecret}|invalid client secret`,
        "i",
      ).test(message)
    ) {
      return { ok: false, error: "The client secret is wrong or expired." };
    }
    if (
      new RegExp(
        `${AADSTS.invalidClientAssertionSignature}|certificate|thumbprint`,
        "i",
      ).test(message)
    ) {
      return {
        ok: false,
        error:
          "The certificate is not registered on this app, or the key does not match it.",
      };
    }
    if (
      new RegExp(
        `${AADSTS.applicationNotFound}|was not found in the directory`,
        "i",
      ).test(message)
    ) {
      return {
        ok: false,
        error: "No app registration with that Client ID exists in that tenant.",
      };
    }
    if (
      new RegExp(`${AADSTS.tenantNotFound}|tenant .* not found`, "i").test(
        message,
      )
    ) {
      return { ok: false, error: "That Tenant ID was not found." };
    }
    if (
      new RegExp(
        `identity of the calling application|missing service principal|${AADSTS.missingServicePrincipal}`,
        "i",
      ).test(message)
    ) {
      return {
        ok: false,
        error:
          "The app has no service principal in that tenant yet. Grant admin consent for the app, then try again.",
      };
    }
    return {
      ok: false,
      error:
        "Could not authenticate with those credentials. Check the values and try again.",
    };
  }
  const granted = new Set(decodeRoles(token));
  const checklist = CONNECTOR_SCOPES.map((s) => ({
    scope: s.scope,
    granted: granted.has(s.scope),
  }));
  const reportsProbe = granted.has("Reports.Read.All")
    ? await probeReports(token)
    : undefined;
  return {
    ok: true,
    checklist,
    complete: checklist.every((c) => c.scope === GROUP_READ_SCOPE || c.granted),
    reportsProbe,
  };
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type GraphErrorBody = { error?: { code?: string; message?: string } };

/** Per-request timeouts: directory pages are small, report downloads are not. */
const DIRECTORY_TIMEOUT_MS = 30_000;
const REPORT_TIMEOUT_MS = 60_000;

const RETRY_AFTER_DEFAULT_MS = 2_000;
const RETRY_AFTER_MAX_MS = 30_000;

/**
 * Retry-After header to a wait in ms, clamped to [0, 30s]: delta-seconds or
 * an HTTP-date relative to nowMs. Null when the header is absent or unparsable
 * (the caller falls back to its default) so a garbage value never yields NaN.
 */
export const parseRetryAfter = (
  header: string | null,
  nowMs: number,
): number | null => {
  if (header === null) return null;
  const value = header.trim();
  if (value === "") return null;
  const clamp = (ms: number): number | null =>
    Number.isFinite(ms) ? Math.min(Math.max(ms, 0), RETRY_AFTER_MAX_MS) : null;
  if (/^\d+(\.\d+)?$/.test(value)) return clamp(Number(value) * 1000);
  // HTTP-dates start with a weekday name; Date.parse accepts far too much.
  if (!/^[A-Za-z]/.test(value)) return null;
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : clamp(at - nowMs);
};

/**
 * Fetch a Graph read (including batched GETs) with bounded retries.
 * Honor Retry-After when present and only wait within the request deadline.
 */
const graphFetch = async (
  token: string,
  url: string,
  deadline?: number,
  init?: Pick<RequestInit, "method" | "body"> & {
    headers?: Record<string, string>;
  },
): Promise<Response> => {
  const baseTimeoutMs = url.includes("/reports/")
    ? REPORT_TIMEOUT_MS
    : DIRECTORY_TIMEOUT_MS;
  for (let attempt = 0; ; attempt++) {
    // Clamp the request timeout to the remaining budget so a call that starts
    // near the deadline cannot outlive it.
    const timeoutMs =
      deadline === undefined
        ? baseTimeoutMs
        : Math.min(baseTimeoutMs, deadline - Date.now());
    if (timeoutMs <= 0) {
      throw new GraphHttpError(
        504,
        "deadline_exceeded",
        "Sync deadline reached before the request could start",
      );
    }
    const res = await fetch(url, {
      ...init,
      headers: { ...init?.headers, Authorization: `Bearer ${token}` },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status === 429 || res.status === 503) {
      // Drain the body so the connection is released before retrying.
      await res.arrayBuffer().catch(() => undefined);
      const wait =
        parseRetryAfter(res.headers.get("retry-after"), Date.now()) ??
        RETRY_AFTER_DEFAULT_MS;
      // Waiting past the deadline would only get the function killed.
      if (attempt >= 3 || !withinDeadline(deadline, wait)) {
        throw new GraphHttpError(
          res.status,
          "throttled",
          "Graph throttling persisted",
        );
      }
      await sleep(wait);
      continue;
    }
    if (!res.ok) {
      let code: string | null = null;
      let message = `${res.status} ${res.statusText}`;
      try {
        const body = (await res.json()) as GraphErrorBody;
        code = body.error?.code ?? null;
        message = body.error?.message ?? message;
      } catch {
        // non-JSON error body; keep the status text
      }
      if (
        attempt < 3 &&
        (res.status === 500 || res.status === 502 || res.status === 504)
      ) {
        // The read above drains the response before the next request.
        const wait =
          parseRetryAfter(res.headers.get("retry-after"), Date.now()) ??
          1_000 * 2 ** attempt;
        // Leave time for the next request after the retry wait.
        if (deadline === undefined || Date.now() + wait < deadline) {
          await sleep(wait);
          continue;
        }
      }
      throw new GraphHttpError(res.status, code, message);
    }
    return res;
  }
};

/**
 * Upper bound on pages a single getAllPages call will follow. At the users
 * page size of $top=999 this is about 1M rows, far beyond any real tenant, so
 * it never trips a healthy sync, but stops a looping/duplicating
 * @odata.nextLink from running to the 300s
 * maxDuration timeout. Every SaaS paginator bounds its loop the same way.
 */
const MAX_PAGES = 1000;

const getAllPages = async <T>(
  token: string,
  firstUrl: string,
  deadline?: number,
  options?: { maxItems: number; headers: Record<string, string> },
): Promise<T[]> => {
  const items: T[] = [];
  let url: string | undefined = firstUrl;
  for (let page = 0; url; page++) {
    if (page >= MAX_PAGES) {
      throw new GraphHttpError(
        502,
        "too_many_pages",
        `Graph pagination exceeded ${MAX_PAGES} pages`,
      );
    }
    const res = await graphFetch(token, url, deadline, {
      headers: options?.headers,
    });
    const body = (await res.json()) as {
      value?: unknown;
      "@odata.nextLink"?: string;
    };
    if (!Array.isArray(body.value)) {
      throw new GraphHttpError(
        502,
        "bad_shape",
        "Graph collection response has no value array",
      );
    }
    if (options && items.length + body.value.length > options.maxItems)
      throw new GraphHttpError(
        502,
        "member_limit",
        "Graph group member limit reached",
      );
    items.push(...(body.value as T[]));
    const next = body["@odata.nextLink"];
    // Defense in depth: never follow pagination off graph.microsoft.com.
    if (next && !next.startsWith("https://graph.microsoft.com/")) {
      throw new GraphHttpError(
        502,
        "bad_next_link",
        "Unexpected nextLink host",
      );
    }
    url = next;
  }
  return items;
};

const USER_FIELDS =
  "id,displayName,userPrincipalName,mail,proxyAddresses,accountEnabled,userType,createdDateTime,onPremisesSyncEnabled,assignedLicenses,licenseAssignmentStates";

/** Graph's maximum $top for /users (1 to 999 inclusive). */
const USERS_PAGE_SIZE = 999;

const SUBSCRIPTION_FIELDS =
  "skuId,skuPartNumber,status,isTrial,totalLicenses,nextLifecycleDateTime";

/** Office 365 active-user-detail CSV -> usage rows (shared by both clients). */
const fetchActiveUserDetail = async (
  token: string,
  period: "D90",
  deadline?: number,
): Promise<ActiveUserDetailReport> => {
  const res = await graphFetch(
    token,
    `${GRAPH}/reports/getOffice365ActiveUserDetail(period='${period}')`,
    deadline,
  );
  return parseActiveUserDetail(await res.arrayBuffer());
};

/** Office 365 activations user detail CSV (shared by both clients). */
const fetchActivationsUserDetail = async (
  token: string,
  deadline?: number,
): Promise<ActivationsReport> => {
  const res = await graphFetch(
    token,
    `${GRAPH}/reports/getOffice365ActivationsUserDetail`,
    deadline,
  );
  return parseActivationsUserDetail(await res.arrayBuffer());
};

/** Microsoft 365 apps usage user detail CSV (shared by both clients). */
const fetchM365AppUserDetail = async (
  token: string,
  period: "D90",
  deadline?: number,
): Promise<M365AppUsageReport> => {
  const res = await graphFetch(
    token,
    `${GRAPH}/reports/getM365AppUserDetail(period='${period}')`,
    deadline,
  );
  return parseM365AppUserDetail(await res.arrayBuffer());
};

/** Exchange mailbox usage detail CSV (shared by both clients). */
const fetchMailboxUsageDetail = async (
  token: string,
  period: "D7",
  deadline?: number,
): Promise<MailboxUsageReport> => {
  const res = await graphFetch(
    token,
    `${GRAPH}/reports/getMailboxUsageDetail(period='${period}')`,
    deadline,
  );
  return parseMailboxUsageDetail(await res.arrayBuffer());
};

/** Copilot usage report (CSV or JSON shape) -> rows (shared by both clients). */
const fetchCopilotUsage = async (
  token: string,
  period: "D90",
  deadline?: number,
): Promise<CopilotUsageRow[]> => {
  const res = await graphFetch(
    token,
    `${GRAPH}/copilot/reports/getMicrosoft365CopilotUsageUserDetail(period='${period}')?$format=text/csv`,
    deadline,
  );
  const contentType = res.headers.get("content-type") ?? "";
  return parseCopilotUsage(
    contentType.includes("json")
      ? ((await res.json()) as CopilotUsageResponse)
      : await res.text(),
  );
};

/**
 * Settles `work` by an absolute deadline: past it the caller gets a
 * deadline_exceeded error, whatever is still pending. MSAL token calls cannot
 * be aborted, so this race is what bounds them. The abandoned work cannot
 * reach the network after the deadline either: every Graph request clamps
 * its timeout to the same deadline and refuses to start once it has passed.
 * Its result is dropped, and a late rejection is swallowed rather than left
 * unhandled.
 */
const settleBy = <T>(work: Promise<T>, deadline: number): Promise<T> => {
  work.catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new GraphHttpError(
            504,
            "deadline_exceeded",
            "Step deadline reached before Graph answered",
          ),
        ),
      Math.max(0, deadline - Date.now()),
    );
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
};

export class MsGraphClient implements GraphClient {
  /** One request deadline shared by every call and retry in the run. */
  private readonly deadline: number;

  constructor(
    private readonly cred: MsCredential,
    deadline: number = requestDeadline(),
    private readonly tokenOptions: Pick<AcquireTokenOptions, "waits"> = {},
  ) {
    this.deadline = deadline;
  }

  /**
   * Runs a Graph call, re-minting a token when Graph itself reports the app's
   * identity is unknown. A token whose service principal is visible is not
   * always accepted by Graph (the SP was deleted or recreated, or the token was
   * cached before it appeared), so retry with a fresh token instead of failing
   * the sync. Token and Graph waits share one deadline, and every Graph request
   * clamps its timeout to it, so no retry can outlive the route budget.
   *
   * `retryDenied` also retries a permission denial. Only the first critical
   * read sets it: see isPermissionDenial for why that error can be transient.
   */
  private async withAppIdentityRetry<T>(
    run: (token: string) => Promise<T>,
    deadline: number = this.deadline,
    { retryDenied = false }: { retryDenied?: boolean } = {},
  ): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const token = await acquireToken(this.cred, {
        ...this.tokenOptions,
        deadline,
      });
      try {
        return await run(token);
      } catch (err) {
        const unknownIdentity = isAppIdentityRejection(err);
        const denied = isPermissionDenial(err);
        // Never keep a token Graph rejected, even on the final attempt: MSAL
        // would hand the same token to the next sync for up to an hour.
        if (unknownIdentity || denied) msalApps.delete(appCacheKey(this.cred));
        if (unknownIdentity || (denied && retryDenied)) {
          if (
            attempt < APP_IDENTITY_WAITS_MS.length &&
            withinDeadline(deadline, APP_IDENTITY_WAITS_MS[attempt]!)
          ) {
            await sleep(APP_IDENTITY_WAITS_MS[attempt]!);
            continue;
          }
        }
        throw err;
      }
    }
  }

  async getLicenseGroupKinds(ids: readonly string[], deadline: number) {
    const until = Math.min(deadline, this.deadline);
    return this.withAppIdentityRetry(async (token) => {
      const kinds = new Map<string, GroupKind>();
      const granted = decodeRoles(token).includes(GROUP_READ_SCOPE);
      if (!granted) return { granted, kinds };
      const select =
        "id,groupTypes,membershipRule,onPremisesSyncEnabled,isAssignableToRole,mailEnabled,securityEnabled";
      const validIds = ids.filter((id) => GUID.test(id));
      for (
        let offset = 0;
        offset < validIds.length && Date.now() < until;
        offset += 20
      ) {
        let pending = validIds.slice(offset, offset + 20);
        for (let attempt = 0; pending.length && attempt < 4; attempt++) {
          const res = await graphFetch(token, `${GRAPH}/$batch`, until, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              requests: pending.map((id) => ({
                id,
                method: "GET",
                url: `/groups/${id}?$select=${select}`,
              })),
            }),
          }).catch(() => null);
          if (!res) return { granted, kinds };
          const { responses } = (await res.json()) as {
            responses?: {
              id: string;
              status: number;
              headers?: Record<string, string>;
              body?: Parameters<typeof classifyGroup>[0] & { id?: string };
            }[];
          };
          let wait = 0;
          const retry: string[] = [];
          for (const response of responses ?? []) {
            if (!pending.includes(response.id)) continue;
            if (
              response.status === 200 &&
              response.body?.id?.toLowerCase() === response.id
            )
              kinds.set(response.id, classifyGroup(response.body));
            if ([429, 500, 502, 503, 504].includes(response.status)) {
              retry.push(response.id);
              const after = Object.entries(response.headers ?? {}).find(
                ([key]) => key.toLowerCase() === "retry-after",
              )?.[1];
              wait = Math.max(
                wait,
                parseRetryAfter(after ?? null, Date.now()) ??
                  RETRY_AFTER_DEFAULT_MS,
              );
            }
          }
          if (attempt === 3 || !retry.length || !withinDeadline(until, wait))
            break;
          pending = retry;
          await sleep(wait);
        }
      }
      return { granted, kinds };
    }, until);
  }

  async getExcludedGroupMembers(ids: readonly string[], deadline: number) {
    const until = Math.min(deadline, this.deadline);
    return this.withAppIdentityRetry(async (token) => {
      if (!decodeRoles(token).includes(GROUP_READ_SCOPE))
        return { reason: "group_scope_missing" } as const;
      const users = new Set<string>();
      let total = 0;
      for (const id of ids) {
        if (!GUID.test(id))
          throw new GraphHttpError(
            502,
            "bad_group_id",
            "Invalid group object ID",
          );
        const rows = await getAllPages<{ id?: unknown }>(
          token,
          `${GRAPH}/groups/${id}/transitiveMembers/microsoft.graph.user?$select=id&$count=true&$top=999`,
          until,
          {
            maxItems: 20_000 - total,
            headers: { ConsistencyLevel: "eventual" },
          },
        );
        total += rows.length;
        for (const row of rows) {
          if (typeof row?.id !== "string" || !GUID.test(row.id))
            throw new GraphHttpError(
              502,
              "bad_member_id",
              "Invalid group member object ID",
            );
          users.add(row.id.toLowerCase());
        }
      }
      return { users };
    }, until).catch((error: unknown) => {
      if (error instanceof GraphHttpError && error.code === "member_limit")
        return { reason: "group_member_limit" } as const;
      throw error;
    });
  }

  async getOrganizationName(): Promise<string | null> {
    try {
      const token = await acquireToken(this.cred, { waits: [] });
      const res = await graphFetch(
        token,
        `${GRAPH}/organization?$select=displayName`,
        this.deadline,
      );
      const body = (await res.json()) as { value?: { displayName?: string }[] };
      return body.value?.[0]?.displayName ?? null;
    } catch (err) {
      // Non-critical, so no wait, but never keep a token Graph denied.
      if (isPermissionDenial(err)) msalApps.delete(appCacheKey(this.cred));
      return null;
    }
  }

  /**
   * The first Graph read of every sync, so it is the one that meets a token
   * minted moments after admin consent: it retries a permission denial. The
   * whole read, token calls included, settles by the deadline, so a token
   * request that starts after the last wait cannot outlive it.
   */
  async getSubscribedSkus(): Promise<GraphSubscribedSku[]> {
    return settleBy(
      this.withAppIdentityRetry(
        (token) =>
          getAllPages<GraphSubscribedSku>(
            token,
            `${GRAPH}/subscribedSkus`,
            this.deadline,
          ),
        this.deadline,
        { retryDenied: true },
      ),
      this.deadline,
    );
  }

  /**
   * One user's current license assignments, read live right before a reclaim
   * removes or restores anything (User.Read.All, read-only like every
   * connector call). Null when the user no longer exists.
   */
  async getUserLicenses(graphUserId: string): Promise<{
    id: string;
    accountEnabled: boolean;
    userPrincipalName: string;
    displayName: string | null;
    assignedLicenses: { skuId: string; disabledPlans: string[] }[];
    licenseAssignmentStates: GraphUser["licenseAssignmentStates"];
  } | null> {
    const url = `${GRAPH}/users/${encodeURIComponent(graphUserId)}?$select=id,accountEnabled,userPrincipalName,displayName,assignedLicenses,licenseAssignmentStates`;
    return settleBy(
      this.withAppIdentityRetry(async (token) => {
        try {
          const res = await graphFetch(token, url, this.deadline);
          return (await res.json()) as {
            id: string;
            accountEnabled: boolean;
            userPrincipalName: string;
            displayName: string | null;
            assignedLicenses: { skuId: string; disabledPlans: string[] }[];
            licenseAssignmentStates: GraphUser["licenseAssignmentStates"];
          };
        } catch (err) {
          if (err instanceof GraphHttpError && err.status === 404) return null;
          throw err;
        }
      }),
      this.deadline,
    );
  }

  /**
   * Readable with the connector's existing directory permissions (verified
   * app-only). The caller treats every failure as non-critical and passes a
   * short deadline so neither throttling nor a slow token refresh can use up
   * the sync budget: the whole call, MSAL included, settles by it.
   */
  async getSubscriptions(deadline: number): Promise<GraphSubscription[]> {
    const until = Math.min(deadline, this.deadline);
    return settleBy(
      this.withAppIdentityRetry(
        (token) =>
          getAllPages<GraphSubscription>(
            token,
            `${GRAPH}/directory/subscriptions?$select=${SUBSCRIPTION_FIELDS}`,
            until,
          ),
        until,
      ),
      until,
    );
  }

  async getReportConcealment(): Promise<boolean | null> {
    try {
      const body = await this.withAppIdentityRetry(async (token) => {
        const res = await graphFetch(
          token,
          `${GRAPH}/admin/reportSettings`,
          this.deadline,
        );
        return (await res.json()) as { displayConcealedNames?: boolean };
      });
      return body.displayConcealedNames ?? null;
    } catch {
      // ReportSettings.Read.All might not be granted on older consents.
      return null;
    }
  }

  async listUsers(opts: {
    includeSignInActivity: boolean;
  }): Promise<GraphUser[]> {
    const select = opts.includeSignInActivity
      ? `${USER_FIELDS},signInActivity`
      : USER_FIELDS;
    // 999 is Graph's maximum users page size (1000 is rejected), verified
    // with and without signInActivity. Fewer pages keep large tenants well
    // inside the sync budget.
    const url = `${GRAPH}/users?$select=${select}&$top=${USERS_PAGE_SIZE}`;
    try {
      return await this.withAppIdentityRetry((token) =>
        getAllPages<GraphUser>(token, url, this.deadline),
      );
    } catch (err) {
      // signInActivity is gated twice for app-only callers: tenant Entra ID P1
      // AND AuditLog.Read.All consent. Either denial degrades the same way the
      // delegated client already handles it; drop sign-in data and let the sync
      // fall back to usage reports rather than failing the whole run.
      if (
        opts.includeSignInActivity &&
        (isAuthDenied(err) ||
          (err instanceof GraphHttpError &&
            (err.code ===
              "Authentication_RequestFromNonPremiumTenantOrB2CTenant" ||
              /premium/i.test(err.message))))
      ) {
        throw new PremiumLicenseRequiredError(
          err instanceof Error ? err.message : String(err),
        );
      }
      throw err;
    }
  }

  async getActiveUserDetail(period: "D90"): Promise<ActiveUserDetailReport> {
    return this.withAppIdentityRetry((token) =>
      fetchActiveUserDetail(token, period, this.deadline),
    );
  }

  async getCopilotUsage(period: "D90"): Promise<CopilotUsageRow[]> {
    return this.withAppIdentityRetry((token) =>
      fetchCopilotUsage(token, period, this.deadline),
    );
  }

  async getOffice365ActivationsUserDetail(
    deadline?: number,
  ): Promise<ActivationsReport> {
    const until =
      deadline === undefined
        ? this.deadline
        : Math.min(deadline, this.deadline);
    return settleBy(
      this.withAppIdentityRetry(
        (token) => fetchActivationsUserDetail(token, until),
        until,
      ),
      until,
    );
  }

  async getM365AppUserDetail(
    period: "D90",
    deadline?: number,
  ): Promise<M365AppUsageReport> {
    const until =
      deadline === undefined
        ? this.deadline
        : Math.min(deadline, this.deadline);
    return settleBy(
      this.withAppIdentityRetry(
        (token) => fetchM365AppUserDetail(token, period, until),
        until,
      ),
      until,
    );
  }

  async getMailboxUsageDetail(
    period: "D7",
    deadline?: number,
  ): Promise<MailboxUsageReport> {
    const until =
      deadline === undefined
        ? this.deadline
        : Math.min(deadline, this.deadline);
    return settleBy(
      this.withAppIdentityRetry(
        (token) => fetchMailboxUsageDetail(token, period, until),
        until,
      ),
      until,
    );
  }
}

/**
 * Graph's "the identity of the calling application could not be established"
 * response: Graph accepted the token but cannot resolve a service principal for
 * the calling app.
 */
const isAppIdentityRejection = (err: unknown): boolean =>
  err instanceof GraphHttpError &&
  (/Authorization_IdentityNotFound/i.test(err.code ?? "") ||
    /identity of the calling application could not be established/i.test(
      err.message,
    ));

/**
 * Graph's 403 Authorization_RequestDenied ("Insufficient privileges to complete
 * the operation"): the token's roles claim lacks the permission for this read.
 * Right after admin consent this is transient: Entra creates the app role
 * assignments one by one, and a token minted a second later can carry some
 * roles but not all. Observed 2026-11-03: roles granted 15:34:25Z, first sync
 * at 15:34:26Z denied on /subscribedSkus; the response shape was confirmed
 * against Graph v1.0 app-only.
 */
const isPermissionDenial = (err: unknown): boolean =>
  err instanceof GraphHttpError &&
  err.status === 403 &&
  err.code === "Authorization_RequestDenied";

/** 401/403: the delegated caller lacks the directory role for this read. */
const isAuthDenied = (err: unknown): boolean =>
  err instanceof GraphHttpError && (err.status === 401 || err.status === 403);

/**
 * GraphClient over a delegated user access token, used by the one-shot
 * instant scan. Unlike the app-only client, delegated reads are bounded by the
 * signed-in USER'S directory roles on top of the consented scopes: usage
 * and Copilot reports need a reports-capable role (Reports Reader, Global
 * Reader, ...), signInActivity additionally needs Entra ID P1, and
 * /admin/reportSettings is admin-only. Every role-bounded source therefore
 * degrades on 401/403 into the same signal-absent shapes the sync pipeline
 * already handles for non-P1/concealed tenants. Only the directory reads
 * (users, subscribedSkus) may fail the scan: without them there is nothing
 * to analyze. It does not read /directory/subscriptions (not verified for
 * delegated tokens), so instant scans record that step as skipped.
 */
export class DelegatedGraphClient implements GraphClient {
  private readonly deadline: number;

  constructor(
    private readonly accessToken: string,
    deadline: number = requestDeadline(),
  ) {
    this.deadline = deadline;
  }

  async getOrganizationName(): Promise<string | null> {
    try {
      const res = await graphFetch(
        this.accessToken,
        `${GRAPH}/organization?$select=displayName`,
        this.deadline,
      );
      const body = (await res.json()) as { value?: { displayName?: string }[] };
      return body.value?.[0]?.displayName ?? null;
    } catch {
      return null;
    }
  }

  async getSubscribedSkus(): Promise<GraphSubscribedSku[]> {
    // Plain directory read (delegated LicenseAssignment.Read.All suffices,
    // no role needed). Critical: a failure here fails the scan, same as
    // the app-only sync.
    return getAllPages<GraphSubscribedSku>(
      this.accessToken,
      `${GRAPH}/subscribedSkus`,
      this.deadline,
    );
  }

  async getReportConcealment(): Promise<boolean | null> {
    try {
      const res = await graphFetch(
        this.accessToken,
        `${GRAPH}/admin/reportSettings`,
        this.deadline,
      );
      const body = (await res.json()) as { displayConcealedNames?: boolean };
      return body.displayConcealedNames ?? null;
    } catch {
      // Admin-only endpoint: most scan users get a 403 here. Unknown
      // concealment is handled downstream (joined.concealed fallback).
      return null;
    }
  }

  async listUsers(opts: {
    includeSignInActivity: boolean;
  }): Promise<GraphUser[]> {
    const select = opts.includeSignInActivity
      ? `${USER_FIELDS},signInActivity`
      : USER_FIELDS;
    const url = `${GRAPH}/users?$select=${select}&$top=${USERS_PAGE_SIZE}`;
    try {
      return await getAllPages<GraphUser>(this.accessToken, url, this.deadline);
    } catch (err) {
      // signInActivity is doubly gated for delegated callers: tenant P1 AND
      // an auditlog-capable user role. Either denial degrades the same way:
      // the sync retries without sign-in data and falls back to usage reports.
      if (
        opts.includeSignInActivity &&
        (isAuthDenied(err) ||
          (err instanceof GraphHttpError &&
            (err.code ===
              "Authentication_RequestFromNonPremiumTenantOrB2CTenant" ||
              /premium/i.test(err.message))))
      ) {
        throw new PremiumLicenseRequiredError(
          err instanceof Error ? err.message : String(err),
        );
      }
      throw err; // plain user list failing is fatal: nothing to analyze
    }
  }

  async getActiveUserDetail(period: "D90"): Promise<ActiveUserDetailReport> {
    // The sync records report failures as warnings and preserves activity
    // when prior report coverage exists.
    return fetchActiveUserDetail(this.accessToken, period, this.deadline);
  }

  async getCopilotUsage(period: "D90"): Promise<CopilotUsageRow[]> {
    // Role-bounded like the usage report; failure -> warning step and
    // copilotSignal "none" downstream.
    return fetchCopilotUsage(this.accessToken, period, this.deadline);
  }

  async getOffice365ActivationsUserDetail(
    deadline?: number,
  ): Promise<ActivationsReport> {
    const until =
      deadline === undefined
        ? this.deadline
        : Math.min(deadline, this.deadline);
    return settleBy(fetchActivationsUserDetail(this.accessToken, until), until);
  }

  async getM365AppUserDetail(
    period: "D90",
    deadline?: number,
  ): Promise<M365AppUsageReport> {
    const until =
      deadline === undefined
        ? this.deadline
        : Math.min(deadline, this.deadline);
    return settleBy(
      fetchM365AppUserDetail(this.accessToken, period, until),
      until,
    );
  }

  async getMailboxUsageDetail(
    period: "D7",
    deadline?: number,
  ): Promise<MailboxUsageReport> {
    const until =
      deadline === undefined
        ? this.deadline
        : Math.min(deadline, this.deadline);
    return settleBy(
      fetchMailboxUsageDetail(this.accessToken, period, until),
      until,
    );
  }
}
