-- Apply as the database owner before deploying group classification.

CREATE TABLE IF NOT EXISTS "license_assigning_groups" (
	"tenant_id" uuid NOT NULL,
	"group_id" text NOT NULL,
	"kind" text NOT NULL,
	"synced_at" timestamp with time zone NOT NULL,
	CONSTRAINT "license_assigning_groups_tenant_id_group_id_pk" PRIMARY KEY("tenant_id","group_id"),
	CONSTRAINT "license_assigning_groups_kind_check" CHECK ("license_assigning_groups"."kind" in ('security', 'microsoft365', 'dynamic', 'on_premises', 'role_assignable', 'mail_enabled', 'unknown'))
);


ALTER TABLE "license_assigning_groups" ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'license_assigning_groups_tenant_id_tenants_id_fk' AND conrelid = '"license_assigning_groups"'::regclass) THEN ALTER TABLE "license_assigning_groups" ADD CONSTRAINT "license_assigning_groups_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action; END IF; END $$;

REVOKE ALL ON TABLE public.license_assigning_groups FROM PUBLIC;


DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.license_assigning_groups FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.license_assigning_groups FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.license_assigning_groups TO licensemeter_app;
    DROP POLICY IF EXISTS app_all ON public.license_assigning_groups;
    CREATE POLICY app_all ON public.license_assigning_groups FOR ALL TO licensemeter_app
      USING (nullif(current_setting('app.tenant_id', true), '') IS NULL OR
        tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (nullif(current_setting('app.tenant_id', true), '') IS NULL OR
        tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_tenant') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.license_assigning_groups TO licensemeter_tenant;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'license_assigning_groups' AND policyname = 'tenant_isolation') THEN
      CREATE POLICY tenant_isolation ON public.license_assigning_groups FOR ALL TO licensemeter_tenant
        USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
        WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
    END IF;
  END IF;
END $$;
