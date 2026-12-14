import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  copyFile,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

test("notification upgrade preserves destinations and installs tenant-isolated delivery history", async (t) => {
  const client = new PGlite();
  const folder = await mkdtemp(join(tmpdir(), "notification-upgrade-"));
  t.after(async () => {
    await client.close();
    await rm(folder, { recursive: true, force: true });
  });
  const journal = JSON.parse(
    await readFile("docker/migrations/meta/_journal.json", "utf8"),
  );
  journal.entries = journal.entries.filter((entry) => entry.idx < 40);
  await mkdir(join(folder, "meta"));
  await writeFile(join(folder, "meta/_journal.json"), JSON.stringify(journal));
  for (const entry of journal.entries)
    await copyFile(
      `docker/migrations/${entry.tag}.sql`,
      join(folder, `${entry.tag}.sql`),
    );
  await migrate(drizzle(client), { migrationsFolder: folder });
  const {
    rows: [tenant],
  } = await client.query(
    "insert into tenants (name) values ('Example') returning id",
  );
  const {
    rows: [other],
  } = await client.query(
    "insert into tenants (name) values ('Other') returning id",
  );
  await client.query(
    "insert into chat_integrations (tenant_id, provider, webhook_url_enc, url_hint) values ($1, 'slack', 'encrypted-example', 'hooks.slack.com/…')",
    [tenant.id],
  );
  await client.exec(
    "create role licensemeter_app; create role licensemeter_tenant; grant usage on schema public to licensemeter_app, licensemeter_tenant;",
  );
  await migrate(drizzle(client), { migrationsFolder: "docker/migrations" });
  await migrate(drizzle(client), { migrationsFolder: "docker/migrations" });
  const {
    rows: [destination],
  } = await client.query("select * from chat_integrations");
  assert.equal(destination.webhook_url_enc, "encrypted-example");
  assert.equal(destination.provider, "slack");
  assert.ok(destination.version);
  await client.query(
    "insert into chat_deliveries (tenant_id, integration_id, destination_version, event_key, event_type, payload) values ($1, $2, $3, 'waste:example', 'waste', '{}')",
    [tenant.id, destination.id, destination.version],
  );
  await assert.rejects(
    client.query(
      "insert into chat_deliveries (tenant_id, integration_id, destination_version, event_key, event_type, payload) values ($1, $2, $3, 'waste:example', 'waste', '{}')",
      [tenant.id, destination.id, destination.version],
    ),
    { code: "23505" },
  );
  const hosted = await readFile(
    "scripts/db-add-notification-delivery.sql",
    "utf8",
  );
  await client.exec(hosted);
  await client.exec(hosted);
  await assert.rejects(
    client.query(
      "insert into chat_integrations (tenant_id, provider, webhook_url_enc, url_hint) values ($1, 'webhook', 'cipher', 'example')",
      [tenant.id],
    ),
    { code: "23514" },
  );
  await client.exec("set role licensemeter_app");
  await client.query("select set_config('app.tenant_id', $1, false)", [
    other.id,
  ]);
  assert.equal(
    (await client.query("select * from chat_deliveries")).rows.length,
    0,
  );
  await client.query("select set_config('app.tenant_id', '', false)");
  assert.equal(
    (await client.query("select * from chat_deliveries")).rows.length,
    1,
  );
  await client.exec("reset role");
  await client.exec("set role licensemeter_tenant");
  await client.query("select set_config('app.tenant_id', $1, false)", [
    other.id,
  ]);
  assert.equal(
    (await client.query("select * from chat_deliveries")).rows.length,
    0,
  );
  await client.query("select set_config('app.tenant_id', $1, false)", [
    tenant.id,
  ]);
  assert.equal(
    (await client.query("select * from chat_deliveries")).rows.length,
    1,
  );
  await assert.rejects(
    client.query(
      "insert into chat_deliveries (tenant_id, integration_id, destination_version, event_key, event_type, payload) values ($1, $2, $3, 'waste:other', 'waste', '{}')",
      [other.id, destination.id, destination.version],
    ),
    { code: "42501" },
  );
  await client.exec("reset role");
  await client.query("delete from chat_integrations where id = $1", [
    destination.id,
  ]);
  assert.equal(
    (await client.query("select * from chat_deliveries")).rows.length,
    0,
  );
});
