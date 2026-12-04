import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

const ROLES =
  "CREATE ROLE licensemeter_app; CREATE ROLE licensemeter_tenant; CREATE ROLE anon; CREATE ROLE authenticated";

const columnsOf = async (client) =>
  (
    await client.query(
      "SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'workspace_trials' ORDER BY column_name",
    )
  ).rows;

const constraintsOf = async (client) =>
  (
    await client.query(
      "SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'public.workspace_trials'::regclass ORDER BY conname",
    )
  ).rows;

const policiesOf = async (client) =>
  (
    await client.query(
      "SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'workspace_trials' ORDER BY policyname",
    )
  ).rows.map((row) => row.policyname);

const rlsOf = async (client) =>
  (
    await client.query(
      "SELECT relrowsecurity FROM pg_class WHERE relname = 'workspace_trials'",
    )
  ).rows[0]?.relrowsecurity;

test("self-host migration and hosted script produce the same trial schema", async (t) => {
  const docker = new PGlite();
  t.after(() => docker.close());
  await docker.exec(ROLES);
  await migrate(drizzle(docker), { migrationsFolder: "docker/migrations" });
  const columns = await columnsOf(docker);
  const constraints = await constraintsOf(docker);
  assert.equal(columns.length, 7);
  assert.deepEqual(await policiesOf(docker), ["app_all"]);
  assert.equal(await rlsOf(docker), true);

  // A hosted database before this release: drop what 0029 created, then run
  // the standalone script twice to prove it is idempotent.
  const hosted = await readFile("scripts/db-add-workspace-trials.sql", "utf8");
  await docker.exec("DROP TABLE workspace_trials;");
  await docker.exec(hosted);
  await docker.exec(hosted);
  assert.deepEqual(await columnsOf(docker), columns);
  assert.deepEqual(await constraintsOf(docker), constraints);
  assert.deepEqual(await policiesOf(docker), ["app_all"]);
  assert.equal(await rlsOf(docker), true);
  for (const role of ["anon", "authenticated", "licensemeter_tenant"]) {
    const { rows } = await docker.query(
      "SELECT has_table_privilege($1, 'workspace_trials', 'SELECT') AS allowed",
      [role],
    );
    assert.equal(rows[0].allowed, false, role);
  }
});

test("one row per tenant hash and only known sources", async (t) => {
  const client = new PGlite();
  t.after(() => client.close());
  await client.exec(ROLES);
  await migrate(drizzle(client), { migrationsFolder: "docker/migrations" });
  const insert = (hash, source = "first_sync", days = 14) =>
    client.query(
      `INSERT INTO workspace_trials (tenant_hash, source, started_at, ends_at) VALUES ($1, $2, now(), now() + interval '${days} days')`,
      [hash, source],
    );
  await insert("a");
  await assert.rejects(insert("a", "sign_in"));
  await assert.rejects(insert("b", "email"));
  await assert.rejects(insert("c", "first_sync", 0));
  await insert("d", "sign_in");
});
