-- Apply before deploying notification delivery. Safe to rerun.
BEGIN;
CREATE TABLE IF NOT EXISTS "chat_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"integration_id" uuid NOT NULL,
	"destination_version" uuid NOT NULL,
	"event_key" text NOT NULL,
	"event_type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_token" uuid,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_deliveries_status_check" CHECK ("chat_deliveries"."status" in ('pending', 'sending', 'delivered', 'failed', 'cancelled')),
	CONSTRAINT "chat_deliveries_event_check" CHECK ("chat_deliveries"."event_type" in ('waste', 'reclaim', 'test')),
	CONSTRAINT "chat_deliveries_attempts_check" CHECK ("chat_deliveries"."attempts" >= 0)
);

ALTER TABLE "chat_deliveries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "chat_integrations" DROP CONSTRAINT IF EXISTS "chat_integrations_provider_check";
ALTER TABLE "chat_integrations" ADD COLUMN IF NOT EXISTS "signing_secret_enc" text;
ALTER TABLE "chat_integrations" ADD COLUMN IF NOT EXISTS "version" uuid DEFAULT gen_random_uuid() NOT NULL;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chat_deliveries_tenant_id_tenants_id_fk' AND conrelid = 'public.chat_deliveries'::regclass) THEN ALTER TABLE "chat_deliveries" ADD CONSTRAINT "chat_deliveries_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chat_deliveries_integration_id_chat_integrations_id_fk' AND conrelid = 'public.chat_deliveries'::regclass) THEN ALTER TABLE "chat_deliveries" ADD CONSTRAINT "chat_deliveries_integration_id_chat_integrations_id_fk" FOREIGN KEY ("integration_id") REFERENCES "public"."chat_integrations"("id") ON DELETE cascade ON UPDATE no action; END IF; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS "chat_deliveries_event_unique" ON "chat_deliveries" USING btree ("integration_id","event_key");
CREATE INDEX IF NOT EXISTS "chat_deliveries_due_idx" ON "chat_deliveries" USING btree ("status","next_attempt_at");
CREATE INDEX IF NOT EXISTS "chat_deliveries_tenant_created_idx" ON "chat_deliveries" USING btree ("tenant_id","created_at");
ALTER TABLE "chat_integrations" ADD CONSTRAINT "chat_integrations_provider_check" CHECK ("chat_integrations"."provider" in ('teams', 'slack', 'webhook'));

REVOKE ALL ON TABLE public.chat_deliveries FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.chat_deliveries FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.chat_deliveries FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_deliveries TO licensemeter_app;
    DROP POLICY IF EXISTS app_all ON public.chat_deliveries;
    CREATE POLICY app_all ON public.chat_deliveries FOR ALL TO licensemeter_app
      USING (nullif(current_setting('app.tenant_id', true), '') IS NULL OR
        tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (nullif(current_setting('app.tenant_id', true), '') IS NULL OR
        tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licensemeter_tenant') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_deliveries TO licensemeter_tenant;
    DROP POLICY IF EXISTS tenant_isolation ON public.chat_deliveries;
    CREATE POLICY tenant_isolation ON public.chat_deliveries FOR ALL TO licensemeter_tenant
      USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
  END IF;
END $$;


ALTER TABLE "chat_integrations" DROP CONSTRAINT IF EXISTS "chat_integrations_signing_secret_check";
ALTER TABLE "chat_integrations" ADD CONSTRAINT "chat_integrations_signing_secret_check" CHECK ("chat_integrations"."provider" <> 'webhook' or "chat_integrations"."signing_secret_enc" is not null);
COMMIT;
