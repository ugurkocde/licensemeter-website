-- For deployments using Supabase and the dedicated application role.
-- Run as postgres in the Supabase SQL editor. Adds the storage for the
-- reverse trial (14 days of Pro without a card, one per Microsoft Entra
-- tenant):
--
--   workspace_trials   one row per tenant, keyed by an HMAC of the Entra
--                      tenant ID (tenant_hash), never the ID itself. No link
--                      to a workspace row, so deleting a workspace does not
--                      free a second trial. Only the application role reads
--                      and writes it; there is no per-workspace policy
--                      because the row has no workspace column.
--
-- Same schema as the self-host migration docker/migrations/0029_workspace_trials.sql.
-- Safe to run more than once.
--
-- Run this BEFORE deploying the release that reads the table: with billing
-- on, every request looks up the trial of a Free workspace. New trials stay
-- off until REVERSE_TRIAL_ENABLED=true is set; the table is read either way.

BEGIN;

CREATE TABLE IF NOT EXISTS public.workspace_trials (
	"tenant_hash" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"extended_at" timestamp with time zone,
	"ended_early_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_trials_source_valid" CHECK ("workspace_trials"."source" in ('first_sync', 'sign_in')),
	CONSTRAINT "workspace_trials_ends_after_start" CHECK ("workspace_trials"."ends_at" > "workspace_trials"."started_at")
);

ALTER TABLE public.workspace_trials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workspace_trials FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.workspace_trials FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.workspace_trials FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.workspace_trials TO licensemeter_app;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'workspace_trials' AND policyname = 'app_all') THEN
      CREATE POLICY app_all ON public.workspace_trials FOR ALL TO licensemeter_app USING (true) WITH CHECK (true);
    END IF;
  END IF;
END $$;

COMMIT;

-- Verification: expect one row, workspace_trials with row level security on
-- and the app_all policy.
SELECT c.relname, c.relrowsecurity,
       (SELECT string_agg(policyname, ',') FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies
FROM pg_class c
WHERE c.relname = 'workspace_trials';
