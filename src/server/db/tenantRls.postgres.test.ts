import { readFile } from "node:fs/promises";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { expect, test, vi } from "vitest";

import * as schema from "./schema";
import {
  createTenantDb,
  tenantSession,
  withSystemScope,
  withTenant,
} from "./tenant";

const role = vi.hoisted(() => ({ TENANT_DB_ROLE: "licensemeter_tenant" }));
vi.mock("~/env", () => ({ env: role }));

const ownerUrl = process.env.RLS_TEST_DATABASE_URL;
const tenantA = "00000000-0000-4000-8000-000000000001";
const tenantB = "00000000-0000-4000-8000-000000000002";
const linked = "00000000-0000-4000-8000-000000000003";
const unlinked = "00000000-0000-4000-8000-000000000004";

test.skipIf(!ownerUrl)(
  "enforces tenant policies as the application login",
  async () => {
    const owner = postgres(ownerUrl!, { onnotice: () => undefined });
    const appUrl = new URL(ownerUrl!);
    appUrl.username = "licensemeter_app";
    appUrl.password = "ci-rls-app";
    // A single pooled connection also detects regressions that nest transactions
    // on the base connection or leak connection-local state after commit.
    const app = postgres(appUrl.toString(), { max: 1, prepare: false });
    const db = createTenantDb(drizzle(app, { schema }));
    const prices = () => db.select().from(schema.priceBook);
    const chatTenantIds = async () =>
      (
        await db
          .select({ tenantId: schema.chatIntegrations.tenantId })
          .from(schema.chatIntegrations)
      ).map((row) => row.tenantId);
    const workspaceIds = async () =>
      (await db.select({ id: schema.tenants.id }).from(schema.tenants)).map(
        (row) => row.id,
      );
    const accountIds = async () =>
      (
        await db.select({ id: schema.mspAccounts.id }).from(schema.mspAccounts)
      ).map((row) => row.id);
    const policyError = { cause: { code: "42501" } };

    try {
      await migrate(drizzle(owner), { migrationsFolder: "docker/migrations" });
      await owner.unsafe(`
      CREATE ROLE licensemeter_app LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD 'ci-rls-app';
      CREATE ROLE licensemeter_tenant NOLOGIN;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO licensemeter_tenant;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO licensemeter_tenant;
      CREATE POLICY tenant_app_all ON public.price_book FOR ALL TO licensemeter_tenant USING (true);
      CREATE POLICY tenant_app_all ON public.tenants FOR ALL TO licensemeter_tenant USING (true);
      CREATE POLICY tenant_app_all ON public.email_signups FOR ALL TO licensemeter_tenant USING (true);
    `);
      for (let pass = 0; pass < 2; pass++) {
        for (const script of [
          "db-enable-rls-deny-all.sql",
          "db-app-role-grants-and-policies.sql",
          "db-tenant-rls.sql",
        ]) {
          await owner.unsafe(await readFile(`scripts/${script}`, "utf8"));
        }
      }

      const seed = drizzle(owner, { schema });
      await seed
        .insert(schema.mspAccounts)
        .values([{ id: linked }, { id: unlinked }]);
      await seed
        .insert(schema.tenants)
        .values([{ id: tenantA, mspAccountId: linked }, { id: tenantB }]);
      await seed.insert(schema.priceBook).values([
        { tenantId: tenantA, skuId: "a" },
        { tenantId: tenantB, skuId: "b" },
      ]);
      await seed.insert(schema.chatIntegrations).values(
        [tenantA, tenantB].map((tenantId) => ({
          tenantId,
          provider: "teams" as const,
          webhookUrlEnc: "example",
          urlHint: "example",
        })),
      );
      await seed.insert(schema.memberships).values([
        { tenantId: tenantA, email: "alpha@example.com" },
        { tenantId: tenantB, email: "beta@example.com" },
      ]);
      await seed
        .insert(schema.emailSignups)
        .values({ email: "rls@example.com" });
      await owner.unsafe(
        "CREATE TABLE public.future_system_table (value integer)",
      );

      expect(await withSystemScope(workspaceIds)).toEqual(
        expect.arrayContaining([tenantA, tenantB]),
      );
      expect(await prices()).toHaveLength(2);
      expect(await chatTenantIds()).toEqual(
        expect.arrayContaining([tenantA, tenantB]),
      );
      expect(await db.select().from(schema.emailSignups)).toHaveLength(1);
      // Check an unset setting before the first scoped transaction and an empty
      // setting after it, including on the same connection the pool reuses.
      await app.begin(async (tx) => {
        await tx`set local role licensemeter_tenant`;
        expect(await tx`select * from price_book`).toEqual([]);
        expect(await tx`select * from chat_integrations`).toEqual([]);
        expect(await tx`select * from tenants`).toEqual([]);
      });

      await withTenant(db, tenantA, async () => {
        expect((await prices()).map((row) => row.skuId)).toEqual(["a"]);
        expect(await chatTenantIds()).toEqual([tenantA]);
        expect(await workspaceIds()).toEqual([tenantA]);
        expect(
          (await db.select().from(schema.memberships)).map((row) => row.email),
        ).toEqual(["alpha@example.com"]);
        expect(await accountIds()).toEqual([linked]);
        const session = tenantSession();
        expect(session).toBeDefined();
        await withTenant(db, null, async () => {
          expect(tenantSession()).toBe(session);
        });
        await withTenant(db, tenantA, async () => {
          expect(tenantSession()).toBe(session);
          await db
            .insert(schema.priceBook)
            .values({ tenantId: tenantA, skuId: "new" });
        });
        await expect(
          db.transaction((tx) =>
            tx
              .insert(schema.priceBook)
              .values({ tenantId: tenantA, skuId: "new" }),
          ),
        ).rejects.toMatchObject({ cause: { code: "23505" } });
        const updated = await db
          .update(schema.priceBook)
          .set({ monthlyPriceCents: 500 })
          .returning();
        expect(updated).toHaveLength(2);
        expect(
          updated.every(
            (row) => row.tenantId === tenantA && row.monthlyPriceCents === 500,
          ),
        ).toBe(true);
        expect(
          await db
            .update(schema.mspAccounts)
            .set({ name: "Example MSP" })
            .returning({ id: schema.mspAccounts.id }),
        ).toEqual([{ id: linked }]);
        await expect(withTenant(db, tenantB, prices)).rejects.toThrow(
          "Cannot switch tenants",
        );
        await expect(withSystemScope(prices)).rejects.toThrow(
          "System work cannot run",
        );
      });

      await expect(
        withTenant(db, tenantA, () =>
          db
            .insert(schema.priceBook)
            .values({ tenantId: tenantB, skuId: "cross" }),
        ),
      ).rejects.toMatchObject(policyError);
      await expect(
        withTenant(db, tenantA, () =>
          db.update(schema.priceBook).set({ tenantId: tenantB }),
        ),
      ).rejects.toMatchObject(policyError);
      await expect(
        withTenant(db, tenantA, () =>
          db.insert(schema.mspAccounts).values({ name: "Denied" }),
        ),
      ).rejects.toMatchObject(policyError);
      await expect(
        withTenant(db, tenantA, () => db.delete(schema.mspAccounts)),
      ).rejects.toMatchObject(policyError);
      await expect(
        withTenant(db, tenantA, () => db.select().from(schema.emailSignups)),
      ).rejects.toMatchObject(policyError);
      await expect(
        withTenant(db, tenantA, () =>
          db.execute(sql`select * from future_system_table`),
        ),
      ).rejects.toMatchObject(policyError);

      await app.begin(async (tx) => {
        await tx`set local role licensemeter_tenant`;
        await tx`select set_config('app.tenant_id', '', true)`;
        expect(await tx`select * from price_book`).toEqual([]);
        expect(await tx`select * from tenants`).toEqual([]);
        expect(await tx`select * from msp_accounts`).toEqual([]);
      });

      role.TENANT_DB_ROLE = "";
      expect(await withTenant(db, tenantB, workspaceIds)).toEqual([tenantB]);
      expect(await withTenant(db, tenantB, chatTenantIds)).toEqual([tenantB]);
      expect(
        (await withTenant(db, tenantB, prices)).map((row) => row.skuId),
      ).toEqual(["b"]);
      await expect(
        withTenant(db, tenantB, () =>
          db
            .insert(schema.priceBook)
            .values({ tenantId: tenantA, skuId: "cross" }),
        ),
      ).rejects.toMatchObject(policyError);
      expect(await withSystemScope(workspaceIds)).toHaveLength(2);
      expect(await prices()).toHaveLength(3);
    } finally {
      role.TENANT_DB_ROLE = "licensemeter_tenant";
      await Promise.all([app.end({ timeout: 1 }), owner.end({ timeout: 1 })]);
    }
  },
  30_000,
);
