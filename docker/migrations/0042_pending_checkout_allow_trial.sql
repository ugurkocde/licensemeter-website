DELETE FROM "pending_checkouts";
--> statement-breakpoint
ALTER TABLE "pending_checkouts" ADD COLUMN "allow_trial" boolean NOT NULL;
