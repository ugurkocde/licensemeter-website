import { Pill } from "~/components/ui";
import { RECLAIM_BATCH_LABELS } from "~/lib/reclaimStatus";
import type { ReclaimBatchStatus } from "~/server/types";

export const ReclaimBatchPill = ({
  status,
}: {
  status: ReclaimBatchStatus;
}) => (
  <Pill tone={RECLAIM_BATCH_LABELS[status].tone}>
    {RECLAIM_BATCH_LABELS[status].label}
  </Pill>
);
