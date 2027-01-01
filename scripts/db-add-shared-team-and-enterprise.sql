-- Hosted upgrade for the shared team and the Enterprise plan. Run as postgres
-- before deploying. Safe to rerun. Existing rows keep their behavior: no team
-- exists yet, and the plan checks only accept one more plan.
BEGIN;

CREATE TABLE IF NOT EXISTS public.msp_team_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  msp_account_id uuid NOT NULL
    CONSTRAINT msp_team_members_msp_account_id_msp_accounts_id_fk
    REFERENCES public.msp_accounts (id) ON DELETE CASCADE,
  email text NOT NULL,
  name text,
  role text DEFAULT 'viewer' NOT NULL,
  oid text,
  home_tid text,
  invited_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT msp_team_members_role_check CHECK (role in ('viewer', 'admin')),
  CONSTRAINT msp_team_members_email_lower CHECK (email = lower(email))
);
CREATE UNIQUE INDEX IF NOT EXISTS msp_team_members_account_email_idx
  ON public.msp_team_members USING btree (msp_account_id, email);

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS msp_team_access boolean DEFAULT true NOT NULL;
ALTER TABLE public.memberships ADD COLUMN IF NOT EXISTS msp_team_member_id uuid;
CREATE INDEX IF NOT EXISTS memberships_msp_team_member_idx
  ON public.memberships USING btree (msp_team_member_id);

ALTER TABLE public.memberships
  DROP CONSTRAINT IF EXISTS memberships_msp_team_member_id_msp_team_members_id_fk;
ALTER TABLE public.memberships
  ADD CONSTRAINT memberships_msp_team_member_id_msp_team_members_id_fk
  FOREIGN KEY (msp_team_member_id) REFERENCES public.msp_team_members (id)
  ON DELETE CASCADE;

ALTER TABLE public.entitlements DROP CONSTRAINT IF EXISTS entitlements_plan_valid;
ALTER TABLE public.entitlements ADD CONSTRAINT entitlements_plan_valid
  CHECK (plan in ('pro', 'msp', 'enterprise'));
ALTER TABLE public.entitlements DROP CONSTRAINT IF EXISTS entitlements_plan_owner;
ALTER TABLE public.entitlements ADD CONSTRAINT entitlements_plan_owner
  CHECK (
    (plan = 'pro' and tenant_id is not null and quantity = 1)
    or (plan in ('msp', 'enterprise') and msp_account_id is not null)
  );

-- Only the server-side application role reads the team. The tenant role gets
-- nothing: team changes always run outside a tenant session.
ALTER TABLE public.msp_team_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.msp_team_members FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.msp_team_members FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.msp_team_members FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.msp_team_members TO licensemeter_app;
    DROP POLICY IF EXISTS app_all ON public.msp_team_members;
    CREATE POLICY app_all ON public.msp_team_members FOR ALL TO licensemeter_app
      USING (true) WITH CHECK (true);
  END IF;
END $$;

COMMIT;
