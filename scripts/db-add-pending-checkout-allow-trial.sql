-- Run as postgres BEFORE deploying the release that reads this column. Safe to rerun.
-- Records whether a cached hosted checkout carries a card trial so a trial
-- checkout is never reused for a request that disallows a trial.
-- Nullable on purpose: the running release does not write the column yet, and
-- reuse matches only true or false, so a row with NULL (cached before this
-- change) is never reused and is replaced by the next checkout.

ALTER TABLE public.pending_checkouts ADD COLUMN IF NOT EXISTS allow_trial boolean;
