-- Run as postgres BEFORE deploying the release that reads this column. Safe to rerun.
-- Records whether a cached hosted checkout carries a card trial so a trial
-- checkout is never reused for a request that disallows a trial.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'pending_checkouts'
      AND column_name = 'allow_trial'
  ) THEN
    DELETE FROM public.pending_checkouts;
    ALTER TABLE public.pending_checkouts ADD COLUMN allow_trial boolean NOT NULL;
  END IF;
END $$;
