-- Run as postgres before deploying checkout reuse. Safe to rerun.
-- Only the server-side application role can read hosted checkout URLs.
BEGIN;

CREATE TABLE IF NOT EXISTS public.pending_checkouts (
  owner_ref text NOT NULL,
  plan text NOT NULL,
  interval text NOT NULL,
  provider_checkout_id text NOT NULL,
  url text NOT NULL,
  expires_at timestamp with time zone NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT pending_checkouts_owner_ref_plan_interval_pk PRIMARY KEY (owner_ref, plan, interval)
);

ALTER TABLE public.pending_checkouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pending_checkouts FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.pending_checkouts FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.pending_checkouts FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.pending_checkouts TO licensemeter_app;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'pending_checkouts' AND policyname = 'app_all') THEN
      CREATE POLICY app_all ON public.pending_checkouts FOR ALL TO licensemeter_app USING (true) WITH CHECK (true);
    END IF;
  END IF;
END $$;

COMMIT;
