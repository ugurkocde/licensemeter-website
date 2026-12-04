-- For deployments using Supabase and the dedicated application role.
-- Run as postgres in the Supabase SQL editor. Adds what the reverse trial
-- emails and the trial line in the weekly digest need:
--
--   memberships.trial_opt_out      personal opt-out for the trial emails
--                                  (start, 5 days left, last day, ended).
--   tenants.trial_announced_at     when the weekly digest announced the
--                                  trial to the workspace; it goes out once.
--   email_deliveries_job_check     now also allows job = 'trial' in the
--                                  delivery ledger. Production already allows
--                                  'digest', 'report', 'leak', 'renewal' and
--                                  'exec_report'; this adds only 'trial'.
--
-- Same schema as the self-host migration docker/migrations/0030_trial_emails.sql.
-- Safe to run more than once. Requires scripts/db-add-exec-report-sharing.sql
-- (the 'exec_report' job) to be applied already.
--
-- Run this BEFORE deploying the release: the digest and the member lists read
-- the new columns on every run, whether or not REVERSE_TRIAL_ENABLED is set.

BEGIN;

ALTER TABLE public.memberships ADD COLUMN IF NOT EXISTS "trial_opt_out" boolean DEFAULT false NOT NULL;
ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS "trial_announced_at" timestamp with time zone;

-- Replace the job check in one transaction: every existing row satisfies the
-- wider list, so the new constraint validates without touching any row.
ALTER TABLE public.email_deliveries DROP CONSTRAINT IF EXISTS "email_deliveries_job_check";
ALTER TABLE public.email_deliveries ADD CONSTRAINT "email_deliveries_job_check" CHECK ("email_deliveries"."job" in ('digest', 'report', 'leak', 'renewal', 'exec_report', 'trial'));

COMMIT;

-- Verification: expect trial_opt_out and trial_announced_at, and a job check
-- that lists 'trial'.
SELECT table_name, column_name, data_type, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND ((table_name = 'memberships' AND column_name = 'trial_opt_out')
    OR (table_name = 'tenants' AND column_name = 'trial_announced_at'));
SELECT pg_get_constraintdef(oid) AS job_check
FROM pg_constraint
WHERE conname = 'email_deliveries_job_check';
