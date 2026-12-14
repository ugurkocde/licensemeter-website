import { requestBaseUrl } from "~/server/auth/requestBaseUrl";
import { after, NextResponse, type NextRequest } from "next/server";

import { env } from "~/env";
import { AADSTS, aadsts } from "~/lib/msAuthError";
import { finishHandoffAuthentication } from "~/server/auth/consentHandoff";
import {
  getScanClient,
  getSignInClient,
  SCAN_SCOPES,
  SIGNIN_SCOPES,
  signInRedirectUri,
} from "~/server/auth/msal";
import {
  sessionIdentityOf,
  verifyEntraIdToken,
  type VerifiedEntraClaims,
} from "~/server/auth/verifyIdToken";
import {
  createSessionToken,
  expiredOAuthCookie,
  readOAuthCookie,
  SESSION_COOKIE,
  sessionCookieOptions,
  type OAuthPayload,
} from "~/server/auth/session";
import { auth } from "~/server/auth";
import { WORKSPACE_COOKIE, workspaceCookieOptions } from "~/server/access";
import { db } from "~/server/db";
import { notifyOps } from "~/server/ops";
import { firstSignInAlert, recordSignin } from "~/server/signinStats";
import { startTrialsAtSignIn } from "~/server/trialStore";
import { resolveScanTenant, runDelegatedScan } from "~/server/scan";
import { requestDeadline } from "~/server/sync/deadline";
import { withoutQueryParams } from "~/server/opsError";

/** The delegated instant scan runs inside after() on this route. */
export const maxDuration = 300;

/** The ?error= codes the sign-in page has a message for. */
type SignInErrorCode = "failed" | "declined" | "expired";

const backToSignIn = (
  req: NextRequest,
  code: SignInErrorCode,
  reason: string,
) => {
  console.error(`[auth] sign-in failed (${code}): ${reason}`);
  const res = NextResponse.redirect(
    new URL(`/sign-in?error=${code}`, requestBaseUrl(req)),
  );
  res.cookies.set(expiredOAuthCookie());
  return res;
};

const backToConnect = (req: NextRequest, code: string, reason: string) => {
  console.error(`[scan] instant scan aborted (${code}): ${reason}`);
  const res = NextResponse.redirect(
    new URL(`/app/connectors/microsoft?error=${code}`, requestBaseUrl(req)),
  );
  res.cookies.set(expiredOAuthCookie());
  return res;
};

/** Consent errors that mean "your tenant requires an admin for this". */
const NEEDS_ADMIN_PATTERN = new RegExp(
  `${aadsts(AADSTS.consentDeclined, AADSTS.adminConsentRequired, AADSTS.adminConsentRequestAccess, AADSTS.consentRequired)}|admin`,
  "i",
);

/**
 * Instant-scan return leg (oauth cookie carries kind:"scan"): the user must
 * still hold a valid session: the scan piggybacks on it and NEVER creates
 * or modifies the session cookie. Redeems the code for a one-shot delegated
 * Graph token, applies the same workspace guard matrix as the CSV import,
 * kicks the sync after the redirect and lets the connect page poll it.
 */
const handleScanCallback = async (
  req: NextRequest,
  oauth: OAuthPayload,
): Promise<Response> => {
  // The scan runs inside after(), so the deadline covers redemption too.
  const deadline = requestDeadline();
  const params = req.nextUrl.searchParams;
  const code = params.get("code");
  const state = params.get("state");
  const error = params.get("error");

  const session = await auth();
  if (!session?.user?.oid) {
    const res = NextResponse.redirect(new URL("/", requestBaseUrl(req)));
    res.cookies.set(expiredOAuthCookie());
    return res;
  }
  if (session.user.isDemo) {
    return backToConnect(req, "scan_demo", "demo session");
  }

  if (error) {
    const detail = `${error}: ${params.get("error_description") ?? ""}`;
    return backToConnect(
      req,
      NEEDS_ADMIN_PATTERN.test(detail) ? "scan_needs_admin" : "scan_declined",
      detail,
    );
  }
  if (!code || !state || state !== oauth.state) {
    return backToConnect(req, "invalid_state", "state mismatch");
  }

  let accessToken: string;
  let claims: VerifiedEntraClaims;
  try {
    const result = await getScanClient().acquireTokenByCode({
      code,
      scopes: SCAN_SCOPES,
      redirectUri: signInRedirectUri(),
      codeVerifier: oauth.verifier,
    });
    if (!result.accessToken) throw new Error("no access token in redemption");
    accessToken = result.accessToken;
    claims = await verifyEntraIdToken(
      result.idToken,
      env.AUTH_MICROSOFT_ENTRA_ID_ID ?? "",
    );
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return backToConnect(
      req,
      NEEDS_ADMIN_PATTERN.test(detail) ? "scan_needs_admin" : "scan_declined",
      `token redemption failed: ${detail}`,
    );
  }

  // The session IS a Microsoft identity, so the scan token must belong to that
  // same signed-in user.
  if (claims.tid !== session.user.tid || claims.oid !== session.user.oid) {
    return backToConnect(req, "scan_mismatch", "token identity != session");
  }

  const upn = claims.preferred_username ?? claims.email ?? session.user.upn;
  const resolved = await resolveScanTenant({
    ms: {
      tid: claims.tid,
      upn,
      name: claims.name,
      email: claims.email ?? claims.preferred_username ?? null,
    },
    actor: { oid: session.user.oid },
    isDemo: session.user.isDemo,
  });
  if (!resolved.ok) return backToConnect(req, resolved.error, "guard matrix");
  const tenantId = resolved.tenantId;

  void notifyOps(`instant scan started for workspace ${tenantId}`, {
    logLevel: "info",
  });

  // The scan runs after the redirect is sent; the connect page polls the
  // sync status exactly like the consent flow's first sync.
  after(async () => {
    await runDelegatedScan(tenantId, accessToken, deadline);
  });

  const res = NextResponse.redirect(
    new URL("/app/connectors/microsoft?status=syncing", requestBaseUrl(req)),
  );
  res.cookies.set(expiredOAuthCookie());
  // Make the scanned workspace the active one so the poller (and /app)
  // land on it, same as the CSV import. The session cookie stays untouched.
  res.cookies.set(WORKSPACE_COOKIE, tenantId, workspaceCookieOptions());
  return res;
};

/**
 * Auth-code redirect leg: validate state, redeem the code via MSAL (which
 * performs the token exchange over TLS directly with Entra), establish the
 * session from the id_token claims. The integrity-protected OAuth cookie's
 * kind branches the delegated instant scan off before the sign-in logic.
 */
export const GET = async (req: NextRequest) => {
  const handoff = await finishHandoffAuthentication(req);
  if (handoff) return handoff;
  const params = req.nextUrl.searchParams;
  const code = params.get("code");
  const state = params.get("state");
  const error = params.get("error");

  const oauth = await readOAuthCookie();
  if (oauth?.kind === "scan") return handleScanCallback(req, oauth);

  if (error) {
    return backToSignIn(
      req,
      error === "access_denied" ? "declined" : "failed",
      `${error}: ${params.get("error_description") ?? ""}`,
    );
  }

  if (!oauth) {
    return backToSignIn(req, "expired", "missing or expired oauth cookie");
  }
  if (!code || !state || state !== oauth.state) {
    return backToSignIn(req, "failed", "state mismatch");
  }

  let claims: VerifiedEntraClaims;
  try {
    const result = await getSignInClient().acquireTokenByCode({
      code,
      scopes: SIGNIN_SCOPES,
      redirectUri: signInRedirectUri(),
      codeVerifier: oauth.verifier,
    });
    // Signature + audience + per-tenant issuer verification (Microsoft JWKS).
    claims = await verifyEntraIdToken(
      result.idToken,
      env.AUTH_MICROSOFT_ENTRA_ID_ID ?? "",
    );
  } catch (err) {
    return backToSignIn(
      req,
      "failed",
      `token redemption failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const identity = sessionIdentityOf(claims);
  // System scope: sign-in statistics and trial enrollment can span workspaces.
  // Label for the sign-in statistics and the ops note only.
  const upn = identity.upn || (claims.email ?? "");

  // First-time identities are a founder signal; returning ones just update stats.
  try {
    const count = await recordSignin(db, {
      oid: claims.oid,
      tid: claims.tid,
      upn,
      signupSource: oauth.from ?? null,
    });
    if (count === 1) {
      void notifyOps(firstSignInAlert(claims.tid), { logLevel: "info" });
    }
  } catch (err) {
    console.error("[auth] sign-in tracking failed", withoutQueryParams(err));
  }

  // An existing workspace starts its reverse trial at the next sign-in of an
  // owner or admin. Best effort: it never blocks the sign-in.
  try {
    await startTrialsAtSignIn(claims.oid);
  } catch (err) {
    console.error(
      "[auth] reverse trial start failed",
      err instanceof Error ? err.message : String(err),
    );
  }

  const token = await createSessionToken(identity);

  // returnTo was validated again inside readOAuthCookie; absent or invalid
  // values fall back to the default landing.
  const res = NextResponse.redirect(
    new URL(oauth.returnTo ?? "/app", requestBaseUrl(req)),
  );
  res.cookies.set(expiredOAuthCookie());
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  return res;
};
