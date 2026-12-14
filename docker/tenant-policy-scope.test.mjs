import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

async function migrateDatabase(t) {
  const client = new PGlite();
  t.after(() => client.close());
  await client.exec(
    "CREATE ROLE licensemeter_app; CREATE ROLE licensemeter_tenant; CREATE ROLE anon; CREATE ROLE authenticated",
  );
  await migrate(drizzle(client), { migrationsFolder: "docker/migrations" });
  return client;
}

async function assertTenantPoliciesScoped(client) {
  const { rows: policies } = await client.query(
    `SELECT p.tablename, p.policyname,
       ((p.cmd <> 'INSERT' AND coalesce(strpos(p.qual, 'app.tenant_id'), 0) = 0)
         OR (p.with_check IS NOT NULL AND strpos(p.with_check, 'app.tenant_id') = 0)
         OR (p.cmd = 'INSERT' AND coalesce(strpos(p.with_check, 'app.tenant_id'), 0) = 0)
       ) AS unscoped
     FROM pg_policies p
     WHERE p.schemaname = 'public'
       AND (p.tablename = 'tenants' OR EXISTS (
         SELECT 1 FROM information_schema.columns c
         WHERE c.table_schema = p.schemaname
           AND c.table_name = p.tablename
           AND c.column_name = 'tenant_id'
       ))
     ORDER BY p.tablename, p.policyname`,
  );
  const unscoped = policies
    .filter((policy) => policy.unscoped)
    .map(({ tablename, policyname }) => ({ tablename, policyname }));
  assert.deepEqual(unscoped, []);
  assert.ok(policies.length > 0, "Expected scoped tenant policies");

  const expectedAppAllTables = [
    "chat_deliveries",
    "chat_integrations",
    "license_assigning_groups",
    "reclaim_policies",
    "reclaim_policy_runs",
  ];
  const appAllTables = policies
    .filter(
      ({ tablename, policyname }) =>
        policyname === "app_all" && expectedAppAllTables.includes(tablename),
    )
    .map(({ tablename }) => tablename)
    .sort();
  assert.deepEqual(appAllTables, expectedAppAllTables);
}

test("self-host migrations scope all tenant policies", async (t) => {
  await assertTenantPoliciesScoped(await migrateDatabase(t));
});

test("hosted RLS scripts scope all tenant policies", async (t) => {
  const client = await migrateDatabase(t);
  for (const script of [
    "db-enable-rls-deny-all.sql",
    "db-app-role-grants-and-policies.sql",
    "db-tenant-rls.sql",
  ]) {
    await client.exec(await readFile(`scripts/${script}`, "utf8"));
  }
  await assertTenantPoliciesScoped(client);
});
