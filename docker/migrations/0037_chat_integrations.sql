CREATE TABLE "chat_integrations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"webhook_url_enc" text NOT NULL,
	"url_hint" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"waste_alerts" boolean DEFAULT true NOT NULL,
	"reclaim_approvals" boolean DEFAULT true NOT NULL,
	"waste_min_monthly_cents" integer,
	"last_delivery_at" timestamp with time zone,
	"last_delivery_ok" boolean,
	"last_delivery_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_integrations_provider_check" CHECK ("chat_integrations"."provider" in ('teams', 'slack')),
	CONSTRAINT "chat_integrations_waste_min_nonneg" CHECK ("chat_integrations"."waste_min_monthly_cents" >= 0)
);
--> statement-breakpoint
ALTER TABLE "chat_integrations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_integrations" ADD CONSTRAINT "chat_integrations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_integrations_tenant_provider_unique" ON "chat_integrations" USING btree ("tenant_id","provider");--> statement-breakpoint
REVOKE ALL ON TABLE public.chat_integrations FROM PUBLIC;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.chat_integrations FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.chat_integrations FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_integrations TO licensemeter_app;
    DROP POLICY IF EXISTS app_all ON public.chat_integrations;
    CREATE POLICY app_all ON public.chat_integrations FOR ALL TO licensemeter_app
      USING (nullif(current_setting('app.tenant_id', true), '') IS NULL OR
        tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (nullif(current_setting('app.tenant_id', true), '') IS NULL OR
        tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_tenant') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_integrations TO licensemeter_tenant;
    DROP POLICY IF EXISTS tenant_isolation ON public.chat_integrations;
    CREATE POLICY tenant_isolation ON public.chat_integrations FOR ALL TO licensemeter_tenant
      USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
  END IF;
END $$;
