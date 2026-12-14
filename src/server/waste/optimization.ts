import { MICROSOFT_REMOVAL_RULES } from "~/lib/rules";
import type { WasteRuleId } from "~/server/types";

type OptimizationRow = {
  rule: WasteRuleId;
  monthlyImpactCents: number;
  count?: number;
};

export function summarizeOptimization(rows: readonly OptimizationRow[]) {
  const empty = () => ({ seats: 0, monthlyCents: 0, annualCents: 0 });
  const removal = empty();
  const suiteRightSize = empty();
  const copilotRightSize = empty();

  for (const { rule, monthlyImpactCents, count = 1 } of rows) {
    const bucket =
      rule === "right_size"
        ? suiteRightSize
        : rule === "copilot_chat_only"
          ? copilotRightSize
          : MICROSOFT_REMOVAL_RULES.includes(rule)
            ? removal
            : null;
    if (!bucket) continue;
    bucket.seats += count;
    bucket.monthlyCents += monthlyImpactCents;
  }

  for (const bucket of [removal, suiteRightSize, copilotRightSize]) {
    bucket.annualCents = bucket.monthlyCents * 12;
  }

  return {
    removal,
    suiteRightSize,
    copilotRightSize,
    rightSizingMultiple:
      removal.monthlyCents === 0
        ? null
        : (suiteRightSize.monthlyCents + copilotRightSize.monthlyCents) /
          removal.monthlyCents,
  };
}
