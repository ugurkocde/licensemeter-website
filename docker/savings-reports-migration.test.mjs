import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { dueJobs } from "./scheduler.mjs";

test("the self-hosted migration and repeated hosted migration allow savings delivery and enforce footer limits", async (t) => {
  const client = new PGlite();
  t.after(() => client.close());
  await migrate(drizzle(client), { migrationsFolder: "docker/migrations" });
  const hosted = await readFile("scripts/db-add-savings-reports.sql", "utf8");

  const check = async () => {
    const {
      rows: [tenant],
    } = await client.query(
      "insert into tenants (name, brand_footer) values ('Contoso', repeat('a', 280)) returning id",
    );
    await assert.rejects(
      client.query(
        "update tenants set brand_footer = repeat('a', 281) where id = $1",
        [tenant.id],
      ),
      { code: "23514" },
    );
    await client.exec(
      "insert into msp_accounts (name, owner_oid, brand_footer) values ('Contoso', gen_random_uuid()::text, repeat('a', 280))",
    );
    await assert.rejects(
      client.exec("update msp_accounts set brand_footer = repeat('a', 281)"),
      { code: "23514" },
    );
    await client.query(
      "insert into email_deliveries (tenant_id, job, period_key, recipient, status) values ($1, 'savings_report', '2026-11', 'fixture@example.com', 'claimed')",
      [tenant.id],
    );
  };
  await check();
  await client.exec(
    "alter table tenants drop column brand_footer; alter table msp_accounts drop column brand_footer;",
  );
  await client.exec(hosted);
  await client.exec(hosted);
  await check();
});

test("monthly savings report is scheduled only at 08:00 UTC on day three", () => {
  assert.ok(
    dueJobs(new Date("2026-12-03T08:00:00Z")).includes("savings-report"),
  );
  assert.ok(
    !dueJobs(new Date("2026-12-01T08:00:00Z")).includes("savings-report"),
  );
  assert.ok(
    !dueJobs(new Date("2026-12-03T08:01:00Z")).includes("savings-report"),
  );
});
