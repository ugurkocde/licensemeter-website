ALTER TABLE "tenant_skus" ADD COLUMN "renewing_seats" integer;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "copilot_report_unavailable" boolean;