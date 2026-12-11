import { CONNECTOR_LABELS } from "~/lib/connectors";
import type { SaasProvider, WasteRuleId } from "~/server/types";

export const RULE_META: Record<
  WasteRuleId,
  { label: string; short: string; badgeClass: string }
> = {
  disabled_account_with_license: {
    label: "Disabled account still licensed",
    short: "Disabled",
    badgeClass: "bg-danger-soft text-danger-text",
  },
  never_active: {
    label: "Licensed but never active",
    short: "Never active",
    badgeClass: "bg-gold-soft text-gold-text",
  },
  inactive_90d: {
    // Threshold-neutral: the inactivity window is per-workspace (30-180 days)
    // and finding titles carry the actual day count.
    label: "Inactive seat",
    short: "Inactive",
    badgeClass: "bg-gold-soft text-gold-text",
  },
  shelfware: {
    label: "Unassigned paid seats",
    short: "Shelfware",
    badgeClass: "bg-slate-soft text-slate-ink",
  },
  copilot_unused: {
    label: "Copilot seat unused",
    short: "Copilot idle",
    badgeClass: "bg-plum-soft text-plum",
  },
  copilot_chat_only: {
    label: "Copilot seat used only for Chat",
    short: "Copilot Chat only",
    badgeClass: "bg-plum-soft text-plum",
  },
  licensed_guest: {
    label: "Licensed guest account",
    short: "Guest",
    badgeClass: "bg-teal-soft text-teal-ink",
  },
  adobe_disabled_in_entra: {
    label: "Adobe seat, user disabled in Entra",
    short: "Adobe leak",
    badgeClass: "bg-danger-soft text-danger-text",
  },
  adobe_orphaned: {
    label: "Adobe seat without Entra account",
    short: "Adobe orphan",
    badgeClass: "bg-plum-soft text-plum",
  },
  saas_disabled_in_entra: {
    label: "Connected app seat, user disabled in Entra",
    short: "App leak",
    badgeClass: "bg-danger-soft text-danger-text",
  },
  saas_orphaned: {
    label: "Connected app seat without Entra account",
    short: "App orphan",
    badgeClass: "bg-plum-soft text-plum",
  },
  saas_inactive: {
    label: "Connected app seat inactive",
    short: "App idle",
    badgeClass: "bg-gold-soft text-gold-text",
  },
  overlapping_licenses: {
    label: "Suite + standalone double-pay",
    short: "Overlap",
    badgeClass: "bg-gold-soft text-gold-text",
  },
  service_plans_disabled: {
    label: "Service plans disabled on paid suite",
    short: "Plans off",
    badgeClass: "bg-slate-soft text-slate-ink",
  },
  right_size: {
    label: "Smaller license fits",
    short: "Right-size",
    badgeClass: "bg-teal-soft text-teal-ink",
  },
};

export const RIGHT_SIZING_RULES = ["right_size", "copilot_chat_only"] as const;

export const isRightSizingRule = (
  rule: string,
): rule is (typeof RIGHT_SIZING_RULES)[number] =>
  RIGHT_SIZING_RULES.some((candidate) => candidate === rule);

export const ALL_RULES = Object.keys(RULE_META) as WasteRuleId[];

export const isWasteRule = (value: string): value is WasteRuleId =>
  Object.hasOwn(RULE_META, value);

/**
 * Rules derived from the Microsoft directory and license data (everything
 * that is not an Adobe or generic SaaS connector rule). Their findings carry
 * directory names and go away with the Microsoft connection.
 */
export const MICROSOFT_RULES: WasteRuleId[] = ALL_RULES.filter(
  (rule) => !rule.startsWith("saas_") && !rule.startsWith("adobe_"),
);

export const MICROSOFT_REMOVAL_RULES = MICROSOFT_RULES.filter(
  (rule) => !isRightSizingRule(rule),
);

/** Chip suffix per generic SaaS rule, prefixed with the provider name when known. */
const SAAS_CHIP_SUFFIX: Partial<Record<WasteRuleId, string>> = {
  saas_disabled_in_entra: "leak",
  saas_orphaned: "orphan",
  saas_inactive: "idle",
};

const isSaasProvider = (value: unknown): value is SaasProvider =>
  typeof value === "string" && Object.hasOwn(CONNECTOR_LABELS, value);

/**
 * Chip text for a concrete finding row. The generic SaaS rules store the
 * provider in the finding detail, so row chips can name the product
 * ("Zoom leak" instead of "App leak"). Filter pills stay rule-generic.
 */
export const findingChipLabel = (
  rule: WasteRuleId,
  detail: Record<string, unknown>,
): string => {
  const suffix = SAAS_CHIP_SUFFIX[rule];
  return suffix && isSaasProvider(detail.provider)
    ? `${CONNECTOR_LABELS[detail.provider]} ${suffix}`
    : RULE_META[rule].short;
};
