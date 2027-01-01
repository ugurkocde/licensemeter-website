import postgres from "postgres";
import { resolvePostgresSsl } from "../src/server/db/ssl.ts";

// Only the Vercel build command invokes this check. Default to checking when
// system environment variables are disabled so production cannot skip it.
async function checkHostedSchema() {
  if (["preview", "development"].includes(process.env.VERCEL_ENV)) return;

  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("Hosted schema check requires DATABASE_URL at build time.");
    process.exitCode = 1;
    return;
  }

  const sql = postgres(url, {
    ssl: resolvePostgresSsl(url, { enforce: true }),
    max: 1,
    prepare: false,
    connect_timeout: 10,
  });
  try {
    // This metadata view only exposes columns visible to the application role.
    const [result] = await sql`
      SELECT count(*) = 5 AS ready
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND (table_name, column_name, data_type) IN (
          ('tenant_skus', 'renewing_seats', 'integer'),
          ('tenants', 'copilot_report_unavailable', 'boolean'),
          ('tenants', 'msp_team_access', 'boolean'),
          ('memberships', 'msp_team_member_id', 'uuid'),
          ('msp_team_members', 'home_tid', 'text')
        )
    `;
    if (!result.ready) {
      console.error(
        "Hosted schema is missing required columns or their types differ. Check scripts/db-add-renewal-seats-and-copilot-coverage.sql, scripts/db-add-shared-team-and-enterprise.sql and application grants before redeploying.",
      );
      process.exitCode = 1;
    }
  } finally {
    await sql.end();
  }
}

checkHostedSchema().catch(() => {
  // Connection and driver errors may contain credentials.
  console.error(
    "Unable to verify the hosted schema. Check the database connection and permissions.",
  );
  process.exitCode = 1;
});
