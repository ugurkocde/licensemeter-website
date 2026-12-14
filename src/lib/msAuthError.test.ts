import { describe, expect, it } from "vitest";

import {
  AADSTS,
  classifyMsAuthError,
  isAppAuthError,
  isConnectorCredentialError,
} from "./msAuthError";

describe("isConnectorCredentialError", () => {
  it("flags rejected LicenseMeter credentials", () => {
    expect(
      isConnectorCredentialError(
        "invalid_client: AADSTS7000215: Invalid client secret provided.",
      ),
    ).toBe(true);
    expect(
      isConnectorCredentialError(
        "invalid_client: AADSTS7000222: The provided client secret keys are expired.",
      ),
    ).toBe(true);
    expect(
      isConnectorCredentialError(
        "AADSTS700027: Client assertion failed signature validation.",
      ),
    ).toBe(true);
  });

  it("treats a missing enterprise app or consent as the tenant's side", () => {
    expect(
      isConnectorCredentialError(
        "invalid_client: Error(s): 7000229 - Description: AADSTS7000229: The client application is missing service principal in the tenant.",
      ),
    ).toBe(false);
    expect(
      isConnectorCredentialError(
        "unauthorized_client: AADSTS700016: Application was not found in the directory.",
      ),
    ).toBe(false);
  });

  it("is false without an error", () => {
    expect(isConnectorCredentialError(null)).toBe(false);
    expect(isConnectorCredentialError(undefined)).toBe(false);
    expect(isConnectorCredentialError("")).toBe(false);
  });
});

describe("isAppAuthError", () => {
  it("matches token-acquisition failures", () => {
    for (const message of [
      "invalid_client: AADSTS7000229: missing service principal",
      "AADSTS700016: Application was not found in the directory",
      "AADSTS7000222: client secret keys are expired",
      "Could not acquire app-only token",
    ]) {
      expect(isAppAuthError(message)).toBe(true);
    }
  });

  it("ignores data and network errors", () => {
    expect(isAppAuthError("fetch failed: getaddrinfo ENOTFOUND")).toBe(false);
    expect(isAppAuthError("Graph 429: too many requests")).toBe(false);
    expect(isAppAuthError("certificate in a Graph error body")).toBe(false);
  });
});

describe("classifyMsAuthError", () => {
  it("classifies every shared Microsoft error code", () => {
    const expected = {
      invalidClientSecret: "connector_credential",
      expiredClientSecret: "connector_credential",
      invalidClientAssertionSignature: "connector_credential",
      applicationNotFound: "consent_missing",
      missingServicePrincipal: "consent_missing",
      consentRequired: "consent_missing",
      consentDeclined: null,
      consentActionFailed: null,
      tenantNotFound: null,
      adminConsentRequired: null,
      adminConsentRequestAccess: null,
    } satisfies Record<
      keyof typeof AADSTS,
      ReturnType<typeof classifyMsAuthError>
    >;

    for (const key of Object.keys(AADSTS) as (keyof typeof AADSTS)[]) {
      const code = AADSTS[key];
      expect(classifyMsAuthError(`${code}: x`), code).toBe(expected[key]);
    }
  });

  it.each([
    "invalid_client: Error(s): 7000229 - Description: AADSTS7000229: The client application is missing service principal in the tenant.",
    "AADSTS65001: The user or administrator has not consented to use the application.",
    "AADSTS700016",
    "The application is MISSING SERVICE PRINCIPAL in the tenant.",
    "Application WAS NOT FOUND IN THE DIRECTORY.",
  ])("recognizes missing consent in %s", (message) => {
    expect(classifyMsAuthError(message)).toBe("consent_missing");
    expect(isAppAuthError(message)).toBe(true);
  });

  it.each([
    "AADSTS7000215",
    "AADSTS7000222",
    "AADSTS700027",
    "Client assertion rejected",
  ])("recognizes a connector credential failure in %s", (message) =>
    expect(classifyMsAuthError(message)).toBe("connector_credential"),
  );

  it("distinguishes generic authentication failures from network failures", () => {
    expect(classifyMsAuthError("invalid_client")).toBe("other_auth");
    expect(
      classifyMsAuthError("fetch failed: getaddrinfo ENOTFOUND"),
    ).toBeNull();
  });
});
