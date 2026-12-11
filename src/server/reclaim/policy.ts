import { z } from "zod";

import { findingLicenses } from "~/server/savings/resolution";
import {
  isOpenReclaimFinding,
  MAX_RECLAIM_USERS,
  MAX_SELECTED,
  planTotals,
  RECLAIM_RULES,
  type ReclaimFinding,
  type ReclaimPlan,
} from "./plan";

export const MAX_EXCLUDED_GROUPS = 10;

const objectIds = (max: number) =>
  z
    .array(z.guid())
    .max(max)
    .transform((ids) => [...new Set(ids.map((id) => id.toLowerCase()))]);

export const policyConfig = z.object({
  enabled: z.boolean(),
  rule: z.enum(RECLAIM_RULES),
  skuIds: objectIds(200),
  excludedUserIds: objectIds(200),
  excludedGroupIds: objectIds(MAX_EXCLUDED_GROUPS),
  maxUsers: z.coerce.number().int().min(1).max(MAX_RECLAIM_USERS),
});

export function selectPolicyFindings(
  policy: z.output<typeof policyConfig>,
  findings: ReclaimFinding[],
  groupMembers: ReadonlySet<string>,
) {
  const excluded = new Set([...policy.excludedUserIds, ...groupMembers]);
  const skuIds = policy.skuIds.length ? new Set(policy.skuIds) : undefined;
  return {
    skuIds,
    findings: findings.filter(
      (finding) =>
        finding.graphUserId &&
        finding.rule === policy.rule &&
        isOpenReclaimFinding(finding.status) &&
        !excluded.has(finding.graphUserId.toLowerCase()) &&
        (!skuIds ||
          [...findingLicenses(finding).keys()].some((sku) =>
            skuIds.has(sku.toLowerCase()),
          )),
    ),
  };
}

export function summarizePolicyPlan(plan: ReclaimPlan, maxUsers: number) {
  const candidates = plan.candidates
    .filter((c) => !c.blocked)
    .slice(0, maxUsers);
  const ready = { ...plan, candidates };
  const totals = planTotals(ready);
  return {
    ready,
    matchedUsers: plan.candidates.length,
    readyUsers: totals.users,
    seats: totals.seats,
    monthlyCents: totals.monthlyCents,
    preview: candidates.map((candidate) => ({
      graphUserId: candidate.graphUserId,
      skuIds: candidate.reclaimable.map((l) => l.skuId).slice(0, MAX_SELECTED),
      findingIds: candidate.findingIds.slice(0, MAX_SELECTED),
    })),
  };
}

export const hasCurrentDryRun = (policy: {
  updatedAt: Date;
  lastDryRunAt: Date | null;
}) => Boolean(policy.lastDryRunAt && policy.lastDryRunAt > policy.updatedAt);
