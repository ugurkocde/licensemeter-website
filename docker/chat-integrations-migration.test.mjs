import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

test("chat integrations enforce workspace isolation and valid destination settings", async (t) => {
  const client = new PGlite();
  t.after(() => client.close());
  await client.exec(
    "CREATE ROLE licensemeter_app; CREATE ROLE licensemeter_tenant; CREATE ROLE anon; CREATE ROLE authenticated;",
  );
  await migrate(drizzle(client), { migrationsFolder: "docker/migrations" });
  const {
    rows: [tenant, other],
  } = await client.query(
    "INSERT INTO tenants (name) VALUES ('Example workspace'), ('Example other workspace') RETURNING id",
  );
  const insert = (id, provider, threshold = null) =>
    client.query(
      "INSERT INTO chat_integrations (tenant_id, provider, webhook_url_enc, url_hint, waste_min_monthly_cents) VALUES ($1, $2, 'enc', 'example/…', $3) RETURNING enabled, waste_alerts, reclaim_approvals",
      [id, provider, threshold],
    );
  const select = () => client.query("SELECT tenant_id FROM chat_integrations");
  const setTenant = (id) =>
    client.query("SELECT set_config('app.tenant_id', $1, false)", [id]);
  const {
    rows: [defaults],
  } = await insert(tenant.id, "teams");
  assert.deepEqual(defaults, {
    enabled: true,
    waste_alerts: true,
    reclaim_approvals: true,
  });
  await insert(tenant.id, "slack");
  await insert(other.id, "teams", 0);
  await assert.rejects(insert(tenant.id, "teams"), { code: "23505" });
  await assert.rejects(insert(other.id, "example"), { code: "23514" });
  await assert.rejects(insert(other.id, "slack", -1), { code: "23514" });

  for (const role of ["anon", "authenticated"]) {
    const {
      rows: [privilege],
    } = await client.query(
      "SELECT has_table_privilege($1, 'chat_integrations', 'SELECT') AS allowed",
      [role],
    );
    assert.equal(privilege.allowed, false);
  }
  const { rows: policies } = await client.query(
    "SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_integrations' ORDER BY policyname",
  );
  assert.deepEqual(policies, [
    { policyname: "app_all" },
    { policyname: "tenant_isolation" },
  ]);
  for (const privilege of ["SELECT", "INSERT", "UPDATE", "DELETE"]) {
    const {
      rows: [{ allowed }],
    } = await client.query(
      "SELECT has_table_privilege('licensemeter_tenant', 'chat_integrations', $1) AS allowed",
      [privilege],
    );
    assert.equal(allowed, true);
  }

  const ownRows = [{ tenant_id: tenant.id }, { tenant_id: tenant.id }];
  await client.exec("SET ROLE licensemeter_app");
  assert.equal((await select()).rows.length, 3);
  await setTenant(tenant.id);
  assert.deepEqual((await select()).rows, ownRows);
  await assert.rejects(insert(other.id, "slack"), { code: "42501" });
  await setTenant("");
  assert.equal((await select()).rows.length, 3);

  await client.exec("SET ROLE licensemeter_tenant");
  assert.deepEqual((await select()).rows, []);
  await setTenant(tenant.id);
  assert.deepEqual((await select()).rows, ownRows);
  await assert.rejects(insert(other.id, "slack"), { code: "42501" });

  await client.exec("RESET ROLE");
  await client.query("DELETE FROM tenants WHERE id = $1", [tenant.id]);
  assert.deepEqual((await select()).rows, [{ tenant_id: other.id }]);
});
