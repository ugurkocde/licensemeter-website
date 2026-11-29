ALTER TABLE "email_deliveries" DROP CONSTRAINT "email_deliveries_job_check";--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "trial_opt_out" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "trial_announced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "email_deliveries" ADD CONSTRAINT "email_deliveries_job_check" CHECK ("email_deliveries"."job" in ('digest', 'report', 'leak', 'renewal', 'exec_report', 'trial'));