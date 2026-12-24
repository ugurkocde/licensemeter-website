import { ConfidentialClientApplication } from "@azure/msal-node";

import { env } from "~/env";
import { GUID } from "~/lib/metering";
import { AADSTS, aadsts } from "~/lib/msAuthError";
import { reclaimRoles, RECLAIM_ROLE } from "~/lib/reclaim";
import { logErrorText } from "~/server/opsError";

/** How the reclaim app authenticates in one customer tenant. */
export type ReclaimCredential =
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

export const RECLAIM_ERRORS: Record<string, string> = {
  configuration:
    "One-click reclaim is not configured on this installation. Ask the operator to configure its separate Microsoft application, or use your own app registration.",
  consent: `Microsoft has not granted ${RECLAIM_ROLE} to the reclaim app in this tenant yet. Approve consent, allow a few minutes for it to take effect, then verify again.`,
  credential:
    "Microsoft refused the app credentials. Check the application ID, the client secret or certificate, and that the secret has not expired.",
  wrong_tenant:
    "The token was issued for a different Microsoft tenant than the one connected to this workspace.",
  extra: `The reclaim app holds more Microsoft Graph application permissions than ${RECLAIM_ROLE}. Remove the other permissions from the app registration, then verify again.`,
  directory_role:
    "The reclaim app is assigned a Microsoft Entra administrator role. Remove the role assignment from the app, then verify again.",
  unavailable: "Microsoft could not be reached. Try again in a minute.",
  expired:
    "This approval is older than 14 days. Stop the request and file a new one from the current findings.",
};

export class ReclaimError extends Error {
  constructor(
    public code: string,
    /** Extra application permissions found on the token, for "extra". */
    public extra: string[] = [],
  ) {
    const base = RECLAIM_ERRORS[code] ?? RECLAIM_ERRORS.unavailable!;
    super(extra.length > 0 ? `${base} Found: ${extra.join(", ")}.` : base);
  }
}

export const reclaimErrorText = (err: unknown): string =>
  err instanceof ReclaimError ? err.message : RECLAIM_ERRORS.unavailable!;

const sameId = (a: string | undefined, b: string | undefined) =>
  a !== undefined && a.toLowerCase() === b?.toLowerCase();

/** App ids the reclaim app must never share: sign-in, connector, metering. */
export const reservedClientIds = (): string[] =>
  [
    env.CONNECTOR_CLIENT_ID,
    env.AUTH_MICROSOFT_ENTRA_ID_ID,
    env.METERING_CLIENT_ID,
  ].filter((id): id is string => Boolean(id));

/** Whether the managed reclaim app is configured, and kept separate. */
export function reclaimConfigured(): boolean {
  const id = env.RECLAIM_CLIENT_ID;
  return Boolean(
    id &&
    env.RECLAIM_CLIENT_SECRET &&
    !reservedClientIds().some((reserved) => sameId(reserved, id)),
  );
}

const buildApp = (cred: ReclaimCredential): ConfidentialClientApplication => {
  const authority = `https://login.microsoftonline.com/${cred.tid}`;
  if (cred.mode === "managed") {
    if (!reclaimConfigured()) throw new ReclaimError("configuration");
    return new ConfidentialClientApplication({
      auth: {
        clientId: env.RECLAIM_CLIENT_ID!,
        clientSecret: env.RECLAIM_CLIENT_SECRET!,
        authority,
      },
    });
  }
  if (reservedClientIds().some((id) => sameId(id, cred.clientId)))
    throw new ReclaimError("configuration");
  if (cred.credType === "secret")
    return new ConfidentialClientApplication({
      auth: { clientId: cred.clientId, clientSecret: cred.secret, authority },
    });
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

type Claims = { roles?: unknown; tid?: unknown; oid?: unknown; wids?: unknown };

const decodeClaims = (jwt: string): Claims => {
  try {
    return JSON.parse(
      Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString("utf8"),
    ) as Claims;
  } catch {
    return {};
  }
};

/**
 * Checks a freshly issued app-only token: it must name this tenant, carry the
 * service principal identity, and hold exactly the reclaim permission. The
 * token comes straight from Microsoft over TLS, so its claims are trusted
 * without a signature check, like the connector and metering consent checks.
 */
export function checkReclaimToken(jwt: string, tid: string): void {
  const claims = decodeClaims(jwt);
  if (typeof claims.tid !== "string" || !sameId(claims.tid, tid))
    throw new ReclaimError("wrong_tenant");
  // No oid: the service principal is not visible yet, so consent is pending.
  if (typeof claims.oid !== "string") throw new ReclaimError("consent");
  const roles = Array.isArray(claims.roles)
    ? claims.roles.filter((r): r is string => typeof r === "string")
    : [];
  const check = reclaimRoles(roles);
  if (!check.ok)
    throw check.code === "extra"
      ? new ReclaimError("extra", check.extra)
      : new ReclaimError("consent");
  // Entra directory roles assigned to the service principal (User
  // Administrator, Global Administrator, ...) appear as role template ids in
  // wids and would make the stored credential far stronger than the one
  // permission. Entra also adds an implicit default role to every token, which
  // carries no admin rights. Any other id blocks, so a role this list does
  // not know about is refused rather than let through.
  const wids = Array.isArray(claims.wids)
    ? claims.wids.filter(
        (w): w is string =>
          typeof w === "string" && !DEFAULT_ROLES.has(w.toLowerCase()),
      )
    : [];
  if (wids.length > 0)
    throw new ReclaimError(
      "directory_role",
      wids.map((w) => `directory role ${w}`),
    );
}

/**
 * Implicit default role templates Entra puts in wids without any role
 * assignment. Neither is a built-in administrator role: neither appears in
 * Microsoft's list of Entra built-in roles, and no assignment can be removed
 * for them.
 */
export const DEFAULT_ROLES: ReadonlySet<string> = new Set([
  // Every member user.
  "b79fbf4d-3ef9-4689-8143-76b194e85509",
  // Every service principal: app-only tokens carry it as soon as admin consent
  // creates the service principal.
  "0997a1d0-0d1d-4acb-b408-d5ca73121e90",
]);

// Specific codes first: the application-not-found text also mentions consent
// ("... or consented to by any user").
const CREDENTIAL_ERRORS = new RegExp(
  `${aadsts(AADSTS.invalidClientSecret, AADSTS.expiredClientSecret, AADSTS.invalidClientAssertionSignature)}|invalid client secret|certificate|thumbprint`,
  "i",
);
const UNKNOWN_APP = new RegExp(AADSTS.applicationNotFound, "i");
const NOT_CONSENTED = new RegExp(
  `${aadsts(AADSTS.consentActionFailed, AADSTS.consentRequired, AADSTS.missingServicePrincipal)}|consent`,
  "i",
);

/** The error code for a failed token request, from Microsoft's message. */
export function tokenErrorCode(
  message: string,
  mode: ReclaimCredential["mode"],
): string {
  // An app unknown in this tenant: a wrong application id for your own app,
  // consent never granted for LicenseMeter's.
  if (UNKNOWN_APP.test(message))
    return mode === "byo" ? "credential" : "consent";
  if (mode === "byo" && CREDENTIAL_ERRORS.test(message)) return "credential";
  if (NOT_CONSENTED.test(message)) return "consent";
  return "unavailable";
}

/** An app-only Graph token for the reclaim app, checked before it is used. */
export async function reclaimToken(cred: ReclaimCredential): Promise<string> {
  if (!GUID.test(cred.tid)) throw new ReclaimError("wrong_tenant");
  const app = buildApp(cred);
  let token: string | undefined;
  try {
    const result = await app.acquireTokenByClientCredential({
      scopes: ["https://graph.microsoft.com/.default"],
    });
    token = result?.accessToken;
  } catch (err) {
    const message = logErrorText(err);
    // Log only the message: MSAL errors can carry request context.
    console.error("[reclaim] token acquisition failed:", message);
    throw new ReclaimError(tokenErrorCode(message, cred.mode));
  }
  if (!token) throw new ReclaimError("consent");
  checkReclaimToken(token, cred.tid);
  return token;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Verifies consent, waiting out the minute a new service principal can take
 * to show up in tokens. Only "consent" is retried; a wrong tenant, extra
 * permissions or bad credentials will not fix themselves.
 */
export async function verifyReclaimCredential(
  cred: ReclaimCredential,
  waits: readonly number[] = [10_000, 20_000],
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await reclaimToken(cred);
      return;
    } catch (err) {
      const wait = waits[attempt];
      if (
        !(err instanceof ReclaimError) ||
        err.code !== "consent" ||
        wait === undefined
      )
        throw err;
      await sleep(wait);
    }
  }
}

const GRAPH = "https://graph.microsoft.com/v1.0";
const WRITE_TIMEOUT_MS = 30_000;
const MAX_THROTTLE_WAIT_MS = 30_000;

/** A failed license change, with a message safe to show and store. */
export class ReclaimWriteError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    /**
     * True when Microsoft certainly changed nothing: no attempt was sent, or
     * every attempt was refused with 429. A 503 or a lost answer may have
     * been applied, so it never counts.
     */
    public readonly unchanged = false,
    /** True when an earlier attempt of the same change may have applied. */
    public readonly maybeApplied = false,
  ) {
    super(message);
  }
}

/**
 * Turns a Graph error into a short message for the admin. The raw body never
 * leaves this function: it can name other users or internal ids.
 */
export function writeErrorMessage(
  status: number,
  graphMessage: string,
): string {
  if (status === 404) return "The user no longer exists in Microsoft Entra.";
  if (status === 401 || status === 403)
    return "Microsoft refused the change. Check that the reclaim app still has its permission.";
  if (status === 429 || status === 503)
    return "Microsoft is limiting requests right now. Try this user again later.";
  if (/dependent|depend/i.test(graphMessage))
    return "Another license on this user depends on this one (for example an add-on). Remove the add-on first or include it in the request.";
  if (/group/i.test(graphMessage))
    return "The license now comes through a group. Remove the user from the group in Microsoft Entra instead.";
  if (
    /(insufficient|not enough|no available).*(license|unit|seat)/i.test(
      graphMessage,
    )
  )
    return "No free license is available to restore. Free or buy one seat, then try again.";
  if (status >= 500)
    return "Microsoft returned a server error. Try again later.";
  return "Microsoft did not accept the change.";
}

const sleepMs = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * POST /users/{id}/assignLicense with the reclaim app's token. Retries a
 * throttled request after Retry-After while the deadline allows.
 */
export async function assignLicense(
  token: string,
  graphUserId: string,
  body: {
    addLicenses: { skuId: string; disabledPlans: string[] }[];
    removeLicenses: string[];
  },
  deadline: number,
): Promise<void> {
  // Set once an earlier attempt got an answer other than a clear 429
  // refusal (a 503 may still have been applied).
  let maybeApplied = false;
  for (let attempt = 0; ; attempt++) {
    const left = deadline - Date.now();
    if (left <= 1_000)
      throw new ReclaimWriteError(
        504,
        "The run reached its time limit before this user. Continue the request.",
        !maybeApplied,
        maybeApplied,
      );
    const res = await fetch(
      `${GRAPH}/users/${encodeURIComponent(graphUserId)}/assignLicense`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Math.min(WRITE_TIMEOUT_MS, left)),
      },
    );
    if (res.ok) {
      await res.arrayBuffer().catch(() => undefined);
      return;
    }
    const refused = res.status === 429;
    let message = "";
    try {
      const parsed = (await res.json()) as { error?: { message?: string } };
      message = parsed.error?.message ?? "";
    } catch {
      // non-JSON body
    }
    if ((res.status === 429 || res.status === 503) && attempt < 3) {
      const header = Number(res.headers.get("retry-after"));
      const wait =
        Number.isFinite(header) && header > 0 ? header * 1000 : 5_000;
      // Never retry before Microsoft's Retry-After: when the full wait does
      // not fit, give up now and let Continue try later.
      if (
        wait <= MAX_THROTTLE_WAIT_MS &&
        Date.now() + wait < deadline - 1_000
      ) {
        if (!refused) maybeApplied = true;
        await sleepMs(wait);
        continue;
      }
    }
    console.error("[reclaim] assignLicense failed:", res.status);
    throw new ReclaimWriteError(
      res.status,
      writeErrorMessage(res.status, message),
      refused && !maybeApplied,
      maybeApplied,
    );
  }
}
