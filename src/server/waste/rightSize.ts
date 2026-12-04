import { SERVICE_PLAN_NAMES } from "~/server/graph/skuCatalog";
import type { RightSizeCapabilityGroup } from "~/server/types";

/**
 * Curated Microsoft 365 downgrade paths for priced right-sizing.
 *
 * Each entry names a source suite SKU, a smaller target SKU, and the
 * differentiating service plan GUIDs that exist in the source and not in the
 * target. "proven" requires every differentiating plan to be disabled on the
 * user's source assignment. "usage" uses either the per-user desktop/mailbox
 * usage profile ("desktop_apps") or the tenant's unused-feature statement
 * combined with disabled plans ("e5_capabilities").
 */

export type RightSizeTier = "proven" | "usage";
export type RightSizeUsageKind = "e5_capabilities" | "desktop_apps" | null;

export type DowngradePath = {
  fromSkuId: string;
  toSkuId: string;
  /** Service plan GUIDs present in fromSkuId and absent in toSkuId. */
  differentiatingPlans: readonly string[];
  /** Plan GUID -> tenant statement capability group (for e5_capabilities paths). */
  capabilityGroups: Readonly<Record<string, RightSizeCapabilityGroup>>;
  tiers: readonly RightSizeTier[];
  usageKind: RightSizeUsageKind;
  /** Shown prominently whenever a move drops security or device-management controls. */
  caution?: string;
};

/** 45 GiB headroom under the 50 GB mailbox limit of Office 365 E1 and Business Basic. */
export const MAILBOX_HEADROOM_BYTES = 45 * 1024 * 1024 * 1024;

/** Minimum account age (days) before usage-based right-sizing applies. */
export const USAGE_MIN_ACCOUNT_AGE_DAYS = 90;

export const RIGHT_SIZE_CAPABILITY_GROUPS: readonly {
  key: RightSizeCapabilityGroup;
  label: string;
  description: string;
}[] = [
  {
    key: "teams_phone",
    label: "Teams Phone and Audio Conferencing",
    description:
      "Phone System calling plans, PSTN numbers, and dial-in conferencing.",
  },
  {
    key: "power_bi_pro",
    label: "Power BI Pro",
    description: "Publishing and sharing Power BI reports with a Pro license.",
  },
  {
    key: "advanced_security",
    label: "E5 advanced security",
    description:
      "Defender for Office 365 P2, Defender for Endpoint P2, Defender for Identity, Defender for Cloud Apps, and Entra ID P2.",
  },
  {
    key: "advanced_compliance",
    label: "E5 advanced compliance",
    description:
      "Purview Information Protection P2, Customer Lockbox, and eDiscovery (Premium).",
  },
];

export const RIGHT_SIZE_CAPABILITY_KEYS: readonly RightSizeCapabilityGroup[] =
  RIGHT_SIZE_CAPABILITY_GROUPS.map((g) => g.key);

export const isRightSizeCapabilityGroup = (
  value: string,
): value is RightSizeCapabilityGroup =>
  (RIGHT_SIZE_CAPABILITY_KEYS as readonly string[]).includes(value);

// Service plan GUIDs from Microsoft's "Product names and service plan identifiers for licensing".
export const RIGHT_SIZE_PLANS = {
  MCOEV: "4828c8ec-dc2e-4779-b502-87ac9ce28ab7", // Microsoft 365 Phone System
  MCOMEETADV: "3e26ee1f-8a5f-4d52-aee2-b81ce45c8f40", // Microsoft 365 Audio Conferencing
  BI_AZURE_P2: "70d33638-9c74-4d01-bfd3-562de28bd4ba", // Power BI Pro
  THREAT_INTELLIGENCE: "8e0c0a52-6a6c-4d40-8370-dd62790dcd70", // Defender for Office 365 (Plan 2)
  WINDEFATP: "871d91ec-ec1a-452b-a83f-bd76c7d770ef", // Microsoft Defender for Endpoint
  ATA: "14ab5db5-e6c4-4b20-b4bc-13e36fd2227f", // Microsoft Defender for Identity
  ADALLOM_S_STANDALONE: "2e2ddb96-6af9-4b1d-a3f0-d6ecfd22edb2", // Microsoft Defender for Cloud Apps
  AAD_PREMIUM_P2: "eec0eb4f-6444-4f95-aba0-50c24d67f998", // Microsoft Entra ID P2
  RMS_S_PREMIUM2: "5689bec4-755d-4753-8b61-40975025187c", // Purview Information Protection (Plan 2)
  LOCKBOX_ENTERPRISE: "9f431833-0334-42de-a7dc-70aa40db46db", // Purview Customer Lockbox
  EQUIVIO_ANALYTICS: "4de31727-a228-4ec3-a5bf-8e45b5ca48cc", // Purview eDiscovery (Premium)
  OFFICESUBSCRIPTION: "43de0ff5-c92c-492b-9116-175376d08c38", // Microsoft 365 Apps for enterprise
  OFFICE_BUSINESS: "094e7854-93fc-4d55-b2c0-3ab5369ebdc1", // Microsoft 365 Apps for business
  RMS_S_ENTERPRISE: "bea4c11e-220a-4e6d-8eb8-8ea15d019f90", // Azure Rights Management
  AAD_PREMIUM: "41781fb2-bc02-4b7c-bd55-b576c07bb09d", // Microsoft Entra ID P1
  INTUNE_A: "c1ec4a95-1f05-45b3-a911-aa3fa01094f5", // Microsoft Intune Plan 1
  MDE_SMB: "bfc1bbd9-981b-4f71-9b82-17c35fd0e2a4", // Microsoft Defender for Business
  ATP_ENTERPRISE: "f20fedf3-f3c3-43c3-8267-2bfdd51c0939", // Defender for Office 365 (Plan 1)
} as const;

const M365_E5_DIFF_PLANS = [
  RIGHT_SIZE_PLANS.MCOEV,
  RIGHT_SIZE_PLANS.MCOMEETADV,
  RIGHT_SIZE_PLANS.BI_AZURE_P2,
  RIGHT_SIZE_PLANS.THREAT_INTELLIGENCE,
  RIGHT_SIZE_PLANS.WINDEFATP,
  RIGHT_SIZE_PLANS.ATA,
  RIGHT_SIZE_PLANS.ADALLOM_S_STANDALONE,
  RIGHT_SIZE_PLANS.AAD_PREMIUM_P2,
  RIGHT_SIZE_PLANS.RMS_S_PREMIUM2,
  RIGHT_SIZE_PLANS.LOCKBOX_ENTERPRISE,
  RIGHT_SIZE_PLANS.EQUIVIO_ANALYTICS,
] as const;

const M365_E5_CAPABILITY_GROUPS: Record<string, RightSizeCapabilityGroup> = {
  [RIGHT_SIZE_PLANS.MCOEV]: "teams_phone",
  [RIGHT_SIZE_PLANS.MCOMEETADV]: "teams_phone",
  [RIGHT_SIZE_PLANS.BI_AZURE_P2]: "power_bi_pro",
  [RIGHT_SIZE_PLANS.THREAT_INTELLIGENCE]: "advanced_security",
  [RIGHT_SIZE_PLANS.WINDEFATP]: "advanced_security",
  [RIGHT_SIZE_PLANS.ATA]: "advanced_security",
  [RIGHT_SIZE_PLANS.ADALLOM_S_STANDALONE]: "advanced_security",
  [RIGHT_SIZE_PLANS.AAD_PREMIUM_P2]: "advanced_security",
  [RIGHT_SIZE_PLANS.RMS_S_PREMIUM2]: "advanced_compliance",
  [RIGHT_SIZE_PLANS.LOCKBOX_ENTERPRISE]: "advanced_compliance",
  [RIGHT_SIZE_PLANS.EQUIVIO_ANALYTICS]: "advanced_compliance",
};

const O365_E5_DIFF_PLANS = [
  RIGHT_SIZE_PLANS.MCOEV,
  RIGHT_SIZE_PLANS.MCOMEETADV,
  RIGHT_SIZE_PLANS.BI_AZURE_P2,
  RIGHT_SIZE_PLANS.THREAT_INTELLIGENCE,
  RIGHT_SIZE_PLANS.LOCKBOX_ENTERPRISE,
  RIGHT_SIZE_PLANS.EQUIVIO_ANALYTICS,
] as const;

const O365_E5_CAPABILITY_GROUPS: Record<string, RightSizeCapabilityGroup> = {
  [RIGHT_SIZE_PLANS.MCOEV]: "teams_phone",
  [RIGHT_SIZE_PLANS.MCOMEETADV]: "teams_phone",
  [RIGHT_SIZE_PLANS.BI_AZURE_P2]: "power_bi_pro",
  [RIGHT_SIZE_PLANS.THREAT_INTELLIGENCE]: "advanced_security",
  [RIGHT_SIZE_PLANS.LOCKBOX_ENTERPRISE]: "advanced_compliance",
  [RIGHT_SIZE_PLANS.EQUIVIO_ANALYTICS]: "advanced_compliance",
};

export const BUSINESS_PREMIUM_CAUTION =
  "Business Standard drops Entra ID P1 (Conditional Access stops applying), Intune, and Defender for Business.";

export const DOWNGRADE_PATHS: readonly DowngradePath[] = [
  // Microsoft 365 E5 -> Microsoft 365 E3 (standard, no-Teams, EEA no-Teams)
  {
    fromSkuId: "06ebc4ee-1bb5-47dd-8120-11324bc54e06",
    toSkuId: "05e9a617-0261-4cee-bb44-138d3ef5d965",
    differentiatingPlans: M365_E5_DIFF_PLANS,
    capabilityGroups: M365_E5_CAPABILITY_GROUPS,
    tiers: ["proven", "usage"],
    usageKind: "e5_capabilities",
  },
  {
    fromSkuId: "18a4bd3f-0b5b-4887-b04f-61dd0ee15f5e",
    toSkuId: "dcf0408c-aaec-446c-afd4-43e3683943ea",
    differentiatingPlans: M365_E5_DIFF_PLANS,
    capabilityGroups: M365_E5_CAPABILITY_GROUPS,
    tiers: ["proven", "usage"],
    usageKind: "e5_capabilities",
  },
  {
    fromSkuId: "3271cf8e-2be5-4a09-a549-70fd05baaa17",
    toSkuId: "c2fe850d-fbbb-4858-b67d-bd0c6e746da3",
    differentiatingPlans: M365_E5_DIFF_PLANS,
    capabilityGroups: M365_E5_CAPABILITY_GROUPS,
    tiers: ["proven", "usage"],
    usageKind: "e5_capabilities",
  },
  // Office 365 E5 -> Office 365 E3
  {
    fromSkuId: "c7df2760-2c81-4ef7-b578-5b5392b571df",
    toSkuId: "6fd2c87f-b296-42f0-b197-1e91e994b900",
    differentiatingPlans: O365_E5_DIFF_PLANS,
    capabilityGroups: O365_E5_CAPABILITY_GROUPS,
    tiers: ["proven", "usage"],
    usageKind: "e5_capabilities",
  },
  // Office 365 E3 -> Office 365 E1
  {
    fromSkuId: "6fd2c87f-b296-42f0-b197-1e91e994b900",
    toSkuId: "18181a46-0d4e-45cd-891e-60aabd171b4e",
    differentiatingPlans: [
      RIGHT_SIZE_PLANS.OFFICESUBSCRIPTION,
      RIGHT_SIZE_PLANS.RMS_S_ENTERPRISE,
    ],
    capabilityGroups: {},
    tiers: ["proven", "usage"],
    usageKind: "desktop_apps",
  },
  // Microsoft 365 Business Standard -> Microsoft 365 Business Basic
  {
    fromSkuId: "f245ecc8-75af-4f8e-b61f-27d8114de5f3",
    toSkuId: "3b555118-da6a-4418-894f-7df1e2096870",
    differentiatingPlans: [RIGHT_SIZE_PLANS.OFFICE_BUSINESS],
    capabilityGroups: {},
    tiers: ["proven", "usage"],
    usageKind: "desktop_apps",
  },
  // Microsoft 365 Business Premium -> Microsoft 365 Business Standard (proven only)
  {
    fromSkuId: "cbdc14ab-d96c-4c30-b9f4-6ada7cdc1d46",
    toSkuId: "f245ecc8-75af-4f8e-b61f-27d8114de5f3",
    differentiatingPlans: [
      RIGHT_SIZE_PLANS.AAD_PREMIUM,
      RIGHT_SIZE_PLANS.INTUNE_A,
      RIGHT_SIZE_PLANS.MDE_SMB,
      RIGHT_SIZE_PLANS.ATP_ENTERPRISE,
      RIGHT_SIZE_PLANS.RMS_S_ENTERPRISE,
    ],
    capabilityGroups: {},
    tiers: ["proven"],
    usageKind: null,
    caution: BUSINESS_PREMIUM_CAUTION,
  },
];

/** Lookup paths starting from a source SKU (case-insensitive). */
export const downgradePathsFrom = (skuId: string): DowngradePath[] => {
  const key = skuId.toLowerCase();
  return DOWNGRADE_PATHS.filter((p) => p.fromSkuId.toLowerCase() === key);
};

/**
 * All valid cheaper target SKUs reachable from a source SKU (including multi-hop
 * targets such as Office 365 E5 -> Office 365 E3 -> Office 365 E1), for
 * savings-ledger verification when a user moves to a smaller license.
 */
export const validTargetsFrom = (fromSkuId: string): Set<string> => {
  const targets = new Set<string>();
  const queue = [fromSkuId.toLowerCase()];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const path of downgradePathsFrom(current)) {
      const next = path.toSkuId.toLowerCase();
      if (!targets.has(next)) {
        targets.add(next);
        queue.push(next);
      }
    }
  }
  return targets;
};

/** Human-readable capability labels a user would lose on a downgrade path. */
export const lostCapabilitiesForPath = (path: DowngradePath): string[] => {
  const names = path.differentiatingPlans.map(
    (planId) => SERVICE_PLAN_NAMES[planId] ?? planId,
  );
  if (path.fromSkuId === "6fd2c87f-b296-42f0-b197-1e91e994b900") {
    names.push("100 GB mailbox and online archive (50 GB limit on E1)");
  }
  return names;
};

export const UNREPORTED_RECIPIENT_TYPE = "unreported";

/** True when a mailbox report's recipient type is a standard user mailbox. */
export const isUserMailboxType = (recipientType: string | null): boolean => {
  if (!recipientType) return false;
  const normalized = recipientType.trim().toLowerCase();
  return normalized === "user" || normalized === "usermailbox";
};

/** True when the mailbox report omitted the Recipient Type column entirely. */
export const isUnreportedMailboxType = (
  recipientType: string | null,
): boolean => recipientType?.trim().toLowerCase() === UNREPORTED_RECIPIENT_TYPE;
