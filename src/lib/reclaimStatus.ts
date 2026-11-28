import type { PillTone } from "~/components/ui";
import type { ReclaimActionStatus, ReclaimBatchStatus } from "~/server/types";

export const RECLAIM_BATCH_LABELS: Record<
  ReclaimBatchStatus,
  { label: string; tone: PillTone }
> = {
  pending_approval: { label: "Waiting for approval", tone: "gold" },
  approved: { label: "Approved", tone: "brand" },
  rejected: { label: "Rejected", tone: "slate" },
  cancelled: { label: "Cancelled", tone: "slate" },
  running: { label: "Removing licenses", tone: "brand" },
  done: { label: "Done", tone: "good" },
};

export const RECLAIM_ACTION_LABELS: Record<ReclaimActionStatus, string> = {
  queued: "Waiting",
  removing: "Removing",
  removed: "Removed",
  failed: "Failed",
  skipped: "Skipped",
  cancelled: "Not removed",
  restoring: "Restoring",
  restored: "Restored",
  restore_failed: "Restore failed",
};
