-- Run as postgres in Supabase before deploying the release that reads these columns.
-- Safe to rerun. Existing row-level policies and grants still apply.

ALTER TABLE public.adobe_connections ADD COLUMN IF NOT EXISTS generation uuid DEFAULT gen_random_uuid() NOT NULL;
ALTER TABLE public.ms_connections ADD COLUMN IF NOT EXISTS generation uuid DEFAULT gen_random_uuid() NOT NULL;
ALTER TABLE public.saas_connections ADD COLUMN IF NOT EXISTS generation uuid DEFAULT gen_random_uuid() NOT NULL;
