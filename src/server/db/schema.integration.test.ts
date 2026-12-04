import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import * as schema from "./schema";

/**
 * The schema behind scripts/db-audit-posture.sql: every public foreign key
 * needs a covering index, so a parent delete or update never scans the child
 * table. Checked against a database generated from the Drizzle definitions,
 * using the same predicate as the production posture script.
 */

let client: PGlite;

beforeAll(async () => {
  client = new PGlite();
  const ddl = await generateMigration(
    generateDrizzleJson({}),
    generateDrizzleJson(schema),
  );
  for (const stmt of ddl) await client.exec(stmt);
});

afterAll(async () => {
  await client.close();
});

describe("schema foreign keys", () => {
  it("covers every foreign key with a valid, ready index", async () => {
    const foreignKeys = await client.query(`
      select 1
      from pg_constraint fk
      join pg_namespace n on n.oid = fk.connamespace
      where n.nspname = 'public' and fk.contype = 'f'
      limit 1
    `);
    expect(foreignKeys.rows).toHaveLength(1);

    const { rows } = await client.query<{ constraint_name: string }>(`
      select fk.conname as constraint_name
      from pg_constraint fk
      join pg_namespace n on n.oid = fk.connamespace
      where n.nspname = 'public'
        and fk.contype = 'f'
        and not exists (
          select 1
          from pg_index i
          where i.indrelid = fk.conrelid
            and i.indisvalid
            and i.indisready
            and fk.conkey <@ i.indkey::smallint[]
        )
      order by fk.conname
    `);

    expect(rows.map((row) => row.constraint_name)).toEqual([]);
  });

  it("includes every index created by the hosted SQL script", async () => {
    const script = readFileSync(
      new URL(
        "../../../scripts/db-add-foreign-key-indexes.sql",
        import.meta.url,
      ),
      "utf8",
    );
    const indexNames = Array.from(
      script.matchAll(/^CREATE INDEX CONCURRENTLY IF NOT EXISTS (\w+)/gim),
      ([, name]) => name,
    );
    expect(indexNames.length).toBeGreaterThan(0);

    const { rows } = await client.query<{ indexname: string }>(
      `select indexname from pg_indexes
       where schemaname = 'public' and indexname = any($1::text[])`,
      [indexNames],
    );
    expect(rows.map((row) => row.indexname).sort()).toEqual(indexNames.sort());
  });
});
