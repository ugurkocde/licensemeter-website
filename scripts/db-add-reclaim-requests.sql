-- For deployments using Supabase and the dedicated application role.
-- Run as postgres in the Supabase SQL editor. Adds the storage for one-click
-- reclaim requests (Pro):
--
--   reclaim_batches   one request: who asked, under which approval rule,
--                     who decided and when, the seat count and the monthly
--                     amount. reclaim_batches_approver_check makes the
--                     two-person rule a database rule: past approval, a
--                     'two_person' request always names an approver other
--                     than the requester.
--   reclaim_actions   one user per request: the directly assigned licenses
--                     to remove (priced when requested) and, once run, what
--                     Microsoft held before removal (removed), the savings
--                     ledger entries and the 14-day undo window. A partial
--                     unique index keeps a user in at most one open request.
--                     upn and display_name are cleared by the retention job
--                     90 days after an action settles.
--
-- Requires scripts/db-add-reclaim-connection.sql. Run this BEFORE deploying
-- the release that reads these tables: the Reclaim page lists requests.
--
-- Mirrors the Drizzle schema in src/server/db/schema.ts and the self-host
-- migration docker/migrations/0027_reclaim_requests.sql. Both tables get row
-- level security, no access for anon or authenticated, and the same app_all
-- and tenant_isolation policies as every other tenant table.
--
-- Safe to rerun; no existing rows are changed. Both tables are new and
-- empty, so the plain CREATE INDEX statements run inside the transaction.

BEGIN;

CREATE TABLE IF NOT EXISTS public.reclaim_batches (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL CONSTRAINT "reclaim_batches_tenant_id_tenants_id_fk" REFERENCES public.tenants(id) ON DELETE CASCADE,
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

CREATE TABLE IF NOT EXISTS public.reclaim_actions (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL CONSTRAINT "reclaim_actions_tenant_id_tenants_id_fk" REFERENCES public.tenants(id) ON DELETE CASCADE,
	"batch_id" uuid NOT NULL CONSTRAINT "reclaim_actions_batch_id_reclaim_batches_id_fk" REFERENCES public.reclaim_batches(id) ON DELETE CASCADE,
	"finding_id" uuid CONSTRAINT "reclaim_actions_finding_id_findings_id_fk" REFERENCES public.findings(id) ON DELETE SET NULL,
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

CREATE INDEX IF NOT EXISTS "reclaim_actions_batch_idx" ON public."reclaim_actions" USING btree ("batch_id");
CREATE INDEX IF NOT EXISTS "reclaim_actions_tenant_status_idx" ON public."reclaim_actions" USING btree ("tenant_id","status");
CREATE UNIQUE INDEX IF NOT EXISTS "reclaim_actions_open_user_idx" ON public."reclaim_actions" USING btree ("tenant_id","graph_user_id") WHERE "reclaim_actions"."status" in ('queued', 'removing', 'restoring');
CREATE INDEX IF NOT EXISTS "reclaim_batches_tenant_idx" ON public."reclaim_batches" USING btree ("tenant_id","created_at");

ALTER TABLE public.reclaim_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reclaim_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.reclaim_batches FROM PUBLIC;
REVOKE ALL ON TABLE public.reclaim_actions FROM PUBLIC;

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
      CREATE POLICY app_all ON public.reclaim_batches FOR ALL TO licensemeter_app
        USING (nullif(current_setting('app.tenant_id', true), '') IS NULL OR
          tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
        WITH CHECK (nullif(current_setting('app.tenant_id', true), '') IS NULL OR
          tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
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
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.reclaim_actions FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.reclaim_actions FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.reclaim_actions TO licensemeter_app;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'reclaim_actions' AND policyname = 'app_all') THEN
      CREATE POLICY app_all ON public.reclaim_actions FOR ALL TO licensemeter_app
        USING (nullif(current_setting('app.tenant_id', true), '') IS NULL OR
          tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
        WITH CHECK (nullif(current_setting('app.tenant_id', true), '') IS NULL OR
          tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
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

COMMIT;

-- Verification: expect reclaim_actions and reclaim_batches, both with row
-- level security on.
SELECT c.relname AS table_name, c.relrowsecurity AS rls
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname IN ('reclaim_batches', 'reclaim_actions')
ORDER BY c.relname;

-- Verification: expect app_all and tenant_isolation on each table.
SELECT tablename, policyname FROM pg_policies
WHERE schemaname = 'public' AND tablename IN ('reclaim_batches', 'reclaim_actions')
ORDER BY tablename, policyname;
