import { PGlite } from "@electric-sql/pglite";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as schema from "~/server/db/schema";
import { DEMO_EMAIL, DEMO_OID, DEMO_TID } from "~/server/demo/constants";
import { WorkspaceUpdateInProgressError } from "~/server/sync/lockTenant";

/**
 * The demo principal must never create or claim a workspace other than the
 * fixed demo workspace. Before the fix, the action's only demo refusal was
 * `existing.isDemo`, which is unreachable because `existing` is selected with
 * isNull(tenants.consentedAt) while the demo tenant is seeded with consentedAt
 * set; the create branch then provisioned a second, non-demo workspace under
 * the shared DEMO_OID. This suite drives the real action against PGlite.
 */

let currentDb: ReturnType<typeof makeDb>;

vi.mock("~/server/db", () => {
  const proxy = new Proxy(
    {},
    {
      get: (_t, prop) =>
        (currentDb as unknown as Record<string | symbol, unknown>)[prop],
    },
  );
  return { db: proxy, schema };
});

const requireSession = vi.fn();
const runAnalysis = vi.fn<() => Promise<void>>();
const setCookie = vi.fn();

vi.mock("~/server/access", () => ({
  requireSession,
  WORKSPACE_COOKIE: "lm_ws",
  workspaceCookieOptions: () => ({}),
}));
vi.mock("~/server/rateLimit", () => ({
  rateLimitDurable: () => Promise.resolve(true),
  clientIp: () => "unknown",
}));
vi.mock("~/server/sync/runSync", () => ({
  runAnalysis,
}));
vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve({ get: () => undefined, set: setCookie }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));

const { submitCsvImport } = await import("./actions");

let cachedDdl: string[] | null = null;
async function schemaDdl(): Promise<string[]> {
  cachedDdl ??= await generateMigration(
    generateDrizzleJson({}),
    generateDrizzleJson(schema),
  );
  return cachedDdl;
}

function makeDb(client: PGlite) {
  return drizzle(client, { schema });
}

beforeEach(async ({ onTestFinished }) => {
  const client = new PGlite();
  onTestFinished(() => client.close());
  requireSession.mockReset();
  runAnalysis.mockReset();
  setCookie.mockClear();
  for (const stmt of await schemaDdl()) await client.exec(stmt);
  currentDb = makeDb(client);
});

const DIRECTORY_CSV =
  "User Principal Name,Display Name,Licenses\n" +
  "alice@acme.example,Alice Example,ENTERPRISEPACK\n";

const importForm = (workspaceId = "new") => {
  const formData = new FormData();
  formData.set(
    "directory",
    new File([DIRECTORY_CSV], "users.csv", { type: "text/csv" }),
  );
  formData.set("orgName", "Acme Imported");
  formData.set("workspaceId", workspaceId);
  return formData;
};

describe("submitCsvImport", () => {
  it("keeps the previous snapshot when a later user batch fails", async () => {
    requireSession.mockResolvedValue({
      user: {
        oid: "00000000-0000-4000-8000-000000000001",
        tid: "00000000-0000-4000-8000-000000000002",
        upn: "admin@example.test",
      },
    });
    await expect(submitCsvImport(importForm())).rejects.toThrow(
      "redirect:/app",
    );
    const snapshot = async () => ({
      users: await currentDb.select().from(schema.tenantUsers),
      skus: await currentDb.select().from(schema.tenantSkus),
      prices: await currentDb.select().from(schema.priceBook),
      tenants: await currentDb.select().from(schema.tenants),
    });
    const before = await snapshot();
    await currentDb.execute(sql`
      alter table tenant_users add constraint simulate_write_failure
      check (upn <> 'user250@example.test')
    `);
    const form = importForm(before.tenants[0]!.id);
    const csv = [
      "User Principal Name,Licenses",
      ...Array.from(
        { length: 251 },
        (_, i) => `user${i}@example.test,New Plan`,
      ),
    ].join("\n");
    form.set("directory", new File([csv], "replacement.csv"));
    form.set("orgName", "Changed");
    await expect(submitCsvImport(form)).rejects.toThrow(
      /insert into "tenant_users"/,
    );
    expect(await snapshot()).toEqual(before);
    expect(runAnalysis).toHaveBeenCalledTimes(1);
  });

  it("replaces only the named workspace, preserving other inventories and marking unmatched usage", async () => {
    const oid = crypto.randomUUID();
    requireSession.mockResolvedValue({
      user: { oid, tid: crypto.randomUUID(), upn: "admin@example.test" },
    });
    const [older, newer] = await currentDb
      .insert(schema.tenants)
      .values([
        { name: "Older", createdAt: new Date("2020-01-01") },
        { name: "Newer" },
      ])
      .returning();
    await currentDb.insert(schema.memberships).values(
      [older!, newer!].map((t) => ({
        tenantId: t.id,
        role: "owner" as const,
        email: "admin@example.test",
        oid,
      })),
    );
    const form = importForm(newer!.id);
    form.set(
      "directory",
      new File(
        [DIRECTORY_CSV + "bob@acme.example,Bob,ENTERPRISEPACK\n"],
        "users.csv",
      ),
    );
    form.set(
      "usage",
      new File(
        ["User Principal Name,Last Activity Date\nalice@acme.example,\n"],
        "usage.csv",
      ),
    );
    await expect(submitCsvImport(form)).rejects.toThrow("redirect:/app");
    const users = await currentDb
      .select()
      .from(schema.tenantUsers)
      .orderBy(schema.tenantUsers.upn);
    expect(
      users.map((u) => [u.tenantId, u.workloadActivity?.csvUsageMissing]),
    ).toEqual([
      [newer!.id, undefined],
      [newer!.id, true],
    ]);
    expect(
      (
        await currentDb.query.tenants.findFirst({
          where: eq(schema.tenants.id, older!.id),
        })
      )?.name,
    ).toBe("Older");
    await currentDb
      .update(schema.tenants)
      .set({ consentedAt: new Date() })
      .where(eq(schema.tenants.id, newer!.id));
    expect((await submitCsvImport(form)).ok).toBe(false);
    expect(
      await currentDb
        .select()
        .from(schema.tenantUsers)
        .orderBy(schema.tenantUsers.upn),
    ).toEqual(users);
  });
  it("refuses header-only usage and missing destinations before writing", async () => {
    requireSession.mockResolvedValue({
      user: {
        oid: crypto.randomUUID(),
        tid: crypto.randomUUID(),
        upn: "admin@example.test",
      },
    });
    const form = importForm();
    form.set(
      "usage",
      new File(["User Principal Name,Last Activity Date\n"], "usage.csv"),
    );
    expect((await submitCsvImport(form)).error).toMatch(/contains no users/);
    form.delete("usage");
    form.delete("workspaceId");
    expect((await submitCsvImport(form)).ok).toBe(false);
    expect(await currentDb.select().from(schema.tenants)).toHaveLength(0);
  });

  it("refuses the demo principal without creating a shared workspace", async () => {
    requireSession.mockResolvedValue({ user: { oid: DEMO_OID, isDemo: true } });
    const [demoTenant] = await currentDb
      .insert(schema.tenants)
      .values({
        tid: DEMO_TID,
        name: "Meridian Industries GmbH (Demo)",
        isDemo: true,
        consentedAt: new Date(),
      })
      .returning();
    await currentDb.insert(schema.memberships).values({
      tenantId: demoTenant!.id,
      oid: DEMO_OID,
      email: DEMO_EMAIL,
      name: "Demo Admin",
      role: "owner",
    });

    const result = await submitCsvImport(importForm());
    expect(result.ok).toBe(false);

    const tenants = await currentDb.select().from(schema.tenants);
    expect(tenants).toHaveLength(1);
    expect(tenants[0]!.isDemo).toBe(true);

    const memberships = await currentDb
      .select()
      .from(schema.memberships)
      .where(eq(schema.memberships.oid, DEMO_OID));
    expect(memberships).toHaveLength(1);
    expect(memberships[0]!.tenantId).toBe(demoTenant!.id);
  });

  it.each([
    { busy: false, destination: "/app" },
    { busy: true, destination: "/app?csvAnalysis=pending" },
  ])(
    "saves the import and selects the workspace with busy=$busy",
    async ({ busy, destination }) => {
      requireSession.mockResolvedValue({
        user: {
          oid: "00000000-0000-4000-8000-000000000001",
          tid: "00000000-0000-4000-8000-000000000002",
          upn: "admin@example.test",
        },
      });
      if (busy)
        runAnalysis.mockRejectedValue(new WorkspaceUpdateInProgressError(null));
      else runAnalysis.mockResolvedValue(undefined);

      await expect(submitCsvImport(importForm())).rejects.toThrow(
        `redirect:${destination}`,
      );
      const [tenant] = await currentDb.select().from(schema.tenants);
      expect(tenant?.name).toBe("Acme Imported");
      expect(runAnalysis).toHaveBeenCalledWith(tenant?.id);
      expect(setCookie).toHaveBeenCalledWith("lm_ws", tenant?.id, {});
      expect(await currentDb.select().from(schema.tenantUsers)).toMatchObject([
        { tenantId: tenant?.id, upn: "alice@acme.example" },
      ]);
    },
  );
});
