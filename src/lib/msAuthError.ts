export const AADSTS = {
  invalidClientSecret: "AADSTS7000215",
  expiredClientSecret: "AADSTS7000222",
  invalidClientAssertionSignature: "AADSTS700027",
  applicationNotFound: "AADSTS700016",
  missingServicePrincipal: "AADSTS7000229",
  consentRequired: "AADSTS65001",
  consentDeclined: "AADSTS65004",
  consentActionFailed: "AADSTS650051",
  tenantNotFound: "AADSTS90002",
  adminConsentRequired: "AADSTS90094",
  adminConsentRequestAccess: "AADSTS90095",
} as const;

export const aadsts = (...codes: (typeof AADSTS)[keyof typeof AADSTS][]) =>
  codes.join("|");

export const CONSENT_MISSING_VERIFY_ERROR =
  "Admin consent for LicenseMeter is missing or was removed in your tenant.";

export const CONSENT_MISSING_PATTERN = `${aadsts(AADSTS.missingServicePrincipal, AADSTS.consentRequired, AADSTS.applicationNotFound)}|missing service principal|was not found in the directory`;

/**
 * App-only authentication failures of a Microsoft sync (expired or revoked
 * credential, missing consent), as opposed to data errors. Matches
 * MSAL/AADSTS token-acquisition codes only, deliberately not the bare word
 * "certificate", which can appear in unrelated Graph error bodies
 * (the signature error code covers cert-credential failures, "client assertion"
 * the JWT-assertion path). Kept as source text so the same pattern can run
 * in Postgres (`~*`) and in JavaScript.
 */
export const APP_AUTH_ERROR_PATTERN = `${CONSENT_MISSING_PATTERN}|${aadsts(AADSTS.invalidClientSecret, AADSTS.invalidClientAssertionSignature, AADSTS.expiredClientSecret)}|invalid_client|invalid client secret|client assertion|acquire app-only token`;

export const isAppAuthError = (message: string): boolean =>
  new RegExp(APP_AUTH_ERROR_PATTERN, "i").test(message);

const CONNECTOR_CREDENTIAL_PATTERN = new RegExp(
  `${aadsts(AADSTS.invalidClientSecret, AADSTS.expiredClientSecret, AADSTS.invalidClientAssertionSignature)}|client assertion`,
  "i",
);

/**
 * Whether a failed managed sync was rejected because of LicenseMeter's own
 * connector credential (secret invalid or expired, certificate or client
 * assertion rejected) rather than a missing consent in the customer's tenant.
 * Granting admin consent again cannot fix these, so the connector page must
 * not offer it as the remedy.
 */
export const isConnectorCredentialError = (
  message: string | null | undefined,
): boolean => Boolean(message) && CONNECTOR_CREDENTIAL_PATTERN.test(message!);

export const isConsentMissingError = (
  message: string | null | undefined,
): boolean => new RegExp(CONSENT_MISSING_PATTERN, "i").test(message ?? "");

export const classifyMsAuthError = (
  message: string | null | undefined,
): "consent_missing" | "connector_credential" | "other_auth" | null => {
  if (isConsentMissingError(message)) return "consent_missing";
  if (isConnectorCredentialError(message)) return "connector_credential";
  return message && isAppAuthError(message) ? "other_auth" : null;
};
