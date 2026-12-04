-- Run this file as-is in the production SQL editor as the database owner
-- before deploying right-sizing. Safe to rerun.
BEGIN;

ALTER TABLE public."tenant_users"
  ADD COLUMN IF NOT EXISTS "usage_profile" jsonb;

ALTER TABLE public."tenants"
  ADD COLUMN IF NOT EXISTS "right_size_unused_features" text[] DEFAULT '{}'::text[] NOT NULL;

ALTER TABLE public."snapshots"
  ADD COLUMN IF NOT EXISTS "right_size_monthly_cents" integer;

ALTER TABLE public."findings"
  DROP CONSTRAINT IF EXISTS "findings_resolution_reason_check";
ALTER TABLE public."findings"
  ADD CONSTRAINT "findings_resolution_reason_check"
  CHECK ("findings"."resolution_reason" in ('license_removed', 'seats_reduced', 'license_right_sized', 'excluded', 'threshold_changed', 'activity_resumed', 'seats_assigned', 'source_removed', 'price_changed', 'other')) NOT VALID;

ALTER TABLE public."savings_ledger"
  DROP CONSTRAINT IF EXISTS "savings_ledger_reason_check";
ALTER TABLE public."savings_ledger"
  ADD CONSTRAINT "savings_ledger_reason_check"
  CHECK ("savings_ledger"."reason" in ('license_removed', 'seats_reduced', 'license_right_sized')) NOT VALID;

ALTER TABLE public."snapshots"
  DROP CONSTRAINT IF EXISTS "snapshots_right_size_monthly_nonneg";
ALTER TABLE public."snapshots"
  ADD CONSTRAINT "snapshots_right_size_monthly_nonneg"
  CHECK ("snapshots"."right_size_monthly_cents" is null or "snapshots"."right_size_monthly_cents" >= 0) NOT VALID;

COMMIT;

ALTER TABLE public."findings" VALIDATE CONSTRAINT "findings_resolution_reason_check";
ALTER TABLE public."savings_ledger" VALIDATE CONSTRAINT "savings_ledger_reason_check";
ALTER TABLE public."snapshots" VALIDATE CONSTRAINT "snapshots_right_size_monthly_nonneg";
