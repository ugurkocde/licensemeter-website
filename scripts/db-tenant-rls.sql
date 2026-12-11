-- Enforce tenant scope through the NOLOGIN role selected by withTenant().
-- Apply after enabling RLS and installing the app role policies. Set
-- TENANT_DB_ROLE=licensemeter_tenant to enable the role switch.
-- Idempotent. Run as a privileged role (postgres).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_tenant') THEN
    CREATE ROLE licensemeter_tenant NOLOGIN;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO licensemeter_tenant;
-- Remove broad grants from earlier installs. New tables require an explicit
-- grant after their policies are installed.
REVOKE SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public FROM licensemeter_tenant;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM licensemeter_tenant;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO licensemeter_tenant;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE ON SEQUENCES TO licensemeter_tenant;
-- The app role sets this role for the duration of a withTenant() transaction.
GRANT licensemeter_tenant TO licensemeter_app;

DO $$
DECLARE
  t text;
BEGIN
  -- Tenant-data tables: enforce the app.tenant_id session setting.
  FOR t IN
    SELECT c.table_name
    FROM information_schema.columns c
    JOIN pg_tables p
      ON p.schemaname = c.table_schema AND p.tablename = c.table_name
    WHERE c.table_schema = 'public'
      AND c.column_name = 'tenant_id'
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO licensemeter_tenant', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON public.%I FOR ALL TO licensemeter_tenant '
      'USING (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) '
      'WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t
    );
  END LOOP;

  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_app_all ON public.%I', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.tenants TO licensemeter_tenant;
GRANT SELECT, UPDATE ON public.msp_accounts TO licensemeter_tenant;

DROP POLICY IF EXISTS tenant_self ON public.tenants;
CREATE POLICY tenant_self ON public.tenants FOR ALL TO licensemeter_tenant
  USING (id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (id = nullif(current_setting('app.tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS tenant_msp_select ON public.msp_accounts;
CREATE POLICY tenant_msp_select ON public.msp_accounts FOR SELECT TO licensemeter_tenant
  USING (id IN (
    SELECT msp_account_id FROM public.tenants
    WHERE id = nullif(current_setting('app.tenant_id', true), '')::uuid
  ));

DROP POLICY IF EXISTS tenant_msp_update ON public.msp_accounts;
CREATE POLICY tenant_msp_update ON public.msp_accounts FOR UPDATE TO licensemeter_tenant
  USING (id IN (
    SELECT msp_account_id FROM public.tenants
    WHERE id = nullif(current_setting('app.tenant_id', true), '')::uuid
  ))
  WITH CHECK (id IN (
    SELECT msp_account_id FROM public.tenants
    WHERE id = nullif(current_setting('app.tenant_id', true), '')::uuid
  ));
