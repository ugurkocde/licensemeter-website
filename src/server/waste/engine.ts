import { exclusionMatcher } from "~/lib/findingExclusions";
import {
  isKnownFreeSku,
  SERVICE_PLAN_NAMES,
  skuDisplayName,
} from "~/server/graph/skuCatalog";
import type {
  ActivitySignal,
  AggregateUsage,
  UserLicense,
  WasteRuleId,
} from "~/server/types";
import { OVERLAP_MAP, suiteCoversSku } from "./overlap";

/** Detection thresholds (days). */
export const INACTIVE_DAYS = 90;
export const NEVER_ACTIVE_MIN_AGE_DAYS = 30;
export const COPILOT_INACTIVE_DAYS = 60;

export const COPILOT_SKU_ID = "639dec6b-bb19-468b-871c-c5c441c4b0cb";
export const COPILOT_BUSINESS_SKU_ID = "a69133fb-7e57-40ce-9a69-6c8551bb7854";
export const COPILOT_SKU_IDS: ReadonlySet<string> = new Set([
  COPILOT_SKU_ID,
  COPILOT_BUSINESS_SKU_ID,
]);
export const isCopilotSku = (skuId: string) => COPILOT_SKU_IDS.has(skuId);

export type WasteUser = {
  graphId: string;
  upn: string;
  displayName: string | null;
  accountEnabled: boolean;
  userType: string | null;
  createdDateTime: Date | null;
  /** Best per-user activity signal (sign-ins and/or workload reports); null = never observed. */
  lastActivity: Date | null;
  /** Last Copilot activity when per-user copilot data could be joined. */
  copilotLastActivity: Date | null;
  licenses: UserLicense[];
};

export type WasteSku = {
  skuId: string;
  skuPartNumber: string;
  prepaidEnabled: number;
  consumedUnits: number;
  /** Enabled trial seats included in prepaidEnabled; they cost nothing. */
  trialUnits?: number;
};

export type WasteInput = {
  users: WasteUser[];
  skus: WasteSku[];
  /** skuId -> monthly price in cents. */
  prices: Record<string, number>;
  now: Date;
  /**
   * "full": per-user activity is reliable (Entra P1 sign-ins and/or joinable usage reports).
   * "none": no per-user activity signal (no P1 and concealed reports); per-user
   * inactivity rules are skipped and an aggregate finding is emitted instead.
   * "unknown": the usage report was unavailable, so eligible inactivity findings carry forward.
   */
  activitySignal: ActivitySignal;
  previousInactivity?: ReadonlyMap<string, WasteFinding>;
  /** Records the per-user activity decisions that the engine reached. */
  onActivityEvaluated?: (user: WasteUser, rule: WasteRuleId) => void;
  copilotSignal: "per-user" | "aggregate" | "none";
  usageAggregate?: AggregateUsage;
  copilotAggregate?: AggregateUsage;
  /** Per-workspace inactivity threshold in days; defaults to INACTIVE_DAYS. */
  inactiveDays?: number;
  /** Admin globs (upn or display name) for accounts kept out of per-user findings. */
  exclusions?: readonly string[];
};

export type WasteFinding = {
  dedupeKey: string;
  rule: WasteRuleId;
  graphUserId: string | null;
  skuId: string | null;
  title: string;
  detail: Record<string, unknown>;
  monthlyImpactCents: number;
};

const key = (
  rule: WasteRuleId,
  userId?: string | null,
  skuId?: string | null,
) => `${rule}|${userId ?? "-"}|${skuId ?? "-"}`;

/** Catalog-identified free, viral and capacity products carry no seat cost. */
export const isShelfwareExempt = (
  skuPartNumber: string,
  skuId?: string,
): boolean => isKnownFreeSku(skuId ?? null, skuPartNumber);

/** One billable license per SKU, including older rows with repeated paths. */
export const uniqueLicenses = (
  licenses: readonly UserLicense[],
): UserLicense[] => {
  const bySku = new Map<string, UserLicense>();
  for (const license of licenses) {
    const existing = bySku.get(license.skuId);
    const assignedVia = [
      ...new Set([
        ...(existing?.assignedVia ?? []),
        ...(license.assignedVia ?? [license.assignedByGroup]),
      ]),
    ];
    const disabledPlans = existing
      ? existing.disabledPlans.filter((plan) =>
          license.disabledPlans.includes(plan),
        )
      : license.disabledPlans;
    bySku.set(license.skuId, {
      ...license,
      assignedByGroup: assignedVia.includes(null)
        ? null
        : (assignedVia[0] ?? null),
      assignedVia,
      disabledPlans,
      state: existing?.state === "Active" ? existing.state : license.state,
      ...(existing?.pathUnknown || license.pathUnknown
        ? { pathUnknown: true as const }
        : {}),
    });
  }
  return [...bySku.values()];
};

type SeatCounts = {
  prepaidEnabled: number;
  consumedUnits: number;
  trialUnits?: number;
};

/** Paid seats: prepaid (enabled) seats minus the enabled trial seats among them. */
export const paidSeatsOf = (s: Omit<SeatCounts, "consumedUnits">): number =>
  Math.max(0, s.prepaidEnabled - (s.trialUnits ?? 0));

/** Paid seats nobody is assigned to (over-assigned SKUs clamp to 0). */
export const idleSeatsOf = (s: SeatCounts): number =>
  Math.max(0, paidSeatsOf(s) - s.consumedUnits);

/**
 * Assigned seats that cost money. Without trial seats this is the consumed
 * count exactly as Microsoft reports it, over-assignment included. With trial
 * seats only the paid seats can be billed: min(consumed, paid), so a SKU that
 * is fully on trial never has spend, however many users hold it.
 */
export const spendSeatsOf = (s: SeatCounts): number =>
  (s.trialUnits ?? 0) > 0
    ? Math.min(s.consumedUnits, paidSeatsOf(s))
    : s.consumedUnits;

type InventorySeatCounts = SeatCounts & {
  skuPartNumber: string;
  skuId?: string;
};

/**
 * Seats included in monthly spend, including paid seats without an assignment.
 * Free and capacity SKUs are excluded, as in the license inventory.
 */
export const billedSeatsOf = (s: InventorySeatCounts): number =>
  isShelfwareExempt(s.skuPartNumber, s.skuId)
    ? 0
    : Math.max(paidSeatsOf(s), spendSeatsOf(s));

/** Monthly spend in cents across the billable inventory. */
export const monthlyBilledSpendOf = (
  skus: readonly (InventorySeatCounts & { skuId: string })[],
  priceOf: (skuId: string) => number,
): number =>
  skus.reduce((sum, s) => sum + billedSeatsOf(s) * priceOf(s.skuId), 0);

/** Spread the billed assignment budget over all observed assignments. */
export const assignmentPrices = (
  skus: readonly (SeatCounts & { skuId: string; skuPartNumber?: string })[],
  prices: Record<string, number>,
  observed = new Map<string, number>(),
): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const s of skus) {
    const assignments = Math.max(s.consumedUnits, observed.get(s.skuId) ?? 0);
    const paid = paidSeatsOf(s);
    const billableAssigned = paid - idleSeatsOf(s);
    out[s.skuId] =
      assignments > 0 && !isKnownFreeSku(s.skuId, s.skuPartNumber)
        ? Math.floor(
            (Math.max(0, prices[s.skuId] ?? 0) * billableAssigned) /
              assignments,
          )
        : 0;
  }
  return out;
};

/**
 * One user's licenses priced exactly as the findings price them: the
 * assignment price per license and their sum. `onTrialSku` marks licenses
 * of SKUs that have trial seats.
 */
export const userLicensePricing = (
  licenses: readonly { skuId: string }[],
  skus: readonly (SeatCounts & { skuId: string })[],
  prices: Record<string, number>,
): {
  rows: { skuId: string; monthlyPriceCents: number; onTrialSku: boolean }[];
  totalCents: number;
} => {
  const assigned = assignmentPrices(skus, prices);
  const trialSkus = new Set(
    skus.filter((s) => (s.trialUnits ?? 0) > 0).map((s) => s.skuId),
  );
  const rows = [...new Set(licenses.map((l) => l.skuId))].map((skuId) => ({
    skuId,
    monthlyPriceCents: assigned[skuId] ?? 0,
    onTrialSku: trialSkus.has(skuId),
  }));
  return {
    rows,
    totalCents: rows.reduce((sum, r) => sum + r.monthlyPriceCents, 0),
  };
};

/**
 * Microsoft SKUs with paid seats (assigned or not) but no price, excluding
 * known-free, capacity and fully trial SKUs: waste on them is priced at 0
 * and therefore understated until someone enters a price.
 */
export const unpricedSkuCount = (
  skus: readonly (SeatCounts & { skuId: string; skuPartNumber: string })[],
  priceCents: (skuId: string) => number,
): number =>
  skus.filter(
    (s) =>
      paidSeatsOf(s) > 0 &&
      !isShelfwareExempt(s.skuPartNumber, s.skuId) &&
      priceCents(s.skuId) <= 0,
  ).length;

/**
 * Purchased seats for reporting: prepaid (enabled) seats summed only over SKUs
 * that represent a real purchase. Excludes the same free/viral/capacity SKUs as
 * the shelfware rule, so Microsoft's sentinel allotments (e.g. WINDOWS_STORE's
 * 1,000,000 prepaid units) never inflate the purchased seat count. Trial seats
 * are not purchases either.
 */
export const purchasedSeatsOf = (
  skus: readonly {
    skuPartNumber: string;
    skuId?: string;
    prepaidEnabled: number;
    trialUnits?: number;
  }[],
): number =>
  skus.reduce(
    (sum, s) =>
      isShelfwareExempt(s.skuPartNumber, s.skuId) ? sum : sum + paidSeatsOf(s),
    0,
  );

/** Assigned seats on the same SKUs included in the purchased seat total. */
export const assignedSeatsOf = (skus: readonly InventorySeatCounts[]): number =>
  skus.reduce(
    (sum, s) =>
      isShelfwareExempt(s.skuPartNumber, s.skuId) ? sum : sum + s.consumedUnits,
    0,
  );

const daysBetween = (from: Date, to: Date): number =>
  Math.floor((to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000));

const licenseCost = (licenses: UserLicense[], prices: Record<string, number>) =>
  licenses.reduce((sum, l) => sum + (prices[l.skuId] ?? 0), 0);

const licenseDetail = (
  licenses: UserLicense[],
  prices: Record<string, number>,
) =>
  licenses.map((l) => ({
    skuId: l.skuId,
    name: skuDisplayName(l.skuId),
    monthlyPriceCents: prices[l.skuId] ?? 0,
    assignedByGroup: l.assignedByGroup,
    assignedVia: l.assignedVia,
    pathUnknown: l.pathUnknown === true,
  }));

const userDetail = (u: WasteUser, prices: Record<string, number>) => ({
  upn: u.upn,
  displayName: u.displayName,
  lastActivity: u.lastActivity?.toISOString() ?? null,
  licenses: licenseDetail(u.licenses, prices),
});

/** Pure rule evaluation over a tenant snapshot. Persistence and diffing live in the sync layer. */
export const analyzeWaste = (input: WasteInput): WasteFinding[] => {
  const { skus, now } = input;
  const users = [
    ...new Map(input.users.map((u) => [u.graphId, u])).values(),
  ].map((u) => ({ ...u, licenses: uniqueLicenses(u.licenses) }));
  const observed = new Map<string, number>();
  for (const user of users) {
    for (const { skuId } of user.licenses) {
      observed.set(skuId, (observed.get(skuId) ?? 0) + 1);
    }
  }
  /** Full unit price of an idle purchased seat. */
  const listPrices = input.prices;
  /** Per-assignment prices: what one user's license costs (every user rule). */
  const prices = assignmentPrices(skus, listPrices, observed);
  const inactiveThreshold = input.inactiveDays ?? INACTIVE_DAYS;
  const findings: WasteFinding[] = [];
  let copilotSeatsCoveredByUserFindings = 0;
  /** SKU -> enabled users with disabled service plans, and users per plan. */
  const planDisables = new Map<
    string,
    { users: number; byPlan: Map<string, number> }
  >();
  const partNumberOf = new Map(skus.map((s) => [s.skuId, s.skuPartNumber]));
  const isExcluded = exclusionMatcher(input.exclusions ?? []);
  let hasInactivityEligibleUser = false;

  for (const u of users) {
    if (u.licenses.length === 0) continue;
    // Admin-excluded accounts (service, room, shared mailboxes) get no
    // per-user findings; any open ones resolve on this run.
    if (isExcluded(u)) continue;
    // Only known-free licenses (e.g. Teams resource accounts on the free
    // Phone Resource Account SKU): nothing to reclaim. An unknown-priced
    // license still counts, since its price may simply not be entered yet.
    // Guests are treated the same: a guest holding only free licenses
    // costs nothing and is not a licensed-guest finding.
    if (
      u.licenses.every((l) =>
        isKnownFreeSku(l.skuId, partNumberOf.get(l.skuId)),
      )
    ) {
      continue;
    }
    const copilotLicenses = u.licenses.filter((l) => isCopilotSku(l.skuId));
    const hasCopilot = copilotLicenses.length > 0;

    // Rule 1: disabled account still holding licenses (offboarding leak).
    if (!u.accountEnabled) {
      if (hasCopilot) copilotSeatsCoveredByUserFindings++;
      findings.push({
        dedupeKey: key("disabled_account_with_license", u.graphId),
        rule: "disabled_account_with_license",
        graphUserId: u.graphId,
        skuId: null,
        title: `Disabled account still licensed: ${u.displayName ?? u.upn}`,
        detail: userDetail(u, prices),
        monthlyImpactCents: licenseCost(u.licenses, prices),
      });
      continue; // avoid double-flagging the same seat via inactivity rules
    }

    // Rule 6: licensed guest account.
    if (u.userType === "Guest") {
      if (hasCopilot) copilotSeatsCoveredByUserFindings++;
      findings.push({
        dedupeKey: key("licensed_guest", u.graphId),
        rule: "licensed_guest",
        graphUserId: u.graphId,
        skuId: null,
        title: `Licensed guest account: ${u.displayName ?? u.upn}`,
        detail: userDetail(u, prices),
        monthlyImpactCents: licenseCost(u.licenses, prices),
      });
      continue;
    }

    hasInactivityEligibleUser = true;
    const neverActiveKey = key("never_active", u.graphId);
    const inactiveKey = key("inactive_90d", u.graphId);
    const ageDays = u.createdDateTime
      ? daysBetween(u.createdDateTime, now)
      : Infinity;
    const inactiveDays = u.lastActivity
      ? daysBetween(u.lastActivity, now)
      : null;
    const fullActivity = input.activitySignal === "full";
    if (fullActivity) {
      input.onActivityEvaluated?.(u, "never_active");
      input.onActivityEvaluated?.(u, "inactive_90d");
    }
    const carryInactivity = input.activitySignal === "unknown";
    const previousInactive = carryInactivity
      ? input.previousInactivity?.get(inactiveKey)
      : undefined;
    const neverActive =
      (fullActivity &&
        u.lastActivity === null &&
        ageDays >= NEVER_ACTIVE_MIN_AGE_DAYS) ||
      (carryInactivity && input.previousInactivity?.has(neverActiveKey));
    const inactive =
      (fullActivity &&
        inactiveDays !== null &&
        inactiveDays > inactiveThreshold) ||
      previousInactive !== undefined;

    // With partial coverage, refresh the current account and license details
    // for established findings without re-evaluating their eligibility by age.
    if (neverActive || inactive) {
      if (hasCopilot) copilotSeatsCoveredByUserFindings++;
      const monthlyImpactCents = licenseCost(u.licenses, prices);
      if (neverActive) {
        findings.push({
          dedupeKey: neverActiveKey,
          rule: "never_active",
          graphUserId: u.graphId,
          skuId: null,
          title: `Licensed but never active: ${u.displayName ?? u.upn}`,
          detail: { ...userDetail(u, prices), accountAgeDays: ageDays },
          monthlyImpactCents,
        });
      }
      if (inactive) {
        const previousDays = previousInactive?.detail.inactiveDays;
        const days =
          inactiveDays ??
          (typeof previousDays === "number" ? previousDays : null);
        findings.push({
          dedupeKey: inactiveKey,
          rule: "inactive_90d",
          graphUserId: u.graphId,
          skuId: null,
          title:
            days === null
              ? `Inactive licensed user: ${u.displayName ?? u.upn}`
              : `No activity for ${days} days: ${u.displayName ?? u.upn}`,
          detail: {
            ...userDetail(u, prices),
            inactiveDays: days,
            inactiveThresholdDays: inactiveThreshold,
          },
          monthlyImpactCents,
        });
      }
      continue;
    }

    // Rule 7: suite + standalone double-pay (active users only; inactivity
    // rules above already price the full license set for flagged users).
    const heldLicenses = new Map(
      u.licenses.map((l) => [l.skuId.toLowerCase(), l]),
    );
    const redundantIds = new Set<string>();
    const pairs: { suite: string; redundant: string }[] = [];
    for (const suite of u.licenses) {
      const suiteId = suite.skuId.toLowerCase();
      for (const dup of OVERLAP_MAP[suiteId] ?? []) {
        const standalone = heldLicenses.get(dup);
        if (
          standalone &&
          !redundantIds.has(dup) &&
          suiteCoversSku(
            suiteId,
            suite.disabledPlans,
            dup,
            standalone.disabledPlans,
          )
        ) {
          redundantIds.add(dup);
          pairs.push({
            suite: skuDisplayName(suiteId),
            redundant: skuDisplayName(dup),
          });
        }
      }
    }
    if (redundantIds.size > 0) {
      findings.push({
        dedupeKey: key("overlapping_licenses", u.graphId),
        rule: "overlapping_licenses",
        graphUserId: u.graphId,
        skuId: null,
        title: `Overlapping licenses: ${u.displayName ?? u.upn}`,
        detail: {
          upn: u.upn,
          displayName: u.displayName,
          pairs,
          redundantSkuIds: [...redundantIds],
          licenses: licenseDetail(
            u.licenses.filter((l) => redundantIds.has(l.skuId.toLowerCase())),
            prices,
          ),
        },
        monthlyImpactCents: [...redundantIds].reduce(
          (sum, id) => sum + (prices[id] ?? 0),
          0,
        ),
      });
    }

    // Tally for rule 8 (service plans disabled on paid suites).
    for (const l of u.licenses) {
      if (l.disabledPlans.length > 0 && OVERLAP_MAP[l.skuId]) {
        const tally = planDisables.get(l.skuId) ?? {
          users: 0,
          byPlan: new Map<string, number>(),
        };
        tally.users++;
        for (const plan of new Set(l.disabledPlans)) {
          tally.byPlan.set(plan, (tally.byPlan.get(plan) ?? 0) + 1);
        }
        planDisables.set(l.skuId, tally);
      }
    }

    // Rule 5: Copilot seat without Copilot usage (per-user signal available).
    if (input.copilotSignal === "per-user" && hasCopilot) {
      input.onActivityEvaluated?.(u, "copilot_unused");
      const idle =
        u.copilotLastActivity === null ||
        daysBetween(u.copilotLastActivity, now) > COPILOT_INACTIVE_DAYS;
      if (idle) {
        for (const license of copilotLicenses) {
          const { skuId } = license;
          findings.push({
            dedupeKey: key("copilot_unused", u.graphId, skuId),
            rule: "copilot_unused",
            graphUserId: u.graphId,
            skuId,
            title: `Copilot seat unused: ${u.displayName ?? u.upn}`,
            detail: {
              upn: u.upn,
              displayName: u.displayName,
              copilotLastActivity: u.copilotLastActivity?.toISOString() ?? null,
              licenses: licenseDetail([license], prices),
            },
            monthlyImpactCents: prices[skuId] ?? 0,
          });
        }
      }
    }
  }

  // Rule 4: shelfware, paid seats nobody is assigned to. Trial seats are
  // not paid, so a SKU that is fully on trial never yields a finding.
  for (const sku of skus) {
    if (isShelfwareExempt(sku.skuPartNumber, sku.skuId)) continue;
    const unassigned = idleSeatsOf(sku);
    if (unassigned > 0) {
      findings.push({
        dedupeKey: key("shelfware", null, sku.skuId),
        rule: "shelfware",
        graphUserId: null,
        skuId: sku.skuId,
        title: `Unassigned paid seats: ${skuDisplayName(sku.skuId, sku.skuPartNumber)} (${unassigned})`,
        detail: {
          skuId: sku.skuId,
          skuPartNumber: sku.skuPartNumber,
          purchased: paidSeatsOf(sku),
          prepaidEnabled: sku.prepaidEnabled,
          trialUnits: sku.trialUnits ?? 0,
          unitPriceCents: Math.max(0, listPrices[sku.skuId] ?? 0),
          ...(sku.trialUnits ? { trialSeats: sku.trialUnits } : {}),
          assigned: sku.consumedUnits,
          unassigned,
        },
        monthlyImpactCents:
          unassigned * Math.max(0, listPrices[sku.skuId] ?? 0),
      });
    }
  }

  // Rule 8: paid suites where users have service plans switched off.
  // Informational (plan fractions cannot be priced), hints at downgrades by
  // naming the plans switched off for the most users.
  for (const [skuId, { users: count, byPlan }] of planDisables) {
    const topPlans = [...byPlan.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 3)
      .map(([planId, users]) => ({
        planId,
        name: SERVICE_PLAN_NAMES[planId] ?? planId,
        users,
      }));
    const planNames = topPlans.map((p) => p.name).join(", ");
    findings.push({
      dedupeKey: key("service_plans_disabled", "aggregate", skuId),
      rule: "service_plans_disabled",
      graphUserId: null,
      skuId,
      title: `${count} users have service plans disabled on ${skuDisplayName(skuId)} (most often ${planNames})`,
      detail: {
        aggregate: true,
        skuId,
        usersWithDisabledPlans: count,
        topDisabledPlans: topPlans,
        hint: `If these users do not need ${planNames}, a smaller SKU may fit them.`,
      },
      monthlyImpactCents: 0,
    });
  }

  // Aggregate fallbacks when identities are concealed / no per-user signal exists.
  if (input.copilotSignal === "aggregate" && input.copilotAggregate) {
    const { inactiveCount, totalCount } = input.copilotAggregate;
    if (inactiveCount > 0) {
      let totalAssigned = 0;
      let mostAssigned = 0;
      let skuId: string = COPILOT_SKU_ID;
      let lowestAssignedPrice: number | undefined;
      for (const id of COPILOT_SKU_IDS) {
        const consumed =
          skus.find((sku) => sku.skuId === id)?.consumedUnits ?? 0;
        const assigned = Math.max(consumed, observed.get(id) ?? 0);
        totalAssigned += assigned;
        if (assigned > mostAssigned) {
          mostAssigned = assigned;
          skuId = id;
        }
        // The anonymous report cannot identify the idle SKU, so use the lowest
        // price among SKUs with assigned seats.
        if (assigned > 0) {
          const price = prices[id] ?? 0;
          lowestAssignedPrice = Math.min(lowestAssignedPrice ?? price, price);
        }
      }
      const remaining = Math.max(
        0,
        totalAssigned - copilotSeatsCoveredByUserFindings,
      );
      // Concealment prevents identifying the overlap. Price only the seats
      // that cannot already be covered by directory-based user findings,
      // bounded by the remaining assigned Copilot seats.
      const pricedInactiveCount = Math.min(
        remaining,
        Math.max(0, inactiveCount - copilotSeatsCoveredByUserFindings),
      );
      findings.push({
        dedupeKey: key("copilot_unused", "aggregate", skuId),
        rule: "copilot_unused",
        graphUserId: null,
        skuId,
        title: `${inactiveCount} of ${totalCount} Copilot seats show no usage`,
        detail: {
          aggregate: true,
          inactiveCount,
          totalCount,
          ...(pricedInactiveCount < inactiveCount && { pricedInactiveCount }),
        },
        monthlyImpactCents:
          pricedInactiveCount * (lowestAssignedPrice ?? prices[skuId] ?? 0),
      });
    }
  }

  const aggregateInactivityKey = key("inactive_90d", "aggregate", null);
  if (input.activitySignal === "unknown" && hasInactivityEligibleUser) {
    const previousAggregate = input.previousInactivity?.get(
      aggregateInactivityKey,
    );
    // Concealed rows cannot be matched to current users to refresh the counts.
    if (previousAggregate?.detail.aggregate === true)
      findings.push(previousAggregate);
  } else if (input.activitySignal === "none" && input.usageAggregate) {
    const { inactiveCount, totalCount } = input.usageAggregate;
    if (inactiveCount > 0) {
      findings.push({
        dedupeKey: aggregateInactivityKey,
        rule: "inactive_90d",
        graphUserId: null,
        skuId: null,
        title: `${inactiveCount} of ${totalCount} users show no activity in 90 days (identities concealed)`,
        detail: {
          aggregate: true,
          inactiveCount,
          totalCount,
          hint: "Enable identifiable report names in Microsoft 365 admin center (Org settings > Reports) or assign Entra ID P1 to get per-user findings.",
        },
        monthlyImpactCents: 0,
      });
    }
  }

  return findings;
};
