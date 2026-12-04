import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

test("self-host 0035 migration and hosted right-sizing script stay idempotent and enforce checks", async (t) => {
  const client = new PGlite();
  t.after(() => client.close());
  await client.exec(
    "CREATE ROLE licensemeter_app; CREATE ROLE licensemeter_tenant; CREATE ROLE anon; CREATE ROLE authenticated",
  );
  await migrate(drizzle(client), { migrationsFolder: "docker/migrations" });

  const hosted = await readFile("scripts/db-add-right-sizing.sql", "utf8");
  const splitAt = hosted.indexOf("COMMIT;") + "COMMIT;".length;
  const applyHosted = async () => {
    await client.exec(hosted.slice(0, splitAt));
    await client.exec(hosted.slice(splitAt));
  };

  // Safe to run on top of 0035 and safe to rerun.
  await applyHosted();
  await applyHosted();

  const { rows: cols } = await client.query(
    `SELECT table_name, column_name, data_type, is_nullable
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND (
         (table_name = 'tenant_users' AND column_name = 'usage_profile')
         OR (table_name = 'tenants' AND column_name = 'right_size_unused_features')
         OR (table_name = 'snapshots' AND column_name = 'right_size_monthly_cents')
       )
     ORDER BY table_name, column_name`,
  );
  assert.deepEqual(cols, [
    {
      table_name: "snapshots",
      column_name: "right_size_monthly_cents",
      data_type: "integer",
      is_nullable: "YES",
    },
    {
      table_name: "tenant_users",
      column_name: "usage_profile",
      data_type: "jsonb",
      is_nullable: "YES",
    },
    {
      table_name: "tenants",
      column_name: "right_size_unused_features",
      data_type: "ARRAY",
      is_nullable: "NO",
    },
  ]);

  const [{ id: tenantId, right_size_unused_features: features }] = (
    await client.query(
      "INSERT INTO tenants (name) VALUES ('Demo') RETURNING id, right_size_unused_features",
    )
  ).rows;
  assert.deepEqual(features, []);

  // Findings and savings_ledger accept license_right_sized.
  const [{ id: findingId }] = (
    await client.query(
      "INSERT INTO findings (tenant_id, dedupe_key, rule, title, status, resolution_reason) VALUES ($1, 'right_size|u1|s1', 'right_size', 'Right-size', 'resolved', 'license_right_sized') RETURNING id",
      [tenantId],
    )
  ).rows;
  await client.query(
    "INSERT INTO savings_ledger (tenant_id, finding_id, rule, vendor, sku_id, seats, monthly_cents, reason, currency, realized_at) VALUES ($1, $2, 'right_size', 'Microsoft', '06ebc4ee-1bb5-47dd-8120-11324bc54e06', 1, 2080, 'license_right_sized', 'EUR', now())",
    [tenantId, findingId],
  );

  // Snapshots allow null (pre-feature) and non-negative integer, reject negative.
  await client.query(
    "INSERT INTO snapshots (tenant_id, day, right_size_monthly_cents) VALUES ($1, '2026-12-01', NULL), ($1, '2026-12-02', 0), ($1, '2026-12-03', 4200)",
    [tenantId],
  );
  await assert.rejects(() =>
    client.query(
      "INSERT INTO snapshots (tenant_id, day, right_size_monthly_cents) VALUES ($1, '2026-12-04', -1)",
      [tenantId],
    ),
  );
});

test("existing 0034 installation upgrades cleanly to 0035_right_sizing", async (t) => {
  const client = new PGlite();
  t.after(() => client.close());
  const folder = "docker/migrations";
  const journal = JSON.parse(
    await readFile(`${folder}/meta/_journal.json`, "utf8"),
  );
  const old = await mkdtemp(join(tmpdir(), "right-sizing-upgrade-"));
  t.after(() => rm(old, { recursive: true, force: true }));
  await mkdir(join(old, "meta"));
  const entries = journal.entries.filter((entry) => entry.idx < 35);
  await writeFile(
    join(old, "meta/_journal.json"),
    JSON.stringify({ ...journal, entries }),
  );
  for (const entry of entries) {
    await cp(`${folder}/${entry.tag}.sql`, join(old, `${entry.tag}.sql`));
  }
  const db = drizzle(client);
  await migrate(db, { migrationsFolder: old });
  await migrate(db, { migrationsFolder: folder });
  await migrate(db, { migrationsFolder: folder });

  const { rows: constraints } = await client.query(
    `SELECT conname, convalidated FROM pg_constraint
     WHERE conname IN ('findings_resolution_reason_check', 'savings_ledger_reason_check', 'snapshots_right_size_monthly_nonneg')
     ORDER BY conname`,
  );
  assert.deepEqual(constraints, [
    { conname: "findings_resolution_reason_check", convalidated: true },
    { conname: "savings_ledger_reason_check", convalidated: true },
    { conname: "snapshots_right_size_monthly_nonneg", convalidated: true },
  ]);
});
