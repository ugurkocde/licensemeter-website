-- For deployments using Supabase and the dedicated application role.
-- Run as postgres in the Supabase SQL editor, after
-- scripts/db-add-reclaim-requests.sql.
--
-- Reclaim stores Entra object ids only, never names or free text: the
-- affected user's name is looked up from the synced directory when a page
-- is shown, and the members who requested or decided from the member list.
-- This drops the name and note columns the earlier script created:
--
--   reclaim_actions.upn, reclaim_actions.display_name
--   reclaim_batches.requested_by_name, reclaim_batches.decided_by_name,
--   reclaim_batches.note, reclaim_batches.decision_note
--
-- They are empty on production: no release that writes them was deployed.
-- Run this BEFORE deploying the release with reclaim requests; that release
-- no longer selects or writes these columns.
--
-- Mirrors docker/migrations/0028_reclaim_ids_only.sql. Safe to rerun.

BEGIN;

ALTER TABLE public.reclaim_actions DROP COLUMN IF EXISTS "upn";
ALTER TABLE public.reclaim_actions DROP COLUMN IF EXISTS "display_name";
ALTER TABLE public.reclaim_batches DROP COLUMN IF EXISTS "requested_by_name";
ALTER TABLE public.reclaim_batches DROP COLUMN IF EXISTS "decided_by_name";
ALTER TABLE public.reclaim_batches DROP COLUMN IF EXISTS "note";
ALTER TABLE public.reclaim_batches DROP COLUMN IF EXISTS "decision_note";

COMMIT;

-- Verification: expect no rows.
SELECT table_name, column_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('reclaim_actions', 'reclaim_batches')
  AND column_name IN ('upn', 'display_name', 'requested_by_name', 'decided_by_name', 'note', 'decision_note');
