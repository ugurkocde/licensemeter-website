-- Run as postgres in Supabase BEFORE deploying the release that reads this column.
-- Records when a provider assigned a seat, if available.
-- Safe to rerun. The column inherits the existing RLS and grants of saas_seats.

ALTER TABLE public.saas_seats ADD COLUMN IF NOT EXISTS assigned_at timestamptz;
