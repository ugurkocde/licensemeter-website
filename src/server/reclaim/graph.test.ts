import { describe, expect, it, vi } from "vitest";

import { reclaimRoles, RECLAIM_ROLE } from "~/lib/reclaim";

const env = vi.hoisted(() => ({
  CONNECTOR_CLIENT_ID: "99999999-8888-7777-6666-555555555555",
  AUTH_MICROSOFT_ENTRA_ID_ID: "77777777-8888-7777-6666-555555555555",
  METERING_CLIENT_ID: undefined as string | undefined,
  RECLAIM_CLIENT_ID: undefined as string | undefined,
  RECLAIM_CLIENT_SECRET: undefined as string | undefined,
}));
vi.mock("~/env", () => ({ env }));

const { checkReclaimToken, reclaimConfigured, ReclaimError, tokenErrorCode } =
  await import("./graph");

const TID = "11111111-2222-3333-4444-555555555555";
const jwt = (claims: Record<string, unknown>) =>
  `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.y`;
const codeOf = (fn: () => void) => {
  try {
    fn();
    return "ok";
  } catch (err) {
    return err instanceof ReclaimError ? err.code : "other";
  }
};

describe("reclaimRoles", () => {
  it("refuses a group membership write permission", () => {
    expect(
      reclaimRoles([RECLAIM_ROLE, "GroupMember.ReadWrite.All"]),
    ).toMatchObject({ ok: false });
  });
  it("accepts exactly the license write permission", () => {
    expect(reclaimRoles([RECLAIM_ROLE])).toEqual({ ok: true });
  });
  it("refuses a token without it", () => {
    expect(reclaimRoles([])).toEqual({ ok: false, code: "missing" });
    expect(reclaimRoles(undefined)).toEqual({ ok: false, code: "missing" });
    // The broader permissions are not accepted as a substitute.
    expect(reclaimRoles(["User.ReadWrite.All"])).toEqual({
      ok: false,
      code: "missing",
    });
  });
  it("names every extra permission", () => {
    expect(
      reclaimRoles([RECLAIM_ROLE, "User.ReadWrite.All", "User.ReadWrite.All"]),
    ).toEqual({ ok: false, code: "extra", extra: ["User.ReadWrite.All"] });
  });
});

describe("checkReclaimToken", () => {
  const good = { tid: TID, oid: "sp", roles: [RECLAIM_ROLE] };
  it("passes a token for this tenant with only the permission", () => {
    expect(codeOf(() => checkReclaimToken(jwt(good), TID.toUpperCase()))).toBe(
      "ok",
    );
  });
  it("refuses another tenant's token", () => {
    expect(
      codeOf(() =>
        checkReclaimToken(
          jwt({ ...good, tid: "00000000-0000-0000-0000-000000000000" }),
          TID,
        ),
      ),
    ).toBe("wrong_tenant");
  });
  it("treats a token without the service principal as pending consent", () => {
    expect(codeOf(() => checkReclaimToken(jwt({ ...good, oid: 1 }), TID))).toBe(
      "consent",
    );
    expect(
      codeOf(() => checkReclaimToken(jwt({ ...good, roles: [] }), TID)),
    ).toBe("consent");
  });
  it("refuses an app with more power than it needs", () => {
    expect(
      codeOf(() =>
        checkReclaimToken(
          jwt({ ...good, roles: [RECLAIM_ROLE, "Directory.ReadWrite.All"] }),
          TID,
        ),
      ),
    ).toBe("extra");
  });
  it("refuses an app assigned an Entra administrator role", () => {
    const userAdmin = "fe930be7-5e62-47db-91af-98c3a49a38b1";
    expect(
      codeOf(() => checkReclaimToken(jwt({ ...good, wids: [userAdmin] }), TID)),
    ).toBe("directory_role");
    // The default member role grants no admin rights.
    expect(
      codeOf(() =>
        checkReclaimToken(
          jwt({ ...good, wids: ["B79FBF4D-3EF9-4689-8143-76B194E85509"] }),
          TID,
        ),
      ),
    ).toBe("ok");
  });
  it("accepts the default role every new service principal carries", () => {
    // Seen on the first app-only token right after admin consent, with no
    // role assigned to the app: it must not read as an administrator role.
    const spDefault = "0997a1d0-0d1d-4acb-b408-d5ca73121e90";
    expect(
      codeOf(() => checkReclaimToken(jwt({ ...good, wids: [spDefault] }), TID)),
    ).toBe("ok");
    expect(
      codeOf(() =>
        checkReclaimToken(
          jwt({ ...good, wids: [spDefault.toUpperCase()] }),
          TID,
        ),
      ),
    ).toBe("ok");
  });
  it.each([
    ["Global Administrator", "62e90394-69f5-4237-9190-012177145e10"],
    ["Privileged Role Administrator", "e8611ab8-c189-46e8-94e1-60213ab1f814"],
    ["License Administrator", "4d6ac14f-3453-41d0-bef9-a3e0c569773a"],
    ["Directory Writers", "9360feb5-f418-4baa-8175-e2a00bac4301"],
  ])("still refuses %s next to the default role", (_name, role) => {
    const err = (() => {
      try {
        checkReclaimToken(
          jwt({
            ...good,
            wids: ["0997a1d0-0d1d-4acb-b408-d5ca73121e90", role],
          }),
          TID,
        );
      } catch (e) {
        return e;
      }
    })();
    expect(err).toBeInstanceOf(ReclaimError);
    expect((err as InstanceType<typeof ReclaimError>).code).toBe(
      "directory_role",
    );
    // Only the real role is named, not the default one.
    expect((err as Error).message).toContain(`directory role ${role}.`);
    expect((err as Error).message).not.toContain("0997a1d0");
  });
  it("refuses a role id it does not recognise", () => {
    expect(
      codeOf(() =>
        checkReclaimToken(
          jwt({ ...good, wids: ["12345678-1234-1234-1234-123456789abc"] }),
          TID,
        ),
      ),
    ).toBe("directory_role");
  });
  it("refuses a malformed token", () => {
    expect(codeOf(() => checkReclaimToken("garbage", TID))).toBe(
      "wrong_tenant",
    );
  });
});

describe("reclaimConfigured", () => {
  it("needs its own id and secret", () => {
    env.RECLAIM_CLIENT_ID = undefined;
    env.RECLAIM_CLIENT_SECRET = undefined;
    expect(reclaimConfigured()).toBe(false);
    env.RECLAIM_CLIENT_ID = "12121212-3434-5656-7878-909090909090";
    expect(reclaimConfigured()).toBe(false);
    env.RECLAIM_CLIENT_SECRET = "secret";
    expect(reclaimConfigured()).toBe(true);
  });
  it("is off when it reuses the connector, sign-in or metering app", () => {
    env.RECLAIM_CLIENT_SECRET = "secret";
    for (const reused of [
      env.CONNECTOR_CLIENT_ID,
      env.AUTH_MICROSOFT_ENTRA_ID_ID.toUpperCase(),
    ]) {
      env.RECLAIM_CLIENT_ID = reused;
      expect(reclaimConfigured()).toBe(false);
    }
    env.METERING_CLIENT_ID = "12121212-3434-5656-7878-909090909090";
    env.RECLAIM_CLIENT_ID = env.METERING_CLIENT_ID;
    expect(reclaimConfigured()).toBe(false);
  });
});

describe("tokenErrorCode", () => {
  const unknownApp =
    "AADSTS700016: Application with identifier 'x' was not found in the directory 'y'. This can happen if the application has not been installed by the administrator of the tenant or consented to by any user in the tenant.";
  it("reads an unknown app as a wrong id for your own app", () => {
    expect(tokenErrorCode(unknownApp, "byo")).toBe("credential");
    expect(tokenErrorCode(unknownApp, "managed")).toBe("consent");
  });
  it("tells a bad secret from missing consent", () => {
    expect(tokenErrorCode("AADSTS7000215: Invalid client secret", "byo")).toBe(
      "credential",
    );
    expect(
      tokenErrorCode(
        "AADSTS65001: The user or administrator has not consented",
        "byo",
      ),
    ).toBe("consent");
    expect(tokenErrorCode("ETIMEDOUT", "managed")).toBe("unavailable");
  });
});
