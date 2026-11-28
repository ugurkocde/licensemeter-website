ALTER TABLE "reclaim_actions" DROP COLUMN "upn";--> statement-breakpoint
ALTER TABLE "reclaim_actions" DROP COLUMN "display_name";--> statement-breakpoint
ALTER TABLE "reclaim_batches" DROP COLUMN "requested_by_name";--> statement-breakpoint
ALTER TABLE "reclaim_batches" DROP COLUMN "decided_by_name";--> statement-breakpoint
ALTER TABLE "reclaim_batches" DROP COLUMN "note";--> statement-breakpoint
ALTER TABLE "reclaim_batches" DROP COLUMN "decision_note";