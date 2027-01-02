import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import postgres from "postgres";

const check = (url, environment = "production") =>
  spawnSync(process.execPath, ["scripts/check-hosted-schema.mjs"], {
    env: { ...process.env, VERCEL_ENV: environment, DATABASE_URL: url },
    encoding: "utf8",
  });

test("the production build stops on configuration errors without exposing credentials", async () => {
  const config = JSON.parse(await readFile("vercel.json", "utf8"));
  assert.equal(
    config.buildCommand,
    "node scripts/check-hosted-schema.mjs && npm run build",
  );
  assert.equal(check("", "preview").status, 0);
  assert.equal(check("", "development").status, 0);
  assert.equal(check("").status, 1);
  const rejected = check(
    "postgres://app:private-value@invalid.example/db?sslmode=disable",
  );
  assert.equal(rejected.status, 1);
  assert.doesNotMatch(rejected.stdout + rejected.stderr, /private-value/);
});

const url = process.env.SCHEMA_TEST_DATABASE_URL;
test(
  "the hosted upgrade unblocks a production build only when every column is ready",
  { skip: !url },
  async () => {
    assert.equal(new URL(url).pathname, "/schema_guard_test");
    const sql = postgres(url, { onnotice: () => undefined });
    try {
      await sql.begin(async (tx) => {
        await tx`CREATE TABLE public.tenant_skus (id integer)`;
        await tx`CREATE TABLE public.tenants (id uuid)`;
        await tx`CREATE TABLE public.memberships (id uuid)`;
        await tx`CREATE TABLE public.msp_accounts (id uuid PRIMARY KEY)`;
        await tx`CREATE TABLE public.entitlements (plan text, tenant_id uuid, msp_account_id uuid, quantity integer)`;
      });
      try {
        assert.equal(check(url).status, 1);
        await sql`ALTER TABLE public.tenant_skus ADD COLUMN renewing_seats integer`;
        assert.equal(check(url).status, 1);
        const migration = await readFile(
          "scripts/db-add-renewal-seats-and-copilot-coverage.sql",
          "utf8",
        );
        await sql.unsafe(migration);
        assert.equal(check(url).status, 1);
        const team = await readFile(
          "scripts/db-add-shared-team-and-enterprise.sql",
          "utf8",
        );
        await sql.unsafe(team);
        // Safe to rerun.
        await sql.unsafe(team);
        assert.equal(check(url).status, 0);
        await sql`ALTER TABLE public.tenant_skus ALTER COLUMN renewing_seats TYPE text`;
        assert.equal(check(url).status, 1);
      } finally {
        await sql`DROP TABLE IF EXISTS public.tenant_skus, public.tenants, public.memberships, public.entitlements, public.msp_team_members, public.msp_accounts`;
      }
    } finally {
      await sql.end();
    }
  },
);
