import type { ReclaimLicense, UserLicense, WasteRuleId } from "~/server/types";
import type { GroupKind } from "~/lib/licenseGroups";
import { findingLicenses } from "~/server/savings/resolution";
import { uniqueLicenses } from "~/server/waste/engine";

/** Per-user Microsoft license findings whose fix is removing the license. */
export const RECLAIM_RULES: readonly WasteRuleId[] = [
  "disabled_account_with_license",
  "never_active",
  "inactive_90d",
  "copilot_unused",
  "licensed_guest",
  "overlapping_licenses",
];

/** At most this many users per request, so one run fits a request budget. */
export const MAX_RECLAIM_USERS = 50;

/** Findings read from one selection; more are ignored. */
export const MAX_SELECTED = 200;

export const isOpenReclaimFinding = (status: string) =>
  status === "open" || status === "acknowledged";

export type ReclaimFinding = {
  id: string;
  rule: WasteRuleId;
  status: string;
  graphUserId: string | null;
  skuId: string | null;
  monthlyImpactCents: number;
  detail: Record<string, unknown>;
};

export type ReclaimUser = {
  graphId: string;
  upn: string;
  displayName: string | null;
  licenses: UserLicense[];
};

export type LicenseState =
  /** Assigned directly and only directly: removing it frees the seat. */
  | "direct"
  /** Comes through a group (also when also assigned directly). */
  | "group"
  /** The user no longer holds it. */
  | "gone"
  /** The last sync could not tell direct from group assignment. */
  | "unknown";

type PlannedLicense = ReclaimLicense & { name: string };

export type LicenseCheck = PlannedLicense & {
  state: LicenseState;
  /** Object ids of the groups that assign it. */
  groups: string[];
  groupKinds: { groupId: string; kind: GroupKind }[];
  directAndGroup: boolean;
};

export type BlockReason =
  | "rule"
  | "right_size"
  | "closed"
  | "excluded"
  | "user_missing"
  | "open_request"
  | "no_direct"
  | "gone"
  | "unknown";

export const BLOCK_REASONS: Record<BlockReason, string> = {
  rule: "Not a per-user Microsoft 365 license finding. Fix it in Microsoft 365 or with the PowerShell script.",
  right_size:
    "Right-sizing is a license swap. Change it in Microsoft 365 or at renewal.",
  closed: "This finding is no longer open.",
  excluded: "The user matches a finding exclusion in Settings.",
  user_missing: "The user is no longer in the directory.",
  open_request: "The user is already in an open reclaim request.",
  no_direct:
    "Every license here comes through a group. Remove the user from the group in Microsoft Entra instead.",
  gone: "The user no longer holds these licenses. The next sync closes the finding.",
  unknown:
    "Microsoft did not say how these licenses are assigned in the last sync. Try again after the next sync.",
};

export type ReclaimCandidate = {
  graphUserId: string;
  upn: string;
  displayName: string | null;
  /** The finding the request is filed under (the most valuable one). */
  findingId: string;
  findingIds: string[];
  licenses: LicenseCheck[];
  /** The direct licenses the request will remove. */
  reclaimable: PlannedLicense[];
  monthlyCents: number;
  blocked: BlockReason | null;
};

export type ReclaimPlan = {
  candidates: ReclaimCandidate[];
  /** Selected findings that cannot become a request at all, with why. */
  rejected: { findingId: string; reason: BlockReason }[];
};

/**
 * How a license is assigned. assignedVia lists every path (null = direct);
 * older rows only carry assignedByGroup. A license that also comes through a
 * group keeps its seat after the direct assignment is removed, so it is not
 * reclaimable either.
 */
export function licenseState(license: UserLicense | undefined): {
  state: LicenseState;
  groups: string[];
} {
  if (!license) return { state: "gone", groups: [] };
  if (license.pathUnknown) return { state: "unknown", groups: [] };
  const paths = license.assignedVia ?? [license.assignedByGroup];
  const groups = paths.filter((p): p is string => typeof p === "string");
  return { state: groups.length > 0 ? "group" : "direct", groups };
}

export function assignmentCheck(
  license: UserLicense | undefined,
  kinds?: ReadonlyMap<string, GroupKind>,
) {
  const assignment = licenseState(license);
  return {
    ...assignment,
    groupKinds: assignment.groups.map((groupId) => ({
      groupId,
      kind: kinds?.get(groupId.toLowerCase()) ?? ("unknown" as const),
    })),
    directAndGroup:
      assignment.state === "group" &&
      Boolean(license?.assignedVia?.includes(null)),
  };
}

/**
 * Turns selected findings into per-user reclaim candidates against the
 * current directory. Pure: the caller loads findings, users, exclusions and
 * users already in an open request. Licenses and prices come from the
 * finding; the assignment path from the latest sync. Execution re-checks
 * each user live in Microsoft before removing anything.
 */
export function planReclaim(input: {
  findings: readonly ReclaimFinding[];
  users: ReadonlyMap<string, ReclaimUser>;
  excluded: (user: { upn: string; displayName: string | null }) => boolean;
  openUsers: ReadonlySet<string>;
  skuName: (skuId: string) => string;
  skuIds?: ReadonlySet<string>;
  groupKinds?: ReadonlyMap<string, GroupKind>;
}): ReclaimPlan {
  const rejected: ReclaimPlan["rejected"] = [];
  const byUser = new Map<string, ReclaimFinding[]>();
  for (const f of input.findings) {
    if (f.rule === "right_size") {
      rejected.push({ findingId: f.id, reason: "right_size" });
      continue;
    }
    if (!RECLAIM_RULES.includes(f.rule) || !f.graphUserId) {
      rejected.push({ findingId: f.id, reason: "rule" });
      continue;
    }
    if (!isOpenReclaimFinding(f.status)) {
      rejected.push({ findingId: f.id, reason: "closed" });
      continue;
    }
    const list = byUser.get(f.graphUserId) ?? [];
    list.push(f);
    byUser.set(f.graphUserId, list);
  }

  const candidates: ReclaimCandidate[] = [];
  for (const [graphUserId, list] of byUser) {
    const user = input.users.get(graphUserId);
    const primary = [...list].sort(
      (a, b) => b.monthlyImpactCents - a.monthlyImpactCents,
    )[0]!;
    const base = {
      graphUserId,
      upn:
        user?.upn ??
        (typeof primary.detail.upn === "string" ? primary.detail.upn : ""),
      displayName:
        user?.displayName ??
        (typeof primary.detail.displayName === "string"
          ? primary.detail.displayName
          : null),
      findingId: primary.id,
      findingIds: list.map((f) => f.id),
    };
    // Every license any selected finding of this user asks to remove, with
    // the finding that prices it highest.
    const wanted = new Map<
      string,
      { cents: number; findingId: string; rule: WasteRuleId }
    >();
    for (const f of list)
      for (const [skuId, cents] of findingLicenses(f)) {
        if (input.skuIds && !input.skuIds.has(skuId.toLowerCase())) continue;
        const seen = wanted.get(skuId);
        if (!seen || cents > seen.cents)
          wanted.set(skuId, { cents, findingId: f.id, rule: f.rule });
      }
    // Older stored rows can list a SKU twice; merge them the way the sync
    // does, so a group path is never lost to the order of the entries.
    const held = new Map(
      uniqueLicenses(user?.licenses ?? []).map((l) => [l.skuId, l]),
    );
    const licenses: LicenseCheck[] = [...wanted].map(([skuId, w]) => ({
      skuId,
      name: input.skuName(skuId),
      monthlyCents: w.cents,
      findingId: w.findingId,
      rule: w.rule,
      ...assignmentCheck(held.get(skuId), input.groupKinds),
    }));
    const reclaimable = licenses
      .filter((l) => l.state === "direct")
      .map(({ skuId, name, monthlyCents, findingId, rule }) => ({
        skuId,
        name,
        monthlyCents,
        findingId,
        rule,
      }));
    const blocked: BlockReason | null = !user
      ? "user_missing"
      : input.excluded(user)
        ? "excluded"
        : input.openUsers.has(graphUserId)
          ? "open_request"
          : reclaimable.length > 0
            ? null
            : licenses.every((l) => l.state === "gone")
              ? "gone"
              : // Unknown first: a sync can make it reclaimable, a group
                // assignment cannot.
                licenses.some((l) => l.state === "unknown")
                ? "unknown"
                : licenses.some((l) => l.state === "group")
                  ? "no_direct"
                  : "gone";
    candidates.push({
      ...base,
      licenses,
      reclaimable: blocked ? [] : reclaimable,
      monthlyCents: blocked
        ? 0
        : reclaimable.reduce((sum, l) => sum + l.monthlyCents, 0),
      blocked,
    });
  }
  candidates.sort(
    (a, b) =>
      Number(a.blocked !== null) - Number(b.blocked !== null) ||
      b.monthlyCents - a.monthlyCents ||
      a.upn.localeCompare(b.upn),
  );
  return { candidates, rejected };
}

/** The licenses a request would remove, counted by name, for the confirm step. */
export const planLicenseCounts = (plan: ReclaimPlan) => {
  const counts = new Map<string, number>();
  for (const c of plan.candidates)
    if (c.blocked === null)
      for (const l of c.reclaimable)
        counts.set(l.name, (counts.get(l.name) ?? 0) + 1);
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
};

export const planTotals = (plan: ReclaimPlan) => {
  const ready = plan.candidates.filter((c) => c.blocked === null);
  return {
    users: ready.length,
    seats: ready.reduce((n, c) => n + c.reclaimable.length, 0),
    monthlyCents: ready.reduce((n, c) => n + c.monthlyCents, 0),
  };
};
