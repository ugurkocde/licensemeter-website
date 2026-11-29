CREATE TABLE "workspace_trials" (
	"tenant_hash" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"extended_at" timestamp with time zone,
	"ended_early_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_trials_source_valid" CHECK ("workspace_trials"."source" in ('first_sync', 'sign_in')),
	CONSTRAINT "workspace_trials_ends_after_start" CHECK ("workspace_trials"."ends_at" > "workspace_trials"."started_at")
);
--> statement-breakpoint
ALTER TABLE "workspace_trials" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON TABLE public.workspace_trials FROM PUBLIC;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.workspace_trials FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.workspace_trials FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.workspace_trials TO licensemeter_app;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'workspace_trials' AND policyname = 'app_all') THEN
      CREATE POLICY app_all ON public.workspace_trials FOR ALL TO licensemeter_app USING (true) WITH CHECK (true);
    END IF;
  END IF;
END $$;
