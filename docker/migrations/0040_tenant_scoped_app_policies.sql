DO $$
DECLARE
  t text;
  tenant_column text;
  predicate text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_app') THEN
    FOR t IN
      SELECT tablename FROM pg_policies
      WHERE schemaname = 'public' AND policyname = 'app_all'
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
  END IF;
END $$;
