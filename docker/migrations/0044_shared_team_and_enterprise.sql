CREATE TABLE "msp_team_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"msp_account_id" uuid NOT NULL,
	"email" text NOT NULL,
	"name" text,
	"role" text DEFAULT 'viewer' NOT NULL,
	"oid" text,
	"home_tid" text,
	"invited_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "msp_team_members_role_check" CHECK ("msp_team_members"."role" in ('viewer', 'admin')),
	CONSTRAINT "msp_team_members_email_lower" CHECK ("msp_team_members"."email" = lower("msp_team_members"."email"))
);
--> statement-breakpoint
ALTER TABLE "msp_team_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "entitlements" DROP CONSTRAINT "entitlements_plan_valid";--> statement-breakpoint
ALTER TABLE "entitlements" DROP CONSTRAINT "entitlements_plan_owner";--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "msp_team_member_id" uuid;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "msp_team_access" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "msp_team_members" ADD CONSTRAINT "msp_team_members_msp_account_id_msp_accounts_id_fk" FOREIGN KEY ("msp_account_id") REFERENCES "public"."msp_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "msp_team_members_account_email_idx" ON "msp_team_members" USING btree ("msp_account_id","email");--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_msp_team_member_id_msp_team_members_id_fk" FOREIGN KEY ("msp_team_member_id") REFERENCES "public"."msp_team_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "memberships_msp_team_member_idx" ON "memberships" USING btree ("msp_team_member_id");--> statement-breakpoint
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_plan_valid" CHECK ("entitlements"."plan" in ('pro', 'msp', 'enterprise'));--> statement-breakpoint
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_plan_owner" CHECK (("entitlements"."plan" = 'pro' and "entitlements"."tenant_id" is not null and "entitlements"."quantity" = 1) or ("entitlements"."plan" in ('msp', 'enterprise') and "entitlements"."msp_account_id" is not null));--> statement-breakpoint
REVOKE ALL ON TABLE public.msp_team_members FROM PUBLIC;
--> statement-breakpoint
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
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'msp_team_members' AND policyname = 'app_all') THEN
      CREATE POLICY app_all ON public.msp_team_members FOR ALL TO licensemeter_app USING (true) WITH CHECK (true);
    END IF;
  END IF;
END $$;
