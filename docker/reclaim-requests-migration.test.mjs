import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

const TABLES = [
  "license_assigning_groups",
  "reclaim_actions",
  "reclaim_batches",
  "reclaim_policies",
  "reclaim_policy_runs",
];
const IN = TABLES.map((t) => `'${t}'`).join(", ");

const columnsOf = async (client) =>
  (
    await client.query(
      `SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN (${IN}) ORDER BY table_name, column_name`,
    )
  ).rows;

const policiesOf = async (client) =>
  (
    await client.query(
      `SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public' AND tablename IN (${IN}) ORDER BY tablename, policyname`,
    )
  ).rows.map((row) => `${row.tablename}.${row.policyname}`);

const constraintsOf = async (client) =>
  (
    await client.query(
      `SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid IN (${TABLES.map((table) => `'public.${table}'::regclass`).join(", ")}) ORDER BY conname`,
    )
  ).rows;

const rlsOf = async (client) =>
  (
    await client.query(
      `SELECT relname, relrowsecurity FROM pg_class WHERE relname IN (${IN}) ORDER BY relname`,
    )
  ).rows.map((r) => r.relrowsecurity);

const EXPECTED_POLICIES = [
  "license_assigning_groups.app_all",
  "license_assigning_groups.tenant_isolation",
  "reclaim_actions.app_all",
  "reclaim_actions.tenant_isolation",
  "reclaim_batches.app_all",
  "reclaim_batches.tenant_isolation",
  "reclaim_policies.app_all",
  "reclaim_policies.tenant_isolation",
  "reclaim_policy_runs.app_all",
  "reclaim_policy_runs.tenant_isolation",
];

const indexesOf = async (client) =>
  (
    await client.query(
      `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename IN (${IN}) ORDER BY indexname`,
    )
  ).rows;

const ROLES =
  "CREATE ROLE licensemeter_app; CREATE ROLE licensemeter_tenant; CREATE ROLE anon; CREATE ROLE authenticated";

test("self-host migration and hosted script produce the same reclaim request schema", async (t) => {
  const docker = new PGlite();
  t.after(() => docker.close());
  await docker.exec(ROLES);
  await migrate(drizzle(docker), { migrationsFolder: "docker/migrations" });
  const dockerColumns = await columnsOf(docker);
  const dockerConstraints = await constraintsOf(docker);
  const dockerIndexes = await indexesOf(docker);
  assert.equal(dockerColumns.length, 63);
  assert.deepEqual(await policiesOf(docker), EXPECTED_POLICIES);
  assert.deepEqual(
    await rlsOf(docker),
    TABLES.map(() => true),
  );

  // A hosted database before this release: drop what 0027 and 0028 created,
  // then run both standalone scripts twice to prove they are idempotent.
  const hosted =
    (await readFile("scripts/db-add-reclaim-requests.sql", "utf8")) +
    "\n" +
    (await readFile("scripts/db-reclaim-ids-only.sql", "utf8")) +
    "\n" +
    (await readFile("scripts/db-add-reclaim-policies.sql", "utf8")) +
    "\n" +
    (await readFile("scripts/db-add-license-assigning-groups.sql", "utf8"));
  await docker.exec(
    "DROP TABLE license_assigning_groups; DROP TABLE reclaim_policy_runs; DROP TABLE reclaim_actions; DROP TABLE reclaim_batches; DROP TABLE reclaim_policies;",
  );
  await docker.exec(hosted);
  await docker.exec(hosted);
  // Hosted applies FK covering indexes via a separate CONCURRENTLY script, one statement per exec.
  const fkIndexStatements = (
    await readFile("scripts/db-add-foreign-key-indexes.sql", "utf8")
  )
    .replace(/^--.*$/gm, "")
    .split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);
  for (let pass = 0; pass < 2; pass += 1) {
    for (const statement of fkIndexStatements) {
      await docker.exec(statement);
    }
  }
  assert.deepEqual(await columnsOf(docker), dockerColumns);
  assert.deepEqual(await constraintsOf(docker), dockerConstraints);
  assert.deepEqual(await indexesOf(docker), dockerIndexes);
  assert.deepEqual(await policiesOf(docker), EXPECTED_POLICIES);
  assert.deepEqual(
    await rlsOf(docker),
    TABLES.map(() => true),
  );
  for (const role of ["anon", "authenticated"]) {
    for (const table of TABLES) {
      const { rows } = await docker.query(
        "SELECT has_table_privilege($1, $2, 'SELECT') AS allowed",
        [role, table],
      );
      assert.equal(rows[0].allowed, false, `${role} on ${table}`);
    }
  }
});

test("the two-person rule and one open request per user are database rules", async (t) => {
  const client = new PGlite();
  t.after(() => client.close());
  await client.exec(ROLES);
  await migrate(drizzle(client), { migrationsFolder: "docker/migrations" });
  const [tenant] = (
    await client.query(
      "INSERT INTO tenants (name) VALUES ('Workspace') RETURNING id",
    )
  ).rows;
  const batch = (mode) =>
    client
      .query(
        "INSERT INTO reclaim_batches (tenant_id, approval_mode, requested_by_oid, seats, monthly_cents, currency) VALUES ($1, $2, 'alice', 2, 7200, 'EUR') RETURNING id, status",
        [tenant.id, mode],
      )
      .then((r) => r.rows[0]);
  const two = await batch("two_person");
  assert.equal(two.status, "pending_approval");
  const approve = (id, by) =>
    client.query(
      "UPDATE reclaim_batches SET status = 'approved', decided_by_oid = $2 WHERE id = $1",
      [id, by],
    );
  // Nobody approves their own two-person request, and approval names someone.
  await assert.rejects(approve(two.id, "alice"));
  await assert.rejects(approve(two.id, null));
  await approve(two.id, "bob");
  // Under one-admin approval the requester confirms it themselves.
  const single = await batch("single_admin");
  await approve(single.id, "alice");
  await assert.rejects(batch("three_person"));

  const action = (batchId, user, status = "queued") =>
    client.query(
      "INSERT INTO reclaim_actions (tenant_id, batch_id, graph_user_id, licenses, monthly_cents, status) VALUES ($1, $2, $3, '[]', 3600, $4)",
      [tenant.id, batchId, user, status],
    );
  await action(two.id, "user-1");
  await assert.rejects(action(single.id, "user-1"));
  await action(single.id, "user-1", "removed");
  await action(single.id, "user-2");
  await assert.rejects(action(single.id, "user-3", "deleted"));

  await client.exec("SET ROLE licensemeter_tenant");
  for (const table of TABLES)
    assert.equal(
      (await client.query(`SELECT tenant_id FROM ${table}`)).rows.length,
      0,
      `${table} hidden without a tenant`,
    );
  await client.exec("RESET ROLE");
  await client.query("DELETE FROM reclaim_batches WHERE id = $1", [two.id]);
  assert.equal(
    (await client.query("SELECT id FROM reclaim_actions")).rows.length,
    2,
  );
});

test("existing 0026 installation upgrades cleanly to 0028", async (t) => {
  const client = new PGlite();
  t.after(() => client.close());
  const folder = "docker/migrations";
  const journal = JSON.parse(
    await readFile(`${folder}/meta/_journal.json`, "utf8"),
  );
  const old = await mkdtemp(join(tmpdir(), "reclaim-requests-upgrade-"));
  t.after(() => rm(old, { recursive: true, force: true }));
  await mkdir(join(old, "meta"));
  const entries = journal.entries.filter((entry) => entry.idx < 27);
  await writeFile(
    join(old, "meta/_journal.json"),
    JSON.stringify({ ...journal, entries }),
  );
  for (const entry of entries) {
    await cp(`${folder}/${entry.tag}.sql`, join(old, `${entry.tag}.sql`));
  }
  const db = drizzle(client);
  await migrate(db, { migrationsFolder: old });
  await client.query("INSERT INTO tenants (name) VALUES ('Existing')");
  await migrate(db, { migrationsFolder: folder });
  await migrate(db, { migrationsFolder: folder });
  assert.equal((await columnsOf(client)).length, 63);
  assert.equal(
    (await client.query("SELECT name FROM tenants")).rows[0].name,
    "Existing",
  );
});
