-- For deployments using Supabase and the dedicated application role.
-- Run as postgres. The following indexes cover foreign keys:
--
--   consent_states.tenant_id -> consent_states_tenant_idx
--   join_requests.decided_by_membership_id -> join_requests_decided_by_idx
--   metering_consent_states.tenant_id -> metering_consent_states_tenant_idx
--   metering_consent_states.connection_id -> metering_consent_states_connection_idx
--   reclaim_actions.finding_id -> reclaim_actions_finding_idx
--   reclaim_consent_states.tenant_id -> reclaim_consent_states_tenant_idx
--   reclaim_consent_states.connection_id -> reclaim_consent_states_connection_idx
--   savings_ledger.replaces_entry_id -> savings_ledger_replaces_entry_idx
--
-- Mirrors src/server/db/schema.ts and the self-host migration
-- docker/migrations/0033_foreign_key_indexes.sql. Keep the three in step.
--
-- As of 2026-12-04 (read-only check), production already has
-- consent_states_tenant_idx, join_requests_decided_by_idx,
-- metering_consent_states_tenant_idx and metering_consent_states_connection_idx;
-- the remaining statements are still to be applied.
--
-- Run each CREATE INDEX CONCURRENTLY IF NOT EXISTS as its own statement
-- outside a transaction.
-- CONCURRENTLY avoids blocking writes while each index is built. Safe to
-- rerun; no existing rows are changed. If a build is interrupted and leaves
-- an invalid index behind, drop that named index before rerunning its
-- statement. Run db-audit-posture.sql afterwards.

CREATE INDEX CONCURRENTLY IF NOT EXISTS consent_states_tenant_idx
  ON public.consent_states USING btree (tenant_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS join_requests_decided_by_idx
  ON public.join_requests USING btree (decided_by_membership_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS metering_consent_states_tenant_idx
  ON public.metering_consent_states USING btree (tenant_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS metering_consent_states_connection_idx
  ON public.metering_consent_states USING btree (connection_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS reclaim_actions_finding_idx
  ON public.reclaim_actions USING btree (finding_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS reclaim_consent_states_tenant_idx
  ON public.reclaim_consent_states USING btree (tenant_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS reclaim_consent_states_connection_idx
  ON public.reclaim_consent_states USING btree (connection_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS savings_ledger_replaces_entry_idx
  ON public.savings_ledger USING btree (replaces_entry_id);

-- Verification: expect eight rows, each valid and ready.
SELECT
  i.relname AS index_name,
  idx.indisvalid,
  idx.indisready
FROM pg_index idx
JOIN pg_class i ON i.oid = idx.indexrelid
JOIN pg_namespace n ON n.oid = i.relnamespace
WHERE n.nspname = 'public'
  AND i.relname IN (
    'consent_states_tenant_idx',
    'join_requests_decided_by_idx',
    'metering_consent_states_tenant_idx',
    'metering_consent_states_connection_idx',
    'reclaim_actions_finding_idx',
    'reclaim_consent_states_tenant_idx',
    'reclaim_consent_states_connection_idx',
    'savings_ledger_replaces_entry_idx'
  )
ORDER BY i.relname;
