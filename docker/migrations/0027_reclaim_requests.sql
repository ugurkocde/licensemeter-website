CREATE TABLE "reclaim_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"finding_id" uuid,
	"graph_user_id" text NOT NULL,
	"upn" text,
	"display_name" text,
	"licenses" jsonb NOT NULL,
	"monthly_cents" integer NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"error" text,
	"removed" jsonb,
	"ledger_entry_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"executed_at" timestamp with time zone,
	"undo_until" timestamp with time zone,
	"undone_at" timestamp with time zone,
	"undone_by_oid" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reclaim_actions_status_check" CHECK ("reclaim_actions"."status" in ('queued', 'removing', 'removed', 'failed', 'skipped', 'cancelled', 'restoring', 'restored', 'restore_failed')),
	CONSTRAINT "reclaim_actions_monthly_nonneg" CHECK ("reclaim_actions"."monthly_cents" >= 0)
);
--> statement-breakpoint
ALTER TABLE "reclaim_actions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "reclaim_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"status" text DEFAULT 'pending_approval' NOT NULL,
	"approval_mode" text NOT NULL,
	"requested_by_oid" text NOT NULL,
	"requested_by_name" text,
	"decided_by_oid" text,
	"decided_by_name" text,
	"decided_at" timestamp with time zone,
	"note" text,
	"decision_note" text,
	"seats" integer NOT NULL,
	"monthly_cents" integer NOT NULL,
	"currency" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "reclaim_batches_status_check" CHECK ("reclaim_batches"."status" in ('pending_approval', 'approved', 'rejected', 'cancelled', 'running', 'done')),
	CONSTRAINT "reclaim_batches_approval_mode_check" CHECK ("reclaim_batches"."approval_mode" in ('two_person', 'single_admin')),
	CONSTRAINT "reclaim_batches_seats_positive" CHECK ("reclaim_batches"."seats" > 0),
	CONSTRAINT "reclaim_batches_monthly_nonneg" CHECK ("reclaim_batches"."monthly_cents" >= 0),
	CONSTRAINT "reclaim_batches_approver_check" CHECK ("reclaim_batches"."status" in ('pending_approval', 'rejected', 'cancelled') or ("reclaim_batches"."decided_by_oid" is not null and ("reclaim_batches"."approval_mode" = 'single_admin' or "reclaim_batches"."decided_by_oid" <> "reclaim_batches"."requested_by_oid")))
);
--> statement-breakpoint
ALTER TABLE "reclaim_batches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "reclaim_actions" ADD CONSTRAINT "reclaim_actions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reclaim_actions" ADD CONSTRAINT "reclaim_actions_batch_id_reclaim_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."reclaim_batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reclaim_actions" ADD CONSTRAINT "reclaim_actions_finding_id_findings_id_fk" FOREIGN KEY ("finding_id") REFERENCES "public"."findings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reclaim_batches" ADD CONSTRAINT "reclaim_batches_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reclaim_actions_batch_idx" ON "reclaim_actions" USING btree ("batch_id");--> statement-breakpoint
CREATE INDEX "reclaim_actions_tenant_status_idx" ON "reclaim_actions" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "reclaim_actions_open_user_idx" ON "reclaim_actions" USING btree ("tenant_id","graph_user_id") WHERE "reclaim_actions"."status" in ('queued', 'removing', 'restoring');--> statement-breakpoint
CREATE INDEX "reclaim_batches_tenant_idx" ON "reclaim_batches" USING btree ("tenant_id","created_at");--> statement-breakpoint
REVOKE ALL ON TABLE public.reclaim_batches FROM PUBLIC;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.reclaim_batches FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.reclaim_batches FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.reclaim_batches TO licensemeter_app;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'reclaim_batches' AND policyname = 'app_all') THEN
      CREATE POLICY app_all ON public.reclaim_batches FOR ALL TO licensemeter_app USING (true) WITH CHECK (true);
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_tenant') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.reclaim_batches TO licensemeter_tenant;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'reclaim_batches' AND policyname = 'tenant_isolation') THEN
      CREATE POLICY tenant_isolation ON public.reclaim_batches FOR ALL TO licensemeter_tenant
        USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
        WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
    END IF;
  END IF;
END $$;
--> statement-breakpoint
REVOKE ALL ON TABLE public.reclaim_actions FROM PUBLIC;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.reclaim_actions FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.reclaim_actions FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.reclaim_actions TO licensemeter_app;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'reclaim_actions' AND policyname = 'app_all') THEN
      CREATE POLICY app_all ON public.reclaim_actions FOR ALL TO licensemeter_app USING (true) WITH CHECK (true);
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_tenant') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.reclaim_actions TO licensemeter_tenant;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'reclaim_actions' AND policyname = 'tenant_isolation') THEN
      CREATE POLICY tenant_isolation ON public.reclaim_actions FOR ALL TO licensemeter_tenant
        USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
        WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
    END IF;
  END IF;
END $$;
