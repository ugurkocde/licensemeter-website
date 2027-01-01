import { exclusionMatcher } from "~/lib/findingExclusions";
import {
  isKnownFreeSku,
  SERVICE_PLAN_NAMES,
  skuDefaultPriceCents,
  skuDisplayName,
} from "~/server/graph/skuCatalog";
import type {
  ActivitySignal,
  AggregateUsage,
  RightSizeCapabilityGroup,
  UsageProfile,
  UserLicense,
  WasteRuleId,
} from "~/server/types";
import { OVERLAP_MAP, suiteCoversSku } from "./overlap";
import {
  downgradePathsFrom,
  isUnreportedMailboxType,
  isUserMailboxType,
  lostCapabilitiesForPath,
  MAILBOX_HEADROOM_BYTES,
  RIGHT_SIZE_CAPABILITY_GROUPS,
  USAGE_MIN_ACCOUNT_AGE_DAYS,
  USAGE_PROFILE_MAX_AGE_DAYS,
  type DowngradePath,
  type RightSizeTier,
} from "./rightSize";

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

// Activity coverage extends beyond the standalone seats we can price. Use
// Microsoft's licensing reference for stored rows and clients without plans.
const COPILOT_ACTIVITY_SKUS = new Set([
  ...COPILOT_SKU_IDS,
  "ad9c22b3-52d7-4e7e-973c-88121ea96436", // Microsoft_365_Copilot_EDU
  "15f2e9fc-b782-4f73-bf51-81d8b7fff6f4", // Microsoft_Copilot_for_Sales
  "9a18296a-025f-4e37-9ffa-30bf8d1ce775", // MICROSOFT_365_E7
  "a809996b-059e-42e2-9866-db24b99a9782", // M365_Copilot
]);
const COPILOT_PART_NUMBERS = new Set([
  "MICROSOFT_365_COPILOT",
  "MICROSOFT_365_COPILOT_BUSINESS",
  "MICROSOFT_365_COPILOT_FOR_BUSINESS",
  "MICROSOFT_365_COPILOT_EDU",
  "MICROSOFT_COPILOT_FOR_SALES",
  "MICROSOFT_365_E7",
  "SPE_E7",
  "M365_COPILOT",
]);
export const isCopilotActivitySku = (skuId: string, partNumber?: string) =>
  COPILOT_ACTIVITY_SKUS.has(skuId.toLowerCase()) ||
  COPILOT_PART_NUMBERS.has(partNumber?.trim().toUpperCase() ?? "");

export type WasteUser = {
  graphId: string;
  upn: string;
  displayName: string | null;
  accountEnabled: boolean;
  userType: string | null;
  createdDateTime: Date | null;
  /** Best per-user activity signal (sign-ins, workload and app reports); null = never observed. */
  lastActivity: Date | null;
  /** A missing CSV row cannot establish inactivity or absence of usage. */
  csvUsageMissing?: boolean;
  /** Synced from on-premises AD: absence of cloud activity is weaker evidence. */
  onPremisesSynced?: boolean;
  /** ISO date of the last on-premises sign-in, when an admin imported it. */
  onPremisesLastLogon?: string;
  /** Last Copilot activity when per-user copilot data could be joined. */
  copilotLastActivity: Date | null;
  copilotInAppLastActivity?: Date | null;
  copilotChatLastActivity?: Date | null;
  hasCopilotPerAppSignal?: boolean;
  /** Per-user activations, desktop app usage and mailbox signals for right-sizing. */
  usageProfile?: UsageProfile | null;
  licenses: UserLicense[];
};

export type WasteSku = {
  skuId: string;
  skuPartNumber: string;
  prepaidEnabled: number;
  consumedUnits: number;
  /** Enabled trial seats included in prepaidEnabled; they cost nothing. */
  trialUnits?: number;
  /** Next renewal or term date of the SKU when known. */
  nextLifecycleAt?: Date | null;
};

export type WasteInput = {
  users: WasteUser[];
  skus: WasteSku[];
  /** skuId -> monthly price in cents. */
  prices: Record<string, number>;
  /** skuId -> price source from price_book ("custom" or "default"). */
  priceSources?: Readonly<Record<string, "custom" | "default">>;
  /** EUR catalog multiplier in parts per million for unowned target SKUs. */
  currencyRatePpm?: number;
  now: Date;
  /**
   * "full": per-user activity is reliable (Entra P1 sign-ins and/or joinable usage reports).
   * "none": no per-user activity signal (no P1 and concealed reports); per-user
   * inactivity rules are skipped and an aggregate finding is emitted instead.
   * "unknown": the usage report was unavailable, so eligible inactivity findings carry forward.
   */
  activitySignal: ActivitySignal;
  previousInactivity?: ReadonlyMap<string, WasteFinding>;
  /** Per-report availability for right-sizing on this run. */
  rightSizeReportAvailability?: {
    activations: boolean;
    appUsage: boolean;
    mailbox: boolean;
  };
  previousRightSize?: ReadonlyMap<string, WasteFinding>;
  /** Capability groups the admin stated the organization does not use (E5 -> E3). */
  rightSizeUnusedFeatures?: readonly RightSizeCapabilityGroup[];
  /** Records the per-user activity decisions that the engine reached. */
  onActivityEvaluated?: (user: WasteUser, rule: WasteRuleId) => void;
  copilotSignal: "per-user" | "aggregate" | "none";
  /** A missing Copilot report also limits absence-of-activity claims for its seat holders. */
  copilotReportUnavailable?: boolean;
  /** During a report outage, only these open findings can carry forward. */
  previousCopilot?: ReadonlyMap<string, WasteFinding>;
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

// Microsoft reports concealed Copilot usage once for the whole workspace.
// The most common assigned SKU describes that finding and can change.
export const COPILOT_AGGREGATE_KEY = key("copilot_unused", "aggregate");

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
    const assignmentUpdatedAt =
      existing?.assignmentUpdatedAt &&
      (!license.assignmentUpdatedAt ||
        Date.parse(existing.assignmentUpdatedAt) >
          Date.parse(license.assignmentUpdatedAt))
        ? existing.assignmentUpdatedAt
        : license.assignmentUpdatedAt;
    bySku.set(license.skuId, {
      ...license,
      assignedByGroup: assignedVia.includes(null)
        ? null
        : (assignedVia[0] ?? null),
      assignedVia,
      disabledPlans,
      state: existing?.state === "Active" ? existing.state : license.state,
      ...(assignmentUpdatedAt && { assignmentUpdatedAt }),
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

/** Names a SKU, using its synced part number when the catalog lacks it. */
type NameOfSku = (skuId: string) => string;

const licenseDetail = (
  licenses: UserLicense[],
  prices: Record<string, number>,
  nameOf: NameOfSku,
) =>
  licenses.map((l) => ({
    skuId: l.skuId,
    name: nameOf(l.skuId),
    monthlyPriceCents: prices[l.skuId] ?? 0,
    assignedByGroup: l.assignedByGroup,
    assignedVia: l.assignedVia,
    pathUnknown: l.pathUnknown === true,
  }));

const userDetail = (
  u: WasteUser,
  prices: Record<string, number>,
  nameOf: NameOfSku,
) => ({
  upn: u.upn,
  displayName: u.displayName,
  lastActivity: u.lastActivity?.toISOString() ?? null,
  licenses: licenseDetail(u.licenses, prices, nameOf),
});

const ON_PREMISES_HINT =
  "This account is synced from on-premises Active Directory. LicenseMeter cannot see sign-ins that only reach a domain controller. Import sign-in dates from Active Directory in Settings, or check lastLogonTimestamp and any on-premises use rights before you remove the license.";

/** Marks inactivity findings that on-premises use could disprove. */
const onPremisesDetail = (u: WasteUser) =>
  u.onPremisesSynced
    ? {
        onPremisesSynced: true,
        ...(u.onPremisesLastLogon
          ? { onPremisesLastLogon: u.onPremisesLastLogon }
          : { hint: ON_PREMISES_HINT }),
      }
    : {};

const formatGb = (bytes: number): string => {
  const gb = bytes / (1024 * 1024 * 1024);
  return gb < 0.1 ? "<0.1 GB" : `${gb.toFixed(1)} GB`;
};

const CAPABILITY_LABEL: Record<RightSizeCapabilityGroup, string> =
  Object.fromEntries(
    RIGHT_SIZE_CAPABILITY_GROUPS.map((g) => [g.key, g.label]),
  ) as Record<RightSizeCapabilityGroup, string>;

type RightSizeEvidence = { kind: string; text: string };

type PricedRightSize = {
  fromPriceCents: number;
  toPriceCents: number;
  fromPriceSource: "custom" | "default";
  toPriceSource: "custom" | "default" | "catalog";
  estimate: boolean;
  priceMissing: boolean;
  monthlyImpactCents: number;
  eligible: boolean;
};

/**
 * Price a right-size move from input.prices (unit prices from price_book, not
 * assignmentPrices). Target SKUs the tenant does not own fall back to the
 * static catalog list estimate without writing to price_book.
 */
const priceRightSize = (
  fromSkuId: string,
  toSkuId: string,
  partNumber: string | undefined,
  listPrices: Record<string, number>,
  priceSources: Readonly<Record<string, "custom" | "default">> | undefined,
  currencyRatePpm: number,
): PricedRightSize => {
  const fromPriceCents = Math.max(0, listPrices[fromSkuId] ?? 0);
  const fromPriceSource: "custom" | "default" =
    priceSources?.[fromSkuId] ?? "default";
  const hasTargetPrice =
    Object.hasOwn(listPrices, toSkuId) &&
    ((listPrices[toSkuId] ?? 0) > 0 || priceSources?.[toSkuId] === "custom");
  const toPriceCents = hasTargetPrice
    ? Math.max(0, listPrices[toSkuId] ?? 0)
    : skuDefaultPriceCents(toSkuId, currencyRatePpm);
  const toPriceSource: "custom" | "default" | "catalog" = hasTargetPrice
    ? (priceSources?.[toSkuId] ?? "default")
    : "catalog";
  const estimate = fromPriceSource !== "custom" || toPriceSource !== "custom";
  if (
    fromPriceCents === 0 &&
    fromPriceSource !== "custom" &&
    !isKnownFreeSku(fromSkuId, partNumber)
  ) {
    return {
      fromPriceCents: 0,
      toPriceCents,
      fromPriceSource,
      toPriceSource,
      estimate,
      priceMissing: true,
      monthlyImpactCents: 0,
      eligible: true,
    };
  }
  const saving = fromPriceCents - toPriceCents;
  if (saving <= 0) {
    return {
      fromPriceCents,
      toPriceCents,
      fromPriceSource,
      toPriceSource,
      estimate,
      priceMissing: false,
      monthlyImpactCents: 0,
      eligible: false,
    };
  }
  return {
    fromPriceCents,
    toPriceCents,
    fromPriceSource,
    toPriceSource,
    estimate,
    priceMissing: false,
    monthlyImpactCents: Math.max(0, saving),
    eligible: true,
  };
};

const isFreshObservation = (
  dateStr: string | null | undefined,
  now: Date,
  maxAgeDays = USAGE_PROFILE_MAX_AGE_DAYS,
): boolean => {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const observed = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(observed.getTime())) return false;
  return daysBetween(observed, now) <= maxAgeDays;
};

const activationsDateOf = (profile: UsageProfile): string | null =>
  profile.activationsObservedAt !== undefined
    ? profile.activationsObservedAt
    : profile.desktopActivations !== null
      ? profile.observedAt
      : null;

const appUsageDateOf = (profile: UsageProfile): string | null =>
  profile.appUsageObservedAt !== undefined
    ? profile.appUsageObservedAt
    : profile.desktopAppUse !== null || profile.appLastActivity !== null
      ? profile.observedAt
      : null;

const mailboxDateOf = (profile: UsageProfile): string | null =>
  profile.mailboxObservedAt !== undefined
    ? profile.mailboxObservedAt
    : profile.mailboxBytes !== null ||
        profile.hasArchive !== null ||
        profile.recipientType !== null
      ? profile.observedAt
      : null;

const earliestIsoDay = (
  ...dates: (string | null | undefined)[]
): string | null => {
  let min: string | null = null;
  for (const d of dates) {
    if (d && (!min || d < min)) min = d;
  }
  return min;
};

const hasCompatibleFreshMailbox = (
  profile: UsageProfile | null | undefined,
  now: Date,
):
  | { ok: true; recipientTypeUnreported: boolean; mailboxBytes: number }
  | { ok: false } => {
  if (!profile) return { ok: false };
  if (!isFreshObservation(mailboxDateOf(profile), now)) return { ok: false };
  if (
    profile.mailboxBytes === null ||
    profile.mailboxBytes >= MAILBOX_HEADROOM_BYTES
  ) {
    return { ok: false };
  }
  if (profile.hasArchive !== false) return { ok: false };
  const recipientTypeUnreported = isUnreportedMailboxType(
    profile.recipientType,
  );
  if (!recipientTypeUnreported && !isUserMailboxType(profile.recipientType)) {
    return { ok: false };
  }
  return {
    ok: true,
    recipientTypeUnreported,
    mailboxBytes: profile.mailboxBytes,
  };
};

const isUnbilledSourceAssignment = (
  fromSkuId: string,
  fromSku: WasteSku | undefined,
  listPrices: Record<string, number>,
  assignedPrices: Record<string, number>,
): boolean => {
  if (!fromSku) return false;
  if (paidSeatsOf(fromSku) === 0) return true;
  const listPrice = Math.max(0, listPrices[fromSkuId] ?? 0);
  return listPrice > 0 && (assignedPrices[fromSkuId] ?? 0) === 0;
};

const evaluateDowngradePath = (
  path: DowngradePath,
  disabledSet: ReadonlySet<string>,
  opts: {
    now: Date;
    usageAllowed: boolean;
    desktopReportsAvailable: boolean;
    mailboxAvailable: boolean;
    usageProfile: UsageProfile | null | undefined;
    statement: ReadonlySet<RightSizeCapabilityGroup>;
  },
): {
  tier: RightSizeTier;
  evidence: RightSizeEvidence[];
  evidenceObservedAt?: string;
} | null => {
  // Proven tier: every differentiating service plan is switched off on the assignment.
  // Paths whose target has a smaller mailbox (e.g. Office 365 E3 -> E1) also
  // require a fresh compatible mailbox profile (< 45 GB, no archive).
  if (
    path.tiers.includes("proven") &&
    path.differentiatingPlans.length > 0 &&
    path.differentiatingPlans.every((plan) => disabledSet.has(plan))
  ) {
    const count = path.differentiatingPlans.length;
    if (path.requiresMailboxCompatibility) {
      const mailbox = hasCompatibleFreshMailbox(opts.usageProfile, opts.now);
      if (opts.mailboxAvailable && mailbox.ok) {
        const evidence: RightSizeEvidence[] = [
          {
            kind: "disabled_plans",
            text: `All ${count} differentiating service ${count === 1 ? "plan is" : "plans are"} disabled on this assignment.`,
          },
          {
            kind: "mailbox",
            text: `${mailbox.recipientTypeUnreported ? "Mailbox" : "User mailbox"} uses ${formatGb(mailbox.mailboxBytes)} (under the 45 GB headroom) with no online archive.`,
          },
        ];
        if (mailbox.recipientTypeUnreported) {
          evidence.push({
            kind: "mailbox_type",
            text: "Mailbox type not reported by Microsoft.",
          });
        }
        return {
          tier: "proven",
          evidence,
          evidenceObservedAt:
            (opts.usageProfile && mailboxDateOf(opts.usageProfile)) ??
            undefined,
        };
      }
      // Unknown, stale, or incompatible mailbox cannot qualify as proven.
    } else {
      return {
        tier: "proven",
        evidence: [
          {
            kind: "disabled_plans",
            text: `All ${count} differentiating service ${count === 1 ? "plan is" : "plans are"} disabled on this assignment.`,
          },
        ],
      };
    }
  }

  if (!opts.usageAllowed || !path.tiers.includes("usage")) return null;

  if (path.usageKind === "desktop_apps") {
    const profile = opts.usageProfile;
    if (!opts.desktopReportsAvailable || !profile) return null;
    const actDate = activationsDateOf(profile);
    const appDate = appUsageDateOf(profile);
    const mbxDate = mailboxDateOf(profile);
    if (
      !isFreshObservation(actDate, opts.now) ||
      !isFreshObservation(appDate, opts.now) ||
      !isFreshObservation(mbxDate, opts.now)
    ) {
      return null;
    }
    if (profile.desktopActivations !== 0) return null;
    if (profile.desktopAppUse !== false) return null;
    const mailbox = hasCompatibleFreshMailbox(profile, opts.now);
    if (!mailbox.ok) return null;
    const evidence: RightSizeEvidence[] = [
      {
        kind: "activations",
        text: "0 desktop activations (Windows and Mac) for Microsoft 365 Apps.",
      },
      {
        kind: "app_usage",
        text: profile.appLastActivity
          ? `No desktop app use in the last 90 days (web or mobile activity last seen ${profile.appLastActivity}).`
          : "No desktop app use in the last 90 days.",
      },
      {
        kind: "mailbox",
        text: `${mailbox.recipientTypeUnreported ? "Mailbox" : "User mailbox"} uses ${formatGb(mailbox.mailboxBytes)} (under the 45 GB headroom) with no online archive.`,
      },
    ];
    if (mailbox.recipientTypeUnreported) {
      evidence.push({
        kind: "mailbox_type",
        text: "Mailbox type not reported by Microsoft.",
      });
    }
    return {
      tier: "usage",
      evidence,
      evidenceObservedAt:
        earliestIsoDay(actDate, appDate, mbxDate) ?? undefined,
    };
  }

  if (path.usageKind === "e5_capabilities") {
    const usedGroups = new Set<RightSizeCapabilityGroup>();
    let disabledCount = 0;
    for (const plan of path.differentiatingPlans) {
      if (disabledSet.has(plan)) {
        disabledCount++;
        continue;
      }
      const group = path.capabilityGroups[plan];
      if (!group || !opts.statement.has(group)) return null;
      usedGroups.add(group);
    }
    const evidence: RightSizeEvidence[] = [];
    if (usedGroups.size > 0) {
      const labels = [...usedGroups].map((g) => CAPABILITY_LABEL[g]);
      evidence.push({
        kind: "tenant_statement",
        text: `Organization statement marks ${labels.join(", ")} as unused.`,
      });
    }
    if (disabledCount > 0) {
      evidence.push({
        kind: "disabled_plans",
        text: `${disabledCount} of ${path.differentiatingPlans.length} differentiating service plans are disabled on this assignment.`,
      });
    }
    return { tier: "usage", evidence };
  }

  return null;
};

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
  const copilotUnavailable = input.copilotReportUnavailable === true;
  const findings: WasteFinding[] = [];
  let copilotSeatsCoveredByUserFindings = 0;
  /** SKU -> enabled users with disabled service plans, and users per plan. */
  const planDisables = new Map<
    string,
    { users: number; byPlan: Map<string, number> }
  >();
  const partNumberOf = new Map(skus.map((s) => [s.skuId, s.skuPartNumber]));
  const nameOf: NameOfSku = (skuId) =>
    skuDisplayName(skuId, partNumberOf.get(skuId));
  const skuById = new Map(skus.map((s) => [s.skuId.toLowerCase(), s]));
  const currencyRatePpm = input.currencyRatePpm ?? 1_000_000;
  const unusedFeatureStatement = new Set<RightSizeCapabilityGroup>(
    input.rightSizeUnusedFeatures ?? [],
  );
  const reportAvail = input.rightSizeReportAvailability ?? {
    activations: true,
    appUsage: true,
    mailbox: true,
  };
  const desktopReportsAvailable =
    reportAvail.activations && reportAvail.appUsage && reportAvail.mailbox;
  const rightSizeBySourceSku = new Map<string, WasteFinding[]>();
  const claimedSeatsBySku = new Map<string, number>();
  const claimSkuSeat = (skuId: string) => {
    const k = skuId.toLowerCase();
    claimedSeatsBySku.set(k, (claimedSeatsBySku.get(k) ?? 0) + 1);
  };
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
      for (const l of u.licenses) claimSkuSeat(l.skuId);
      findings.push({
        dedupeKey: key("disabled_account_with_license", u.graphId),
        rule: "disabled_account_with_license",
        graphUserId: u.graphId,
        skuId: null,
        title: `Disabled account still licensed: ${u.displayName ?? u.upn}`,
        detail: userDetail(u, prices, nameOf),
        monthlyImpactCents: licenseCost(u.licenses, prices),
      });
      continue; // avoid double-flagging the same seat via inactivity rules
    }

    // Rule 6: licensed guest account.
    if (u.userType === "Guest") {
      if (hasCopilot) copilotSeatsCoveredByUserFindings++;
      for (const l of u.licenses) claimSkuSeat(l.skuId);
      findings.push({
        dedupeKey: key("licensed_guest", u.graphId),
        rule: "licensed_guest",
        graphUserId: u.graphId,
        skuId: null,
        title: `Licensed guest account: ${u.displayName ?? u.upn}`,
        detail: userDetail(u, prices, nameOf),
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
    const fullActivity = input.activitySignal === "full" && !u.csvUsageMissing;
    // A current sign-in or workload can disprove inactivity even if the
    // Copilot report failed. Silence from the other workloads cannot prove it.
    const missingCopilot =
      fullActivity &&
      copilotUnavailable &&
      u.licenses.some(
        (l) =>
          l.copilotEntitled === true ||
          isCopilotActivitySku(l.skuId, partNumberOf.get(l.skuId)),
      );
    const canEstablishInactivity = fullActivity && !missingCopilot;
    const carryInactivity = input.activitySignal === "unknown";
    const noActivity =
      u.lastActivity === null && ageDays >= NEVER_ACTIVE_MIN_AGE_DAYS;
    const stale = inactiveDays !== null && inactiveDays > inactiveThreshold;
    // Either report can recover first. During a Microsoft 365 outage the
    // other workloads are stored values. A positive Copilot date can still
    // disprove an earlier finding, even if other users lack coverage.
    const observedDays = carryInactivity
      ? u.copilotLastActivity &&
        Number.isFinite(u.copilotLastActivity.getTime())
        ? daysBetween(u.copilotLastActivity, now)
        : null
      : inactiveDays;
    const partialActivity = carryInactivity || missingCopilot;
    const recent = observedDays !== null && observedDays <= inactiveThreshold;
    if (canEstablishInactivity || (partialActivity && observedDays !== null)) {
      input.onActivityEvaluated?.(u, "never_active");
      if (canEstablishInactivity || recent)
        input.onActivityEvaluated?.(u, "inactive_90d");
    }
    const previousInactive =
      partialActivity && !recent
        ? input.previousInactivity?.get(inactiveKey)
        : undefined;
    const neverActive =
      (canEstablishInactivity && noActivity) ||
      (partialActivity &&
        observedDays === null &&
        ageDays >= NEVER_ACTIVE_MIN_AGE_DAYS &&
        input.previousInactivity?.has(neverActiveKey));
    const inactive =
      (canEstablishInactivity && stale) || previousInactive !== undefined;

    // With partial coverage, refresh the current account and license details
    // for established findings without re-evaluating their eligibility by age.
    if (neverActive || inactive) {
      if (hasCopilot) copilotSeatsCoveredByUserFindings++;
      for (const l of u.licenses) claimSkuSeat(l.skuId);
      const monthlyImpactCents = licenseCost(u.licenses, prices);
      if (neverActive) {
        findings.push({
          dedupeKey: neverActiveKey,
          rule: "never_active",
          graphUserId: u.graphId,
          skuId: null,
          title: `Licensed but never active: ${u.displayName ?? u.upn}`,
          detail: {
            ...userDetail(u, prices, nameOf),
            ...onPremisesDetail(u),
            ...(partialActivity && { carriedForward: true }),
            accountAgeDays: ageDays,
          },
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
            ...userDetail(u, prices, nameOf),
            ...onPremisesDetail(u),
            ...(partialActivity && { carriedForward: true }),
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
            suite: nameOf(suiteId),
            redundant: nameOf(dup),
          });
        }
      }
    }
    if (redundantIds.size > 0) {
      for (const id of redundantIds) claimSkuSeat(id);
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
            nameOf,
          ),
        },
        monthlyImpactCents: [...redundantIds].reduce(
          (sum, id) => sum + (prices[id] ?? 0),
          0,
        ),
      });
    }

    // Rule 9: priced right-sizing (active, non-excluded, non-overlap users).
    // No double counting:
    // - Removal rules (disabled, never_active, inactive_90d, licensed_guest)
    //   win via the continues above.
    // - Overlap users are skipped below.
    // - Idle target seats are already counted by shelfware at the target price;
    //   right_size adds only the delta (from - to).
    if (redundantIds.size === 0) {
      const usageAgeEligible =
        u.createdDateTime !== null && ageDays >= USAGE_MIN_ACCOUNT_AGE_DAYS;
      const recentlyActive =
        inactiveDays !== null && inactiveDays <= inactiveThreshold;
      const usageAllowed = fullActivity && usageAgeEligible && recentlyActive;
      // During an activity outage the previous observation can age without
      // any new evidence that the user stopped using the license.
      const carryUsageAllowed =
        usageAllowed || (carryInactivity && usageAgeEligible);

      for (const license of u.licenses) {
        const paths = downgradePathsFrom(license.skuId);
        if (paths.length === 0) continue;

        const disabledSet = new Set(
          license.disabledPlans.map((p) => p.toLowerCase()),
        );
        const fromSku = skuById.get(license.skuId.toLowerCase());
        const renewalDate =
          fromSku?.nextLifecycleAt &&
          Number.isFinite(fromSku.nextLifecycleAt.getTime())
            ? fromSku.nextLifecycleAt.toISOString().slice(0, 10)
            : undefined;

        type Candidate = {
          path: DowngradePath;
          tier: RightSizeTier;
          evidence: RightSizeEvidence[];
          evidenceObservedAt?: string;
          priced: PricedRightSize;
        };
        const candidates: Candidate[] = [];
        const sourceUnbilled = isUnbilledSourceAssignment(
          license.skuId,
          fromSku,
          listPrices,
          prices,
        );
        if (!sourceUnbilled) {
          for (const path of paths) {
            const match = evaluateDowngradePath(path, disabledSet, {
              now,
              usageAllowed,
              desktopReportsAvailable,
              mailboxAvailable: reportAvail.mailbox,
              usageProfile: u.usageProfile,
              statement: unusedFeatureStatement,
            });
            if (!match) continue;
            const priced = priceRightSize(
              path.fromSkuId,
              path.toSkuId,
              partNumberOf.get(path.fromSkuId),
              listPrices,
              input.priceSources,
              currencyRatePpm,
            );
            if (!priced.eligible) continue;
            candidates.push({ path, ...match, priced });
          }
        }

        const dedupeKey = key("right_size", u.graphId, license.skuId);
        const sourceSkuId = license.skuId.toLowerCase();
        const sourceFindings = rightSizeBySourceSku.get(sourceSkuId) ?? [];
        if (candidates.length > 0) {
          // Pick the cheapest qualifying target (lowest target price), breaking
          // ties in favor of proven over usage and stable SKU id order.
          candidates.sort(
            (a, b) =>
              a.priced.toPriceCents - b.priced.toPriceCents ||
              (a.tier === "proven" ? 0 : 1) - (b.tier === "proven" ? 0 : 1) ||
              a.path.toSkuId.localeCompare(b.path.toSkuId),
          );
          const best = candidates[0]!;
          const fromName = skuDisplayName(
            best.path.fromSkuId,
            partNumberOf.get(best.path.fromSkuId),
          );
          const toName = skuDisplayName(best.path.toSkuId);
          const targetSku = skuById.get(best.path.toSkuId.toLowerCase());
          sourceFindings.push({
            dedupeKey,
            rule: "right_size",
            graphUserId: u.graphId,
            skuId: best.path.fromSkuId,
            title: `Right-size ${u.displayName ?? u.upn}: ${fromName} to ${toName}`,
            detail: {
              upn: u.upn,
              displayName: u.displayName,
              fromSkuId: best.path.fromSkuId,
              toSkuId: best.path.toSkuId,
              fromName,
              toName,
              tier: best.tier,
              usageKind: best.tier === "usage" ? best.path.usageKind : null,
              fromPriceCents: best.priced.fromPriceCents,
              toPriceCents: best.priced.toPriceCents,
              fromPriceSource: best.priced.fromPriceSource,
              toPriceSource: best.priced.toPriceSource,
              estimate: best.priced.estimate,
              ...(best.priced.priceMissing ? { priceMissing: true } : {}),
              evidence: best.evidence,
              ...(best.evidenceObservedAt
                ? { evidenceObservedAt: best.evidenceObservedAt }
                : {}),
              lostCapabilities: lostCapabilitiesForPath(best.path),
              assignedByGroup: license.assignedByGroup,
              assignedVia: license.assignedVia ?? [license.assignedByGroup],
              ...(targetSku !== undefined
                ? { targetIdleSeats: idleSeatsOf(targetSku) }
                : {}),
              ...(best.path.caution ? { caution: best.path.caution } : {}),
              ...(renewalDate ? { renewalDate } : {}),
            },
            monthlyImpactCents: best.priced.monthlyImpactCents,
          });
        } else if (!sourceUnbilled && carryUsageAllowed) {
          // Report-failure carry forward: only when an unavailable report is
          // the sole blocker. Any successful report this run that rules the
          // user out prevents carrying the previous finding.
          const prev = input.previousRightSize?.get(dedupeKey);
          const prevToSkuId =
            typeof prev?.detail.toSkuId === "string"
              ? prev.detail.toSkuId
              : null;
          const carriedPath = prevToSkuId
            ? paths.find(
                (p) => p.toSkuId.toLowerCase() === prevToSkuId.toLowerCase(),
              )
            : undefined;
          const profile = u.usageProfile;
          const activationsPassIfAvailable =
            !reportAvail.activations ||
            (profile !== null &&
              profile !== undefined &&
              isFreshObservation(activationsDateOf(profile), now) &&
              profile.desktopActivations === 0);
          const appUsagePassIfAvailable =
            !reportAvail.appUsage ||
            (profile !== null &&
              profile !== undefined &&
              isFreshObservation(appUsageDateOf(profile), now) &&
              profile.desktopAppUse === false);
          const mailboxPassIfAvailable =
            !reportAvail.mailbox || hasCompatibleFreshMailbox(profile, now).ok;
          if (
            prev?.detail.tier === "usage" &&
            carriedPath?.usageKind === "desktop_apps" &&
            activationsPassIfAvailable &&
            appUsagePassIfAvailable &&
            mailboxPassIfAvailable
          ) {
            const priced = priceRightSize(
              carriedPath.fromSkuId,
              carriedPath.toSkuId,
              partNumberOf.get(carriedPath.fromSkuId),
              listPrices,
              input.priceSources,
              currencyRatePpm,
            );
            if (priced.eligible) {
              const fromName = skuDisplayName(
                carriedPath.fromSkuId,
                partNumberOf.get(carriedPath.fromSkuId),
              );
              const toName = skuDisplayName(carriedPath.toSkuId);
              const targetSku = skuById.get(carriedPath.toSkuId.toLowerCase());
              const observedDate =
                typeof prev.detail.evidenceObservedAt === "string"
                  ? prev.detail.evidenceObservedAt
                  : null;
              const priorEvidence: unknown[] = Array.isArray(
                prev.detail.evidence,
              )
                ? (prev.detail.evidence as unknown[]).filter(
                    (e) =>
                      !(
                        e &&
                        typeof e === "object" &&
                        (e as { kind?: unknown }).kind === "carried_forward"
                      ),
                  )
                : [];
              const carriedEvidence: unknown[] = observedDate
                ? [
                    ...priorEvidence,
                    {
                      kind: "carried_forward",
                      text: `Usage data from ${observedDate}`,
                    },
                  ]
                : priorEvidence;
              sourceFindings.push({
                dedupeKey,
                rule: "right_size",
                graphUserId: u.graphId,
                skuId: carriedPath.fromSkuId,
                title: `Right-size ${u.displayName ?? u.upn}: ${fromName} to ${toName}`,
                detail: {
                  ...prev.detail,
                  upn: u.upn,
                  displayName: u.displayName,
                  fromSkuId: carriedPath.fromSkuId,
                  toSkuId: carriedPath.toSkuId,
                  fromName,
                  toName,
                  tier: "usage",
                  usageKind: carriedPath.usageKind,
                  carriedForward: true,
                  evidence: carriedEvidence,
                  ...(observedDate ? { evidenceObservedAt: observedDate } : {}),
                  fromPriceCents: priced.fromPriceCents,
                  toPriceCents: priced.toPriceCents,
                  fromPriceSource: priced.fromPriceSource,
                  toPriceSource: priced.toPriceSource,
                  estimate: priced.estimate,
                  priceMissing: priced.priceMissing || undefined,
                  assignedByGroup: license.assignedByGroup,
                  assignedVia: license.assignedVia ?? [license.assignedByGroup],
                  targetIdleSeats:
                    targetSku !== undefined
                      ? idleSeatsOf(targetSku)
                      : undefined,
                  ...(carriedPath.caution
                    ? { caution: carriedPath.caution }
                    : {}),
                  renewalDate,
                },
                monthlyImpactCents: priced.monthlyImpactCents,
              });
            }
          }
        }
        if (sourceFindings.length > 0)
          rightSizeBySourceSku.set(sourceSkuId, sourceFindings);
      }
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
      const idle =
        u.copilotLastActivity === null ||
        daysBetween(u.copilotLastActivity, now) > COPILOT_INACTIVE_DAYS;
      if (!copilotUnavailable || !idle)
        input.onActivityEvaluated?.(u, "copilot_unused");
      const chatOnly =
        !idle &&
        u.hasCopilotPerAppSignal &&
        ageDays >= USAGE_MIN_ACCOUNT_AGE_DAYS &&
        u.copilotChatLastActivity &&
        daysBetween(u.copilotChatLastActivity, now) <= COPILOT_INACTIVE_DAYS &&
        (!u.copilotInAppLastActivity ||
          daysBetween(u.copilotInAppLastActivity, now) > COPILOT_INACTIVE_DAYS);
      if (copilotUnavailable || idle || chatOnly) {
        let covered = false;
        for (const license of copilotLicenses) {
          const { skuId } = license;
          // A stale date cannot establish a new period of inactivity or turn
          // a Chat-only finding into an unused seat. The live directory still
          // decides which assignments exist and which higher-priority rules win.
          const rule = copilotUnavailable
            ? (["copilot_unused", "copilot_chat_only"] as const).find(
                (candidate) =>
                  input.previousCopilot?.has(key(candidate, u.graphId, skuId)),
              )
            : idle
              ? "copilot_unused"
              : "copilot_chat_only";
          if (!rule) continue;
          const sku = skuById.get(skuId.toLowerCase());
          if (
            rule === "copilot_chat_only" &&
            (!sku ||
              isUnbilledSourceAssignment(skuId, sku, listPrices, prices) ||
              (license.assignmentUpdatedAt &&
                daysBetween(new Date(license.assignmentUpdatedAt), now) <
                  USAGE_MIN_ACCOUNT_AGE_DAYS))
          )
            continue;
          claimSkuSeat(skuId);
          covered = true;
          findings.push({
            dedupeKey: key(rule, u.graphId, skuId),
            rule,
            graphUserId: u.graphId,
            skuId,
            title: `${rule === "copilot_unused" ? "Copilot seat unused" : "Copilot used only for Chat"}: ${u.displayName ?? u.upn}`,
            detail: {
              ...(copilotUnavailable && { carriedForward: true }),
              upn: u.upn,
              displayName: u.displayName,
              copilotLastActivity: u.copilotLastActivity?.toISOString() ?? null,
              ...(rule === "copilot_chat_only" && {
                copilotInAppLastActivity:
                  u.copilotInAppLastActivity?.toISOString() ?? null,
                copilotChatLastActivity:
                  u.copilotChatLastActivity?.toISOString() ?? null,
              }),
              licenses: licenseDetail([license], prices, nameOf),
            },
            monthlyImpactCents: prices[skuId] ?? 0,
          });
        }
        if (covered) copilotSeatsCoveredByUserFindings++;
      }
    }
  }

  // Without per-assignment billing data, allocate the remaining paid-seat
  // budget across both live and carried recommendations for the same source SKU
  // after other per-user findings have claimed seats on that SKU.
  for (const [skuId, sourceFindings] of rightSizeBySourceSku) {
    const sourceSku = skuById.get(skuId);
    const remainingPaidSeats = sourceSku
      ? Math.max(
          0,
          paidSeatsOf(sourceSku) - (claimedSeatsBySku.get(skuId) ?? 0),
        )
      : sourceFindings.length;
    const selected =
      sourceFindings.length <= remainingPaidSeats
        ? sourceFindings
        : sourceFindings
            .sort(
              (a, b) =>
                Number(b.detail.tier === "proven") -
                  Number(a.detail.tier === "proven") ||
                b.monthlyImpactCents - a.monthlyImpactCents ||
                (a.graphUserId ?? "").localeCompare(b.graphUserId ?? ""),
            )
            .slice(0, remainingPaidSeats);
    for (const finding of selected) findings.push(finding);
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
    const hasRightSize = rightSizeBySourceSku.has(skuId.toLowerCase());
    findings.push({
      dedupeKey: key("service_plans_disabled", "aggregate", skuId),
      rule: "service_plans_disabled",
      graphUserId: null,
      skuId,
      title: `${count} users have service plans disabled on ${nameOf(skuId)} (most often ${planNames})`,
      detail: {
        aggregate: true,
        skuId,
        usersWithDisabledPlans: count,
        topDisabledPlans: topPlans,
        hint: hasRightSize
          ? `See Right-size findings for priced downgrade recommendations on ${nameOf(skuId)}.`
          : `If these users do not need ${planNames}, a smaller SKU may fit them.`,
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
      let skuId = copilotUnavailable
        ? input.previousCopilot?.get(COPILOT_AGGREGATE_KEY)?.skuId
        : undefined;
      let lowestAssignedPrice: number | undefined;
      for (const id of COPILOT_SKU_IDS) {
        const consumed =
          skus.find((sku) => sku.skuId === id)?.consumedUnits ?? 0;
        const assigned = Math.max(consumed, observed.get(id) ?? 0);
        totalAssigned += assigned;
        // A missing report can only carry an established aggregate forward.
        if (!copilotUnavailable && assigned > mostAssigned) {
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
      if (skuId && totalAssigned > 0) {
        findings.push({
          dedupeKey: COPILOT_AGGREGATE_KEY,
          rule: "copilot_unused",
          graphUserId: null,
          skuId,
          title: `${inactiveCount} of ${totalCount} Copilot seats show no usage`,
          detail: {
            aggregate: true,
            ...(copilotUnavailable && { carriedForward: true }),
            inactiveCount,
            totalCount,
            ...(pricedInactiveCount < inactiveCount && { pricedInactiveCount }),
          },
          monthlyImpactCents: pricedInactiveCount * (lowestAssignedPrice ?? 0),
        });
      }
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
