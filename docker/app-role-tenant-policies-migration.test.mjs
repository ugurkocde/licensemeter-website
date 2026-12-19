import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

test("app role policies enforce tenant scope after migrations and manual scripts", async (t) => {
  const client = new PGlite();
  t.after(() => client.close());
  await client.exec(
    "CREATE ROLE licensemeter_app; CREATE ROLE licensemeter_tenant; CREATE ROLE anon; CREATE ROLE authenticated;",
  );
  await migrate(drizzle(client), { migrationsFolder: "docker/migrations" });

  const tables = [
    "reclaim_policies",
    "reclaim_policy_runs",
    "license_assigning_groups",
  ];
  const assertTenantPolicies = async () => {
    for (const table of tables) {
      const {
        rows: [policy],
      } = await client.query(
        "SELECT qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = $1 AND policyname = 'app_all'",
        [table],
      );
      assert.ok(policy, `${table} must have an app_all policy`);
      assert.match(policy.qual ?? "", /app\.tenant_id/, `${table} USING`);
      assert.match(
        policy.with_check ?? "",
        /app\.tenant_id/,
        `${table} WITH CHECK`,
      );
    }
  };

  await t.test("migrations scope app_all policies", assertTenantPolicies);

  await t.test(
    "manual scripts replace permissive app_all policies",
    async () => {
      for (const table of tables) {
        await client.exec(
          `ALTER POLICY app_all ON public.${table} USING (true) WITH CHECK (true)`,
        );
      }
      await client.exec(
        await readFile("scripts/db-add-reclaim-policies.sql", "utf8"),
      );
      await client.exec(
        await readFile("scripts/db-add-license-assigning-groups.sql", "utf8"),
      );
      await assertTenantPolicies();
    },
  );
});
