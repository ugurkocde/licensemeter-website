-- Apply before deploying the portfolio and savings report release.
BEGIN;
ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS brand_footer text;
ALTER TABLE public.msp_accounts ADD COLUMN IF NOT EXISTS brand_footer text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.tenants'::regclass AND conname = 'tenants_brand_footer_size'
  ) THEN
    ALTER TABLE public.tenants ADD CONSTRAINT tenants_brand_footer_size
      CHECK (brand_footer IS NULL OR length(brand_footer) <= 280);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.msp_accounts'::regclass AND conname = 'msp_accounts_brand_footer_size'
  ) THEN
    ALTER TABLE public.msp_accounts ADD CONSTRAINT msp_accounts_brand_footer_size
      CHECK (brand_footer IS NULL OR length(brand_footer) <= 280);
  END IF;
END $$;

ALTER TABLE public.email_deliveries DROP CONSTRAINT IF EXISTS email_deliveries_job_check;
ALTER TABLE public.email_deliveries ADD CONSTRAINT email_deliveries_job_check
  CHECK (job IN ('digest', 'report', 'leak', 'renewal', 'exec_report', 'trial', 'savings_report'));
COMMIT;
