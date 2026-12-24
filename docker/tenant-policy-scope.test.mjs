import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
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

async function tenantPolicies(client) {
  const { rows: policies } = await client.query(
    `SELECT p.tablename, p.policyname,
       ((p.cmd <> 'INSERT' AND coalesce(strpos(p.qual, 'app.tenant_id'), 0) = 0)
         OR (p.with_check IS NOT NULL AND strpos(p.with_check, 'app.tenant_id') = 0)
         OR ((p.cmd = 'INSERT' OR p.policyname = 'app_all') AND coalesce(strpos(p.with_check, 'app.tenant_id'), 0) = 0)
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
  return policies;
}

async function assertTenantPoliciesScoped(client) {
  const policies = await tenantPolicies(client);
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

test("manual SQL scripts scope app_all on tenant tables", async (t) => {
  const client = await migrateDatabase(t);
  const { rows } = await client.query(
    `SELECT format('DROP POLICY app_all ON public.%I', tablename) AS ddl
     FROM pg_policies WHERE schemaname = 'public' AND policyname = 'app_all'`,
  );
  const dropPolicies = rows.map(({ ddl }) => ddl).join(";");

  for (const script of (await readdir("scripts")).sort()) {
    if (!script.endsWith(".sql")) continue;
    const sql = await readFile(`scripts/${script}`, "utf8");
    if (!/\bcreate\s+policy\s+"?app_all\b/i.test(sql)) continue;

    await t.test(script, async () => {
      await client.exec("BEGIN");
      try {
        // Exercise guarded CREATEs and isolate each upgrade from the next.
        await client.exec(dropPolicies);
        if (script === "db-create-metering.sql") {
          await client.exec(
            "DROP TABLE metering_consent_states, metering_connections",
          );
        }
        // Keep the entire script rollbackable, including concurrent indexes.
        await client.exec(
          sql
            .replace(/^(BEGIN|COMMIT);[ \t]*$/gim, "")
            .replace(/INDEX CONCURRENTLY/gi, "INDEX"),
        );
        const { rows: appPolicies } = await client.query(
          "SELECT tablename FROM pg_policies WHERE schemaname = 'public' AND policyname = 'app_all'",
        );
        assert.ok(appPolicies.length, `${script}: expected an app_all policy`);
        const created = (await tenantPolicies(client)).filter(
          ({ policyname }) => policyname === "app_all",
        );
        const unscoped = created.filter(({ unscoped }) => unscoped);
        assert.equal(
          unscoped.length,
          0,
          `${script}: scope app_all USING and WITH CHECK by app.tenant_id as in migration 0040 on ${unscoped.map(({ tablename }) => tablename).join(", ")}`,
        );
      } finally {
        await client.exec("ROLLBACK");
      }
    });
  }
});
