import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
      "SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND ((table_name = 'memberships' AND column_name = 'trial_opt_out') OR (table_name = 'tenants' AND column_name = 'trial_announced_at')) ORDER BY table_name",
    )
  ).rows;

const jobCheck = async (client) =>
  (
    await client.query(
      "SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'email_deliveries_job_check'",
    )
  ).rows[0]?.def;

test("self-host migration and hosted script produce the same trial email schema", async (t) => {
  const docker = new PGlite();
  t.after(() => docker.close());
  await docker.exec(ROLES);
  // Compare the hosted script to the self-hosted schema at the trial release.
  const source = "docker/migrations";
  const journal = JSON.parse(
    await readFile(join(source, "meta/_journal.json"), "utf8"),
  );
  const entries = journal.entries.filter(({ idx }) => idx <= 35);
  const migrationsFolder = await mkdtemp(
    join(tmpdir(), "trial-emails-migrations-"),
  );
  t.after(() => rm(migrationsFolder, { recursive: true, force: true }));
  await mkdir(join(migrationsFolder, "meta"));
  await writeFile(
    join(migrationsFolder, "meta/_journal.json"),
    JSON.stringify({ ...journal, entries }),
  );
  await Promise.all(
    entries.map(({ tag }) =>
      cp(join(source, `${tag}.sql`), join(migrationsFolder, `${tag}.sql`)),
    ),
  );
  await migrate(drizzle(docker), { migrationsFolder });
  const columns = await columnsOf(docker);
  const check = await jobCheck(docker);
  assert.equal(columns.length, 2);
  assert.match(check, /'trial'/);
  assert.match(check, /'exec_report'/);

  // A hosted database before this release, with a row from every earlier job.
  await docker.exec(
    `ALTER TABLE memberships DROP COLUMN trial_opt_out;
     ALTER TABLE tenants DROP COLUMN trial_announced_at;
     ALTER TABLE email_deliveries DROP CONSTRAINT email_deliveries_job_check;
     ALTER TABLE email_deliveries ADD CONSTRAINT email_deliveries_job_check CHECK (job in ('digest', 'report', 'leak', 'renewal', 'exec_report'));`,
  );
  const [tenant] = (
    await docker.query("INSERT INTO tenants (name) VALUES ('W') RETURNING id")
  ).rows;
  await docker.query(
    "INSERT INTO email_deliveries (tenant_id, job, period_key, recipient, status) VALUES ($1, 'exec_report', 'k', 'a@b.example', 'sent')",
    [tenant.id],
  );
  const hosted = await readFile("scripts/db-add-trial-emails.sql", "utf8");
  await docker.exec(hosted);
  await docker.exec(hosted);
  assert.deepEqual(await columnsOf(docker), columns);
  assert.equal(await jobCheck(docker), check);
  await docker.query(
    "INSERT INTO email_deliveries (tenant_id, job, period_key, recipient, status) VALUES ($1, 'trial', 'k', 'a@b.example', 'claimed')",
    [tenant.id],
  );
  await assert.rejects(
    docker.query(
      "INSERT INTO email_deliveries (tenant_id, job, period_key, recipient, status) VALUES ($1, 'promo', 'k', 'a@b.example', 'claimed')",
      [tenant.id],
    ),
  );
});
