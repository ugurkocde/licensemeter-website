import { trialRunning, type TrialRecord } from "~/server/trial";
import type {
  EntitlementSource,
  EntitlementStatus,
  PaidPlan,
} from "~/server/types";

export type Plan = "free" | PaidPlan;

/** Everything a paid plan can switch on. Free features are never listed here. */
export const FEATURES = [
  "signedDpa",
  "history24",
  "savingsLedger",
  "renewalPlans",
  "execReport",
  "reclaim",
  "rightSizing",
  "chatAlerts",
  "mcp",
  "metering",
  "whiteLabel",
  "portfolioAlerts",
  "mspTeam",
] as const;

export type Feature = (typeof FEATURES)[number];

/** The single plan-to-features map. MSP and Enterprise include everything in Pro. */
const PRO_FEATURES: readonly Feature[] = [
  "signedDpa",
  "history24",
  "savingsLedger",
  "renewalPlans",
  "execReport",
  "reclaim",
  "rightSizing",
  "chatAlerts",
  "mcp",
  "metering",
  "whiteLabel",
];

/** MSP and Enterprise cover several workspaces and switch on the same features. */
const ACCOUNT_FEATURES: readonly Feature[] = [
  ...PRO_FEATURES,
  "portfolioAlerts",
  "mspTeam",
];

export const PLAN_FEATURES: Record<Plan, readonly Feature[]> = {
  free: [],
  pro: PRO_FEATURES,
  msp: ACCOUNT_FEATURES,
  enterprise: ACCOUNT_FEATURES,
};

/** The cheapest plan that includes a feature, for upgrade prompts. */
export const planFor = (feature: Feature): PaidPlan =>
  PLAN_FEATURES.pro.includes(feature) ? "pro" : "msp";

export type EntitlementState =
  | "free"
  | "demo"
  /** Billing is not configured: a self-hosted install with every feature. */
  | "selfHosted"
  | "trialing"
  | "active"
  | "pastDue"
  | "canceling"
  | "comped"
  /** The reverse trial: Pro without a card, no provider behind it. */
  | "reverseTrial"
  /** An MSP plan exists, but this workspace is beyond its covered quantity. */
  | "overQuantity";

export type Entitlement = {
  plan: Plan;
  state: EntitlementState;
  source: EntitlementSource | null;
  /** Plain object so it can cross into client components. */
  features: Record<Feature, boolean>;
  /** When access ends or renews, when the provider reported one. */
  currentPeriodEnd: Date | null;
};

/** The columns of an entitlements row that decide access. */
export type EntitlementRecord = {
  plan: PaidPlan;
  source: EntitlementSource;
  status: EntitlementStatus;
  trialEnd: Date | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
};

export type EntitlementInput = {
  tenant: { isDemo: boolean };
  /** The workspace's own row, or the row of the MSP account it belongs to. */
  record: EntitlementRecord | null;
  /** False when the row is an MSP plan and this workspace is beyond quantity. */
  covered: boolean;
  /** The reverse trial of the workspace's Microsoft tenant, if it ever had one. */
  trial?: TrialRecord | null;
  billingEnabled: boolean;
  now: Date;
};

const featuresOf = (plan: Plan): Record<Feature, boolean> => {
  const included = PLAN_FEATURES[plan];
  return Object.fromEntries(
    FEATURES.map((f) => [f, included.includes(f)]),
  ) as Record<Feature, boolean>;
};

const resolved = (
  plan: Plan,
  state: EntitlementState,
  record: EntitlementRecord | null = null,
): Entitlement => ({
  plan,
  state,
  source: record?.source ?? null,
  features: featuresOf(plan),
  currentPeriodEnd: record?.currentPeriodEnd ?? null,
});

const stillRunning = (end: Date | null, now: Date) =>
  end !== null && end.getTime() > now.getTime();

/** The paid state a row grants right now, or null when it grants nothing. */
const paidState = (
  record: EntitlementRecord,
  now: Date,
): EntitlementState | null => {
  // A comp is set by hand and outlives whatever a provider reports.
  if (record.source === "comped") return "comped";
  switch (record.status) {
    case "active":
      return record.cancelAtPeriodEnd ? "canceling" : "active";
    case "trialing":
      // Either date still ahead keeps the trial: a missed webhook must never
      // cut off a customer the provider has already started billing.
      if (
        !stillRunning(record.trialEnd, now) &&
        !stillRunning(record.currentPeriodEnd, now)
      ) {
        return null;
      }
      // Providers keep a cancelled trial in "trialing" until it runs out. It
      // will not convert, so it reads as ending, not as a trial.
      return record.cancelAtPeriodEnd ? "canceling" : "trialing";
    case "past_due":
      // The provider is still retrying the payment; access ends when it gives
      // up and reports canceled or suspended.
      return "pastDue";
    case "canceled":
      return stillRunning(record.currentPeriodEnd, now) ? "canceling" : null;
    case "suspended":
      return null;
  }
};

/**
 * The only place that decides what a workspace may use. Free keeps everything
 * it has today; a paid plan only adds the features in PLAN_FEATURES. Nothing
 * here ever locks a workspace or deletes data.
 */
export function entitlementOf(input: EntitlementInput): Entitlement {
  const { tenant, record, covered, billingEnabled, now, trial = null } = input;
  if (!billingEnabled) return resolved("msp", "selfHosted");
  if (tenant.isDemo) return resolved("msp", "demo");
  const state = record ? paidState(record, now) : null;
  // A paid plan that covers the workspace always wins over the trial.
  if (record && state && covered) return resolved(record.plan, state, record);
  if (trialRunning(trial, now))
    return {
      plan: "pro",
      state: "reverseTrial",
      source: null,
      features: featuresOf("pro"),
      currentPeriodEnd: trial!.endsAt,
    };
  if (!record || !state) return resolved("free", "free");
  return resolved("free", "overQuantity", record);
}

/**
 * The plan the workspace pays for or was given. A reverse trial gives Pro's
 * features but pays for nothing, so it never blocks buying a plan.
 */
export const paidPlan = (
  entitlement: Pick<Entitlement, "plan" | "state">,
): Plan => (entitlement.state === "reverseTrial" ? "free" : entitlement.plan);

export const hasFeature = (entitlement: Entitlement, feature: Feature) =>
  entitlement.features[feature];
