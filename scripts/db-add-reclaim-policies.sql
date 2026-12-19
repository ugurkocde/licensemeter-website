-- Apply as the database owner after the earlier reclaim migrations.

CREATE TABLE IF NOT EXISTS "reclaim_policies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"rule" text NOT NULL,
	"sku_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"excluded_user_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"excluded_group_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"mode" text DEFAULT 'dry_run' NOT NULL,
	"max_users" integer NOT NULL,
	"created_by_oid" text NOT NULL,
	"updated_by_oid" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_dry_run_at" timestamp with time zone,
	"last_run_at" timestamp with time zone,
	CONSTRAINT "reclaim_policies_rule_check" CHECK ("reclaim_policies"."rule" in ('disabled_account_with_license', 'never_active', 'inactive_90d', 'copilot_unused', 'licensed_guest', 'overlapping_licenses')),
	CONSTRAINT "reclaim_policies_mode_check" CHECK ("reclaim_policies"."mode" in ('dry_run', 'request')),
	CONSTRAINT "reclaim_policies_max_users_check" CHECK ("reclaim_policies"."max_users" between 1 and 50)
);


ALTER TABLE "reclaim_policies" ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS "reclaim_policy_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"policy_id" uuid NOT NULL,
	"sync_run_id" uuid,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone NOT NULL,
	"outcome" text NOT NULL,
	"reason_code" text,
	"matched_users" integer DEFAULT 0 NOT NULL,
	"ready_users" integer DEFAULT 0 NOT NULL,
	"seats" integer DEFAULT 0 NOT NULL,
	"monthly_cents" integer DEFAULT 0 NOT NULL,
	"batch_id" uuid,
	"preview" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "reclaim_policy_runs_outcome_check" CHECK ("reclaim_policy_runs"."outcome" in ('dry_run', 'requested', 'nothing_to_do', 'skipped', 'failed'))
);


ALTER TABLE "reclaim_policy_runs" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "reclaim_batches" ADD COLUMN IF NOT EXISTS "policy_id" uuid;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reclaim_policies_tenant_id_tenants_id_fk' AND conrelid = '"reclaim_policies"'::regclass) THEN ALTER TABLE "reclaim_policies" ADD CONSTRAINT "reclaim_policies_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action; END IF; END $$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reclaim_policy_runs_tenant_id_tenants_id_fk' AND conrelid = '"reclaim_policy_runs"'::regclass) THEN ALTER TABLE "reclaim_policy_runs" ADD CONSTRAINT "reclaim_policy_runs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action; END IF; END $$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reclaim_policy_runs_policy_id_reclaim_policies_id_fk' AND conrelid = '"reclaim_policy_runs"'::regclass) THEN ALTER TABLE "reclaim_policy_runs" ADD CONSTRAINT "reclaim_policy_runs_policy_id_reclaim_policies_id_fk" FOREIGN KEY ("policy_id") REFERENCES "public"."reclaim_policies"("id") ON DELETE cascade ON UPDATE no action; END IF; END $$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reclaim_policy_runs_batch_id_reclaim_batches_id_fk' AND conrelid = '"reclaim_policy_runs"'::regclass) THEN ALTER TABLE "reclaim_policy_runs" ADD CONSTRAINT "reclaim_policy_runs_batch_id_reclaim_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."reclaim_batches"("id") ON DELETE set null ON UPDATE no action; END IF; END $$;

CREATE INDEX IF NOT EXISTS "reclaim_policies_tenant_idx" ON "reclaim_policies" USING btree ("tenant_id");

CREATE INDEX IF NOT EXISTS "reclaim_policy_runs_tenant_idx" ON "reclaim_policy_runs" USING btree ("tenant_id");

CREATE INDEX IF NOT EXISTS "reclaim_policy_runs_policy_started_idx" ON "reclaim_policy_runs" USING btree ("policy_id","started_at");

CREATE INDEX IF NOT EXISTS "reclaim_policy_runs_batch_idx" ON "reclaim_policy_runs" USING btree ("batch_id");

CREATE INDEX IF NOT EXISTS "reclaim_policy_runs_finished_idx" ON "reclaim_policy_runs" USING btree ("finished_at");

CREATE UNIQUE INDEX IF NOT EXISTS "reclaim_policy_runs_sync_idx" ON "reclaim_policy_runs" USING btree ("policy_id","sync_run_id");

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reclaim_batches_policy_id_reclaim_policies_id_fk' AND conrelid = '"reclaim_batches"'::regclass) THEN ALTER TABLE "reclaim_batches" ADD CONSTRAINT "reclaim_batches_policy_id_reclaim_policies_id_fk" FOREIGN KEY ("policy_id") REFERENCES "public"."reclaim_policies"("id") ON DELETE set null ON UPDATE no action; END IF; END $$;

CREATE INDEX IF NOT EXISTS "reclaim_batches_policy_idx" ON "reclaim_batches" USING btree ("policy_id");

REVOKE ALL ON TABLE public.reclaim_policies FROM PUBLIC;


DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.reclaim_policies FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.reclaim_policies FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.reclaim_policies TO licensemeter_app;
    DROP POLICY IF EXISTS app_all ON public.reclaim_policies;
    CREATE POLICY app_all ON public.reclaim_policies FOR ALL TO licensemeter_app
      USING (nullif(current_setting('app.tenant_id', true), '') IS NULL OR
        tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (nullif(current_setting('app.tenant_id', true), '') IS NULL OR
        tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_tenant') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.reclaim_policies TO licensemeter_tenant;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'reclaim_policies' AND policyname = 'tenant_isolation') THEN
      CREATE POLICY tenant_isolation ON public.reclaim_policies FOR ALL TO licensemeter_tenant
        USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
        WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
    END IF;
  END IF;
END $$;

REVOKE ALL ON TABLE public.reclaim_policy_runs FROM PUBLIC;


DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.reclaim_policy_runs FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.reclaim_policy_runs FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.reclaim_policy_runs TO licensemeter_app;
    DROP POLICY IF EXISTS app_all ON public.reclaim_policy_runs;
    CREATE POLICY app_all ON public.reclaim_policy_runs FOR ALL TO licensemeter_app
      USING (nullif(current_setting('app.tenant_id', true), '') IS NULL OR
        tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (nullif(current_setting('app.tenant_id', true), '') IS NULL OR
        tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_tenant') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.reclaim_policy_runs TO licensemeter_tenant;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'reclaim_policy_runs' AND policyname = 'tenant_isolation') THEN
      CREATE POLICY tenant_isolation ON public.reclaim_policy_runs FOR ALL TO licensemeter_tenant
        USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
        WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
    END IF;
  END IF;
END $$;

UPDATE public.reclaim_actions AS a
SET licenses = (
  SELECT jsonb_agg(license - 'name' ORDER BY ord)
  FROM jsonb_array_elements(a.licenses) WITH ORDINALITY AS item(license, ord)
)
WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(a.licenses) AS item(license) WHERE license ? 'name');
