-- Hosted upgrade. Apply before deploying the sync and renewal changes.
-- Existing rows keep the previous behavior until the next report arrives.
ALTER TABLE public.tenant_skus ADD COLUMN IF NOT EXISTS renewing_seats integer;
ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS copilot_report_unavailable boolean;
