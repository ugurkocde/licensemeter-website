-- Grant the application login role DML on the public schema. With no tenant
-- setting it can perform system work. With a tenant setting, tenant-owned
-- rows and workspace rows are isolated even before enabling the role switch.
-- System tables remain available to the login role.
--
-- Prerequisite (manual, out of repo -- carries a secret, so not committed):
--   CREATE ROLE licensemeter_app LOGIN PASSWORD '<generated>';
-- The password is the one embedded in DATABASE_URL. Create the role first, then
-- run db-enable-rls-deny-all.sql, then this file, then
-- db-revoke-public-api-grants.sql.
--
-- Invariant, not a list: the policy loop covers ALL public tables so a new table
-- cannot silently ship without the app role's policy. Idempotent -- DROP POLICY
-- IF EXISTS precedes each CREATE, and the GRANTs are safe to repeat. Run again
-- after adding tables.
--
-- How to run: as a privileged role (postgres).
-- Run these scripts for your own deployment.

GRANT USAGE ON SCHEMA public TO licensemeter_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO licensemeter_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO licensemeter_app;

-- Cover tables created later by the owner (postgres) without re-running grants.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO licensemeter_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE ON SEQUENCES TO licensemeter_app;

DO $$
DECLARE
  t text;
  tenant_column text;
  predicate text;
BEGIN
  FOR t IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    tenant_column := CASE
      WHEN t = 'tenants' THEN 'id'
      WHEN EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = t AND column_name = 'tenant_id'
      ) THEN 'tenant_id'
    END;
    predicate := CASE WHEN tenant_column IS NULL THEN 'true' ELSE format(
      $policy$nullif(current_setting('app.tenant_id', true), '') IS NULL OR
      %I = nullif(current_setting('app.tenant_id', true), '')::uuid$policy$,
      tenant_column
    ) END;
    EXECUTE format('DROP POLICY IF EXISTS app_all ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY app_all ON public.%I FOR ALL TO licensemeter_app USING (%s) WITH CHECK (%s)',
      t, predicate, predicate
    );
  END LOOP;
END $$;
