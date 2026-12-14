ALTER TABLE "email_deliveries" DROP CONSTRAINT "email_deliveries_job_check";--> statement-breakpoint
ALTER TABLE "msp_accounts" ADD COLUMN "brand_footer" text;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "brand_footer" text;--> statement-breakpoint
ALTER TABLE "email_deliveries" ADD CONSTRAINT "email_deliveries_job_check" CHECK ("email_deliveries"."job" in ('digest', 'report', 'leak', 'renewal', 'exec_report', 'trial', 'savings_report'));--> statement-breakpoint
ALTER TABLE "msp_accounts" ADD CONSTRAINT "msp_accounts_brand_footer_size" CHECK ("msp_accounts"."brand_footer" is null or length("msp_accounts"."brand_footer") <= 280);--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_brand_footer_size" CHECK ("tenants"."brand_footer" is null or length("tenants"."brand_footer") <= 280);