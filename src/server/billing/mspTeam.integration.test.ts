import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { drizzle } from "drizzle-orm/pglite";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as schema from "~/server/db/schema";
import type { PaidPlan } from "~/server/types";

/** The shared team against a real Postgres (PGlite), one fresh database per test. */

let currentDb: ReturnType<typeof makeDb>;

vi.mock("~/env", () => ({
  env: { NODE_ENV: "test" },
  billingEnabled: () => true,
}));
vi.mock("~/server/db", () => ({
  db: new Proxy(
    {},
    {
      get: (_t, prop) =>
        (currentDb as unknown as Record<string | symbol, unknown>)[prop],
    },
  ),
}));

const team = await import("./mspTeam");

let cachedDdl: string[] | null = null;
const schemaDdl = async () =>
  (cachedDdl ??= await generateMigration(
    generateDrizzleJson({}),
    generateDrizzleJson(schema),
  ));
function makeDb(client: PGlite) {
  return drizzle(client, { schema });
}

const HOME_TID = "aaaaaaaa-0000-4000-8000-000000000001";
const OTHER_TID = "bbbbbbbb-0000-4000-8000-000000000002";
const CONSUMER_TID = "9188040d-6c67-4c5b-b112-36a304b66dad";
const CARA_OID = "00000000-0000-4000-8000-00000000000c";
const LONG_AGO = new Date(Date.now() - 14 * 86_400_000);
const T = (n: number) =>
  `11111111-1111-1111-1111-${String(n).padStart(12, "0")}`;

let accountId: string;

const addTenant = (n: number, attached = true) =>
  currentDb.insert(schema.tenants).values({
    id: T(n),
    name: `Workspace ${n}`,
    mspAccountId: attached ? accountId : null,
    createdAt: new Date(Date.UTC(2026, 0, n)),
  });

const setPlan = async (
  quantity: number,
  opts: { plan?: PaidPlan; status?: "active" | "suspended" } = {},
) => {
  await currentDb
    .delete(schema.entitlements)
    .where(eq(schema.entitlements.mspAccountId, accountId));
  await currentDb.insert(schema.entitlements).values({
    mspAccountId: accountId,
    plan: opts.plan ?? "msp",
    source: "polar",
    status: opts.status ?? "active",
    quantity,
  });
};

const invite = (
  email = "cara@msp.example",
  role: "viewer" | "admin" = "admin",
) => team.addTeamMember(accountId, { email, role, inviterTid: HOME_TID });

const claim = (who: Partial<Parameters<typeof team.claimTeamInvites>[0]>) =>
  team.claimTeamInvites(
    {
      oid: CARA_OID,
      tid: HOME_TID,
      name: "Cara",
      provenEmail: "",
      identifiers: [],
      ...who,
    },
    LONG_AGO,
  );

/** "1:admin:claimed" per membership, ordered by workspace. */
const access = async (email = "cara@msp.example") =>
  (
    await currentDb
      .select()
      .from(schema.memberships)
      .where(eq(schema.memberships.email, email))
  )
    .map(
      (m) =>
        `${Number(m.tenantId.slice(-3))}:${m.role}:${m.oid ? "claimed" : "open"}`,
    )
    .sort();

const memberId = async () => (await team.listTeam(accountId))[0]!.id;

beforeEach(async () => {
  const client = new PGlite();
  await client.exec((await schemaDdl()).join("\n"));
  currentDb = makeDb(client);
  const [account] = await currentDb
    .insert(schema.mspAccounts)
    .values({ ownerOid: "owner" })
    .returning();
  accountId = account!.id;
});

describe("shared team", () => {
  it.each(["msp", "enterprise"] as const)(
    "opens every covered workspace with one invitation on %s",
    async (plan) => {
      for (const n of [1, 2, 3]) await addTenant(n);
      await addTenant(9, false);
      await setPlan(2, { plan });
      expect(await invite()).toEqual({ ok: true });
      expect(await access()).toEqual(["1:admin:open", "2:admin:open"]);
      await claim({ provenEmail: "cara@msp.example" });
      expect(await access()).toEqual(["1:admin:claimed", "2:admin:claimed"]);
      // More tenants on the plan: the next one opens, already claimed.
      await setPlan(3, { plan });
      await team.syncTeam(accountId);
      expect(await access()).toHaveLength(3);
      expect((await access())[2]).toBe("3:admin:claimed");
    },
  );

  it("needs a running plan to invite, but not to remove", async () => {
    await addTenant(1);
    expect(await invite()).toEqual({ ok: false, reason: "planRequired" });
    await setPlan(10);
    await invite();
    expect(await invite("CARA@msp.example")).toEqual({
      ok: false,
      reason: "exists",
    });
    await setPlan(10, { status: "suspended" });
    await team.syncTeam(accountId);
    // A lapsed plan never locks anyone out.
    expect(await access()).toHaveLength(1);
    expect(await team.removeTeamMember(accountId, await memberId())).toEqual({
      email: "cara@msp.example",
    });
    expect(await access()).toEqual([]);
  });

  it("removes access with the workspace, the switch and the person", async () => {
    for (const n of [1, 2, 3]) await addTenant(n);
    await setPlan(10);
    await invite();
    await claim({ provenEmail: "cara@msp.example" });
    await currentDb.insert(schema.apiTokens).values({
      tenantId: T(1),
      name: "Desk",
      tokenHash: "hash",
      tokenPrefix: "lm_",
      createdByKey: CARA_OID,
      expiresAt: new Date(Date.now() + 86_400_000),
    } as typeof schema.apiTokens.$inferInsert);

    await team.setTeamAccess(T(2), false);
    expect(await access()).toEqual(["1:admin:claimed", "3:admin:claimed"]);
    await team.setTeamAccess(T(2), true);
    expect(await access()).toHaveLength(3);

    await currentDb
      .update(schema.tenants)
      .set({ mspAccountId: null })
      .where(eq(schema.tenants.id, T(3)));
    await team.syncTeam(accountId);
    expect(await access()).toEqual(["1:admin:claimed", "2:admin:claimed"]);

    await team.removeTeamMember(accountId, await memberId());
    expect(await access()).toEqual([]);
    const [token] = await currentDb.select().from(schema.apiTokens);
    expect(token!.revokedAt).not.toBeNull();
  });

  it("removes the last workspace's access too", async () => {
    await addTenant(1);
    await setPlan(10);
    await invite();
    await team.setTeamAccess(T(1), false);
    expect(await access()).toEqual([]);
  });

  it("leaves a membership the workspace granted itself alone", async () => {
    await addTenant(1);
    await addTenant(2);
    await setPlan(10);
    await currentDb.insert(schema.memberships).values([
      // Same address in other case, and the same person under another address.
      { tenantId: T(1), email: "Cara@MSP.example", role: "viewer" },
      {
        tenantId: T(2),
        email: "cara@old.example",
        role: "owner",
        oid: CARA_OID,
      },
    ]);
    await invite();
    await claim({ provenEmail: "cara@msp.example" });
    await team.changeTeamRole(accountId, await memberId(), "viewer");
    await team.removeTeamMember(accountId, await memberId());
    const rows = await currentDb.select().from(schema.memberships);
    expect(rows.map((r) => `${r.email}:${r.role}`).sort()).toEqual([
      "Cara@MSP.example:viewer",
      "cara@old.example:owner",
    ]);
  });

  it("changes a role everywhere and only inside the own account", async () => {
    await addTenant(1);
    await addTenant(2);
    await setPlan(10);
    await invite();
    const id = await memberId();
    const foreign = T(99);
    expect(await team.changeTeamRole(foreign, id, "viewer")).toBeNull();
    expect(await team.removeTeamMember(foreign, id)).toBeNull();
    expect(await team.renewTeamInvite(foreign, id)).toBeNull();
    expect(await access()).toEqual(["1:admin:open", "2:admin:open"]);
    await team.changeTeamRole(accountId, id, "viewer");
    expect(await access()).toEqual(["1:viewer:open", "2:viewer:open"]);
  });
});

describe("claiming a team invitation", () => {
  beforeEach(async () => {
    await addTenant(1);
    await addTenant(2);
    await setPlan(10);
    await invite();
  });
  const open = ["1:admin:open", "2:admin:open"];

  it("accepts a colleague from the inviter's tenant by UPN", async () => {
    await claim({ identifiers: ["cara@msp.example"] });
    expect(await access()).toEqual(["1:admin:claimed", "2:admin:claimed"]);
  });

  it("refuses an unproven address from any other tenant", async () => {
    await claim({ tid: OTHER_TID, identifiers: ["cara@msp.example"] });
    expect(await access()).toEqual(open);
  });

  it("refuses a client tenant whose admin copies the invited address", async () => {
    await currentDb
      .update(schema.tenants)
      .set({ tid: OTHER_TID })
      .where(eq(schema.tenants.id, T(1)));
    await claim({ tid: OTHER_TID, identifiers: ["cara@msp.example"] });
    expect(await access()).toEqual(open);
  });

  it("never treats the shared consumer tenant as a home tenant", async () => {
    await team.addTeamMember(accountId, {
      email: "dan@mail.example",
      role: "viewer",
      inviterTid: CONSUMER_TID,
    });
    await claim({ tid: CONSUMER_TID, identifiers: ["dan@mail.example"] });
    expect(await access("dan@mail.example")).toEqual([
      "1:viewer:open",
      "2:viewer:open",
    ]);
  });

  it("cannot be taken over once claimed, or after it expired", async () => {
    await currentDb
      .update(schema.mspTeamMembers)
      .set({ invitedAt: new Date(Date.now() - 15 * 86_400_000) });
    await claim({ provenEmail: "cara@msp.example" });
    expect(await access()).toEqual(open);
    await team.renewTeamInvite(accountId, await memberId());
    await claim({ provenEmail: "cara@msp.example" });
    await claim({ oid: "someone-else", provenEmail: "cara@msp.example" });
    const rows = await currentDb.select().from(schema.memberships);
    expect(new Set(rows.map((r) => r.oid))).toEqual(new Set([CARA_OID]));
  });
});
