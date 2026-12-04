ALTER TABLE "findings" DROP CONSTRAINT "findings_resolution_reason_check";--> statement-breakpoint
ALTER TABLE "savings_ledger" DROP CONSTRAINT "savings_ledger_reason_check";--> statement-breakpoint
ALTER TABLE "snapshots" ADD COLUMN "right_size_monthly_cents" integer;--> statement-breakpoint
ALTER TABLE "tenant_users" ADD COLUMN "usage_profile" jsonb;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "right_size_unused_features" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_resolution_reason_check" CHECK ("findings"."resolution_reason" in ('license_removed', 'seats_reduced', 'license_right_sized', 'excluded', 'threshold_changed', 'activity_resumed', 'seats_assigned', 'source_removed', 'price_changed', 'other'));--> statement-breakpoint
ALTER TABLE "savings_ledger" ADD CONSTRAINT "savings_ledger_reason_check" CHECK ("savings_ledger"."reason" in ('license_removed', 'seats_reduced', 'license_right_sized'));--> statement-breakpoint
ALTER TABLE "snapshots" ADD CONSTRAINT "snapshots_right_size_monthly_nonneg" CHECK ("snapshots"."right_size_monthly_cents" is null or "snapshots"."right_size_monthly_cents" >= 0);