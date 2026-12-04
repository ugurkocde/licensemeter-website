import { SERVICE_PLAN_NAMES } from "~/server/graph/skuCatalog";
import type { RightSizeCapabilityGroup } from "~/server/types";

/**
 * Curated Microsoft 365 downgrade paths for priced right-sizing.
 *
 * Each entry names a source suite SKU, a smaller target SKU, and the complete
 * set of differentiating service plan GUIDs present in the source and absent in
 * the target. "proven" requires every differentiating plan to be disabled on
 * the user's source assignment (plus mailbox compatibility when the target has
 * a smaller mailbox limit). "usage" uses either the per-user desktop/mailbox
 * usage profile ("desktop_apps") or the tenant's unused-feature statement
 * combined with disabled plans ("e5_capabilities").
 *
 * Differentiating plan sets below are derived directly from Microsoft's
 * official licensing CSV ("Product names and service plan identifiers for
 * licensing.csv", downloaded 2026-12-04):
 * https://download.microsoft.com/download/e/3/e/e3e9faf2-f28b-490a-9ada-c6089a1fc5b0/Product%20names%20and%20service%20plan%20identifiers%20for%20licensing.csv
 * Re-run `node scripts/derive-right-size-plans.mjs` to check for drift.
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
  /**
   * True when the target SKU has a smaller mailbox quota or drops online
   * archive compared to the source SKU (e.g. Office 365 E3 100 GB + archive
   * -> Office 365 E1 50 GB, no archive). Proven downgrades on these paths also
   * require a fresh compatible mailbox profile (< 45 GB, no archive).
   */
  requiresMailboxCompatibility?: boolean;
  /** Shown prominently whenever a move drops security or device-management controls. */
  caution?: string;
};

/** 45 GiB headroom under the 50 GB mailbox limit of Office 365 E1 and Business Basic. */
export const MAILBOX_HEADROOM_BYTES = 45 * 1024 * 1024 * 1024;

/** Minimum account age (days) before usage-based right-sizing applies. */
export const USAGE_MIN_ACCOUNT_AGE_DAYS = 90;

/** Maximum age (days) of a report observation eligible for fresh usage-tier evidence. */
export const USAGE_PROFILE_MAX_AGE_DAYS = 14;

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
      "Purview Information Protection P2, Customer Key, Customer Lockbox, Insider Risk, DLP, Advanced Auditing, Records Management, and eDiscovery (Premium).",
  },
  {
    key: "e5_productivity",
    label: "E5 productivity extras",
    description:
      "Power Apps and Power Automate premium plans, Forms E5, Teams Events, Stream E5, Project for Office E5, Whiteboard Plan 3, and more.",
  },
];

export const RIGHT_SIZE_CAPABILITY_KEYS: readonly RightSizeCapabilityGroup[] =
  RIGHT_SIZE_CAPABILITY_GROUPS.map((g) => g.key);

export const isRightSizeCapabilityGroup = (
  value: string,
): value is RightSizeCapabilityGroup =>
  (RIGHT_SIZE_CAPABILITY_KEYS as readonly string[]).includes(value);

// Frequently referenced service plan GUIDs from Microsoft's licensing CSV (2026-12-04).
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
  CUSTOMER_KEY: "6db1f1db-2b46-403f-be40-e39395f08dbb", // Microsoft Customer Key
  OFFICESUBSCRIPTION: "43de0ff5-c92c-492b-9116-175376d08c38", // Microsoft 365 Apps for enterprise
  OFFICE_BUSINESS: "094e7854-93fc-4d55-b2c0-3ab5369ebdc1", // Microsoft 365 Apps for business
  RMS_S_ENTERPRISE: "bea4c11e-220a-4e6d-8eb8-8ea15d019f90", // Azure Rights Management
  AAD_PREMIUM: "41781fb2-bc02-4b7c-bd55-b576c07bb09d", // Microsoft Entra ID P1
  INTUNE_A: "c1ec4a95-1f05-45b3-a911-aa3fa01094f5", // Microsoft Intune Plan 1
  MDE_SMB: "bfc1bbd9-981b-4f71-9b82-17c35fd0e2a4", // Microsoft Defender for Business
  ATP_ENTERPRISE: "f20fedf3-f3c3-43c3-8267-2bfdd51c0939", // Defender for Office 365 (Plan 1)
} as const;

// Derived from Microsoft's licensing CSV (downloaded 2026-12-04):
// plans(source GUID) minus plans(target GUID) by Service_Plan_Id.

// Microsoft 365 E5 -> Microsoft 365 E3 (standard) (49 plans)
const M365_E5_STD_DIFF_PLANS = [
  "eec0eb4f-6444-4f95-aba0-50c24d67f998", // AAD_PREMIUM_P2: Microsoft Entra ID P2
  "8c098270-9dd4-4350-9b30-ba4703f3b36b", // ADALLOM_S_O365: Office 365 Cloud App Security
  "2e2ddb96-6af9-4b1d-a3f0-d6ecfd22edb2", // ADALLOM_S_STANDALONE: Microsoft Defender for Cloud Apps
  "14ab5db5-e6c4-4b20-b4bc-13e36fd2227f", // ATA: Microsoft Defender for Identity
  "70d33638-9c74-4d01-bfd3-562de28bd4ba", // BI_AZURE_P2: Power BI Pro
  "3fb82609-8c27-4f7b-bd51-30634711ee67", // BPOS_S_TODO_3: To-Do (Plan 3)
  "afa73018-811e-46e9-988f-f75d2b1b8430", // CDS_O365_P3: Common Data Service for Teams
  "41fcdd7d-4733-4863-9cf4-c65b83ce2df4", // COMMUNICATIONS_COMPLIANCE: RETIRED - Microsoft Communications Compliance
  "6dc145d6-95dd-4191-b9c3-185575ee6f6b", // COMMUNICATIONS_DLP: Microsoft Communications DLP
  "d9fa6af4-e046-4c89-9226-729a0786685d", // Content_Explorer: Information Protection and Governance Analytics - Premium
  "6db1f1db-2b46-403f-be40-e39395f08dbb", // CUSTOMER_KEY: Microsoft Customer Key
  "3ec18638-bd4c-4d3b-8905-479ed636b83e", // CustomerLockboxA_Enterprise: Customer Lockbox (A)
  "46129a58-a698-46f0-aa5b-17f6586297d9", // DATA_INVESTIGATIONS: Microsoft Data Investigations
  "99cd49a9-0e54-4e07-aea1-d8d9f5f704f5", // Defender_for_Iot_Enterprise: Defender for IoT - Enterprise IoT Security
  "28b0fa46-c39a-4188-89e2-58e979a6b014", // DYN365_CDS_O365_P3: Common Data Service
  "4de31727-a228-4ec3-a5bf-8e45b5ca48cc", // EQUIVIO_ANALYTICS: Office 365 Advanced eDiscovery
  "531ee2f8-b1cb-453b-9c21-d2180d014ca5", // EXCEL_PREMIUM: Microsoft Excel Advanced Analytics
  "34c0d7a0-a70f-4668-9238-47f9fc208882", // EXCHANGE_ANALYTICS: Microsoft MyAnalytics (Full)
  "07699545-9485-468e-95b6-2fca3738be01", // FLOW_O365_P3: Power Automate for Office 365
  "e212cbc7-0961-4c40-9825-01117710dcb1", // FORMS_PLAN_E5: Microsoft Forms (Plan E5)
  "e26c2fcc-ab91-4a61-b35c-03cdc8dddf66", // INFO_GOVERNANCE: Microsoft Information Governance
  "c4801e8a-cb58-4c35-aca6-f2dcc106f287", // INFORMATION_BARRIERS: Information Barriers
  "d587c7a3-bda9-4f99-8776-9bcf59c84f75", // INSIDER_RISK: Microsoft Insider Risk Management
  "9d0c4ee5-e4a1-4625-ab39-d82b619b1a34", // INSIDER_RISK_MANAGEMENT: RETIRED - Microsoft Insider Risk Management
  "0898bdbb-73b0-471a-81e5-20f1fe4dd66e", // KAIZALA_STANDALONE: Microsoft Kaizala Pro
  "9f431833-0334-42de-a7dc-70aa40db46db", // LOCKBOX_ENTERPRISE: Customer Lockbox
  "2f442157-a11c-46b9-ae5b-6e39ff4e5849", // M365_ADVANCED_AUDITING: Microsoft 365 Advanced Auditing
  "f6de4823-28fa-440b-b886-4783fa86ddba", // M365_AUDIT_PLATFORM: Microsoft 365 Audit Platform
  "4828c8ec-dc2e-4779-b502-87ac9ce28ab7", // MCOEV: Microsoft 365 Phone System
  "3e26ee1f-8a5f-4d52-aee2-b81ce45c8f40", // MCOMEETADV: Microsoft 365 Audio Conferencing
  "a413a9ff-720c-4822-98ef-2f37c2a21f4c", // MICROSOFT_COMMUNICATION_COMPLIANCE: Microsoft 365 Communication Compliance
  "64bfac92-2b17-4482-b5e5-a0304429de3e", // MICROSOFTENDPOINTDLP: Microsoft Endpoint DLP
  "efb0351d-3b08-4503-993d-383af8de41e3", // MIP_S_CLP2: Information Protection for Office 365 - Premium
  "cd31b152-6326-4d1b-ae1b-997b625182e6", // MIP_S_Exchange: Data Classification in Microsoft 365
  "d2d51368-76c9-4317-ada2-a12c004c432f", // ML_CLASSIFICATION: Microsoft ML-Based Classification
  "bf28f719-7844-4079-9c78-c1307898e192", // MTP: Microsoft 365 Defender
  "b1188c4c-1b36-4018-b48b-ee07604f6feb", // PAM_ENTERPRISE: Office 365 Privileged Access Management
  "ded3d325-1bdc-453e-8432-5bac26d7a014", // POWER_VIRTUAL_AGENTS_O365_P3: Power Virtual Agents for Office 365
  "9c0dab89-a30c-4117-86e7-97bda240acd2", // POWERAPPS_O365_P3: Power Apps for Office 365 (Plan 3)
  "617b097b-4b93-4ede-83de-5f075bb5fb2f", // PREMIUM_ENCRYPTION: Premium Encryption in Office 365
  "b21a6b06-1988-436e-a07b-51ec6d9f52ad", // PROJECT_O365_P3: Project for Office (Plan E5)
  "c948ea65-2053-4a5a-8a62-9eaaaf11b522", // PURVIEW_DISCOVERY: Purview Discovery
  "65cc641f-cccd-4643-97e0-a17e3045e541", // RECORDS_MANAGEMENT: Microsoft Records Management
  "5689bec4-755d-4753-8b61-40975025187c", // RMS_S_PREMIUM2: Azure Information Protection Premium P2
  "bf6f5520-59e3-4f82-974b-7dbbc4fd27c7", // SAFEDOCS: Office 365 SafeDocs
  "6c6042f5-6f01-4d67-b8c1-eb99d36eed3e", // STREAM_O365_E5: Microsoft Stream for Office 365 E5
  "8e0c0a52-6a6c-4d40-8370-dd62790dcd70", // THREAT_INTELLIGENCE: Microsoft Defender for Office 365 (Plan 2)
  "4a51bca5-1eff-43f5-878c-177680f191af", // WHITEBOARD_PLAN3: Whiteboard (Plan 3)
  "871d91ec-ec1a-452b-a83f-bd76c7d770ef", // WINDEFATP: Microsoft Defender for Endpoint
] as const;

// Microsoft 365 E5 (no Teams) -> Microsoft 365 E3 (no Teams) (51 plans)
const M365_E5_NO_TEAMS_DIFF_PLANS = [
  "eec0eb4f-6444-4f95-aba0-50c24d67f998", // AAD_PREMIUM_P2: Microsoft Entra ID P2
  "8c098270-9dd4-4350-9b30-ba4703f3b36b", // ADALLOM_S_O365: Office 365 Cloud App Security
  "2e2ddb96-6af9-4b1d-a3f0-d6ecfd22edb2", // ADALLOM_S_STANDALONE: Microsoft Defender for Cloud Apps
  "14ab5db5-e6c4-4b20-b4bc-13e36fd2227f", // ATA: Microsoft Defender for Identity
  "f20fedf3-f3c3-43c3-8267-2bfdd51c0939", // ATP_ENTERPRISE: Microsoft Defender for Office 365 (Plan 1)
  "70d33638-9c74-4d01-bfd3-562de28bd4ba", // BI_AZURE_P2: Power BI Pro
  "3fb82609-8c27-4f7b-bd51-30634711ee67", // BPOS_S_TODO_3: To-Do (Plan 3)
  "afa73018-811e-46e9-988f-f75d2b1b8430", // CDS_O365_P3: Common Data Service for Teams
  "41fcdd7d-4733-4863-9cf4-c65b83ce2df4", // COMMUNICATIONS_COMPLIANCE: RETIRED - Microsoft Communications Compliance
  "6dc145d6-95dd-4191-b9c3-185575ee6f6b", // COMMUNICATIONS_DLP: Microsoft Communications DLP
  "d9fa6af4-e046-4c89-9226-729a0786685d", // Content_Explorer: Information Protection and Governance Analytics - Premium
  "6db1f1db-2b46-403f-be40-e39395f08dbb", // CUSTOMER_KEY: Microsoft Customer Key
  "3ec18638-bd4c-4d3b-8905-479ed636b83e", // CustomerLockboxA_Enterprise: Customer Lockbox (A)
  "46129a58-a698-46f0-aa5b-17f6586297d9", // DATA_INVESTIGATIONS: Retired - Microsoft Data Investigations
  "99cd49a9-0e54-4e07-aea1-d8d9f5f704f5", // Defender_for_Iot_Enterprise: Defender for IoT - Enterprise IoT Security
  "28b0fa46-c39a-4188-89e2-58e979a6b014", // DYN365_CDS_O365_P3: Common Data Service
  "4de31727-a228-4ec3-a5bf-8e45b5ca48cc", // EQUIVIO_ANALYTICS: Office 365 Advanced eDiscovery
  "531ee2f8-b1cb-453b-9c21-d2180d014ca5", // EXCEL_PREMIUM: Microsoft Excel Advanced Analytics
  "34c0d7a0-a70f-4668-9238-47f9fc208882", // EXCHANGE_ANALYTICS: Microsoft MyAnalytics (Full)
  "07699545-9485-468e-95b6-2fca3738be01", // FLOW_O365_P3: Power Automate for Office 365
  "e212cbc7-0961-4c40-9825-01117710dcb1", // FORMS_PLAN_E5: Microsoft Forms (Plan E5)
  "e26c2fcc-ab91-4a61-b35c-03cdc8dddf66", // INFO_GOVERNANCE: Microsoft Information Governance
  "c4801e8a-cb58-4c35-aca6-f2dcc106f287", // INFORMATION_BARRIERS: Information Barriers
  "d587c7a3-bda9-4f99-8776-9bcf59c84f75", // INSIDER_RISK: Microsoft Insider Risk Management
  "9d0c4ee5-e4a1-4625-ab39-d82b619b1a34", // INSIDER_RISK_MANAGEMENT: Microsoft Insider Risk Management - Exchange
  "0898bdbb-73b0-471a-81e5-20f1fe4dd66e", // KAIZALA_STANDALONE: Microsoft Kaizala Pro
  "9f431833-0334-42de-a7dc-70aa40db46db", // LOCKBOX_ENTERPRISE: Customer Lockbox
  "2f442157-a11c-46b9-ae5b-6e39ff4e5849", // M365_ADVANCED_AUDITING: Microsoft 365 Advanced Auditing
  "f6de4823-28fa-440b-b886-4783fa86ddba", // M365_AUDIT_PLATFORM: Microsoft 365 Audit Platform
  "4828c8ec-dc2e-4779-b502-87ac9ce28ab7", // MCOEV: Microsoft 365 Phone System
  "3e26ee1f-8a5f-4d52-aee2-b81ce45c8f40", // MCOMEETADV: Microsoft 365 Audio Conferencing
  "a413a9ff-720c-4822-98ef-2f37c2a21f4c", // MICROSOFT_COMMUNICATION_COMPLIANCE: Microsoft 365 Communication Compliance
  "64bfac92-2b17-4482-b5e5-a0304429de3e", // MICROSOFTENDPOINTDLP: Microsoft Endpoint DLP
  "efb0351d-3b08-4503-993d-383af8de41e3", // MIP_S_CLP2: Information Protection for Office 365 - Premium
  "cd31b152-6326-4d1b-ae1b-997b625182e6", // MIP_S_Exchange: Data Classification in Microsoft 365
  "d2d51368-76c9-4317-ada2-a12c004c432f", // ML_CLASSIFICATION: Microsoft ML-Based Classification
  "bf28f719-7844-4079-9c78-c1307898e192", // MTP: Microsoft 365 Defender
  "b1188c4c-1b36-4018-b48b-ee07604f6feb", // PAM_ENTERPRISE: Office 365 Privileged Access Management
  "13b6da2c-0d84-450e-9f69-a33e221387ca", // PEOPLE_SKILLS_FOUNDATION: People Skills - Foundation
  "ded3d325-1bdc-453e-8432-5bac26d7a014", // POWER_VIRTUAL_AGENTS_O365_P3: Power Virtual Agents for Office 365
  "9c0dab89-a30c-4117-86e7-97bda240acd2", // POWERAPPS_O365_P3: Power Apps for Office 365 (Plan 3)
  "617b097b-4b93-4ede-83de-5f075bb5fb2f", // PREMIUM_ENCRYPTION: Premium Encryption in Office 365
  "b21a6b06-1988-436e-a07b-51ec6d9f52ad", // PROJECT_O365_P3: Project for Office (Plan E5)
  "c948ea65-2053-4a5a-8a62-9eaaaf11b522", // PURVIEW_DISCOVERY: Purview Discovery
  "65cc641f-cccd-4643-97e0-a17e3045e541", // RECORDS_MANAGEMENT: Microsoft Records Management
  "5689bec4-755d-4753-8b61-40975025187c", // RMS_S_PREMIUM2: Azure Information Protection Premium P2
  "bf6f5520-59e3-4f82-974b-7dbbc4fd27c7", // SAFEDOCS: Office 365 SafeDocs
  "6c6042f5-6f01-4d67-b8c1-eb99d36eed3e", // STREAM_O365_E5: Microsoft Stream for Office 365 E5
  "8e0c0a52-6a6c-4d40-8370-dd62790dcd70", // THREAT_INTELLIGENCE: Microsoft Defender for Office 365 (Plan 2)
  "4a51bca5-1eff-43f5-878c-177680f191af", // WHITEBOARD_PLAN3: Whiteboard (Plan 3)
  "871d91ec-ec1a-452b-a83f-bd76c7d770ef", // WINDEFATP: Microsoft Defender for Endpoint
] as const;

// Microsoft 365 E5 EEA (no Teams) -> Microsoft 365 E3 EEA (no Teams) (49 plans)
const M365_E5_EEA_NO_TEAMS_DIFF_PLANS = [
  "eec0eb4f-6444-4f95-aba0-50c24d67f998", // AAD_PREMIUM_P2: Microsoft Entra ID P2
  "8c098270-9dd4-4350-9b30-ba4703f3b36b", // ADALLOM_S_O365: Office 365 Cloud App Security
  "2e2ddb96-6af9-4b1d-a3f0-d6ecfd22edb2", // ADALLOM_S_STANDALONE: Microsoft Defender for Cloud Apps
  "14ab5db5-e6c4-4b20-b4bc-13e36fd2227f", // ATA: Microsoft Defender for Identity
  "f20fedf3-f3c3-43c3-8267-2bfdd51c0939", // ATP_ENTERPRISE: Microsoft Defender for Office 365 (Plan 1)
  "70d33638-9c74-4d01-bfd3-562de28bd4ba", // BI_AZURE_P2: Power BI Pro
  "3fb82609-8c27-4f7b-bd51-30634711ee67", // BPOS_S_TODO_3: To-Do (Plan 3)
  "afa73018-811e-46e9-988f-f75d2b1b8430", // CDS_O365_P3: Common Data Service for Teams
  "41fcdd7d-4733-4863-9cf4-c65b83ce2df4", // COMMUNICATIONS_COMPLIANCE: RETIRED - Microsoft Communications Compliance
  "6dc145d6-95dd-4191-b9c3-185575ee6f6b", // COMMUNICATIONS_DLP: Microsoft Communications DLP
  "d9fa6af4-e046-4c89-9226-729a0786685d", // Content_Explorer: Information Protection and Governance Analytics - Premium
  "6db1f1db-2b46-403f-be40-e39395f08dbb", // CUSTOMER_KEY: Microsoft Customer Key
  "3ec18638-bd4c-4d3b-8905-479ed636b83e", // CustomerLockboxA_Enterprise: Customer Lockbox (A)
  "46129a58-a698-46f0-aa5b-17f6586297d9", // DATA_INVESTIGATIONS: Microsoft Data Investigations
  "28b0fa46-c39a-4188-89e2-58e979a6b014", // DYN365_CDS_O365_P3: Common Data Service
  "4de31727-a228-4ec3-a5bf-8e45b5ca48cc", // EQUIVIO_ANALYTICS: Office 365 Advanced eDiscovery
  "531ee2f8-b1cb-453b-9c21-d2180d014ca5", // EXCEL_PREMIUM: Microsoft Excel Advanced Analytics
  "34c0d7a0-a70f-4668-9238-47f9fc208882", // EXCHANGE_ANALYTICS: Microsoft MyAnalytics (Full)
  "07699545-9485-468e-95b6-2fca3738be01", // FLOW_O365_P3: Power Automate for Office 365
  "e212cbc7-0961-4c40-9825-01117710dcb1", // FORMS_PLAN_E5: Microsoft Forms (Plan E5)
  "a6520331-d7d4-4276-95f5-15c0933bc757", // GRAPH_CONNECTORS_SEARCH_INDEX: Graph Connectors Search with Index
  "e26c2fcc-ab91-4a61-b35c-03cdc8dddf66", // INFO_GOVERNANCE: Microsoft Information Governance
  "c4801e8a-cb58-4c35-aca6-f2dcc106f287", // INFORMATION_BARRIERS: Information Barriers
  "d587c7a3-bda9-4f99-8776-9bcf59c84f75", // INSIDER_RISK: Microsoft Insider Risk Management
  "9d0c4ee5-e4a1-4625-ab39-d82b619b1a34", // INSIDER_RISK_MANAGEMENT: RETIRED - Microsoft Insider Risk Management
  "0898bdbb-73b0-471a-81e5-20f1fe4dd66e", // KAIZALA_STANDALONE: Microsoft Kaizala Pro
  "9f431833-0334-42de-a7dc-70aa40db46db", // LOCKBOX_ENTERPRISE: Customer Lockbox
  "2f442157-a11c-46b9-ae5b-6e39ff4e5849", // M365_ADVANCED_AUDITING: Microsoft 365 Advanced Auditing
  "f6de4823-28fa-440b-b886-4783fa86ddba", // M365_AUDIT_PLATFORM: Microsoft 365 Audit Platform
  "4828c8ec-dc2e-4779-b502-87ac9ce28ab7", // MCOEV: Microsoft 365 Phone System
  "3e26ee1f-8a5f-4d52-aee2-b81ce45c8f40", // MCOMEETADV: Microsoft 365 Audio Conferencing
  "a413a9ff-720c-4822-98ef-2f37c2a21f4c", // MICROSOFT_COMMUNICATION_COMPLIANCE: Microsoft 365 Communication Compliance
  "64bfac92-2b17-4482-b5e5-a0304429de3e", // MICROSOFTENDPOINTDLP: Microsoft Endpoint DLP
  "efb0351d-3b08-4503-993d-383af8de41e3", // MIP_S_CLP2: Information Protection for Office 365 - Premium
  "cd31b152-6326-4d1b-ae1b-997b625182e6", // MIP_S_Exchange: Data Classification in Microsoft 365
  "d2d51368-76c9-4317-ada2-a12c004c432f", // ML_CLASSIFICATION: Microsoft ML-Based Classification
  "bf28f719-7844-4079-9c78-c1307898e192", // MTP: Microsoft 365 Defender
  "b1188c4c-1b36-4018-b48b-ee07604f6feb", // PAM_ENTERPRISE: Office 365 Privileged Access Management
  "ded3d325-1bdc-453e-8432-5bac26d7a014", // POWER_VIRTUAL_AGENTS_O365_P3: Power Virtual Agents for Office 365
  "9c0dab89-a30c-4117-86e7-97bda240acd2", // POWERAPPS_O365_P3: Power Apps for Office 365 (Plan 3)
  "617b097b-4b93-4ede-83de-5f075bb5fb2f", // PREMIUM_ENCRYPTION: Premium Encryption in Office 365
  "b21a6b06-1988-436e-a07b-51ec6d9f52ad", // PROJECT_O365_P3: Project for Office (Plan E5)
  "65cc641f-cccd-4643-97e0-a17e3045e541", // RECORDS_MANAGEMENT: Microsoft Records Management
  "5689bec4-755d-4753-8b61-40975025187c", // RMS_S_PREMIUM2: Azure Information Protection Premium P2
  "bf6f5520-59e3-4f82-974b-7dbbc4fd27c7", // SAFEDOCS: Office 365 SafeDocs
  "6c6042f5-6f01-4d67-b8c1-eb99d36eed3e", // STREAM_O365_E5: Microsoft Stream for Office 365 E5
  "8e0c0a52-6a6c-4d40-8370-dd62790dcd70", // THREAT_INTELLIGENCE: Microsoft Defender for Office 365 (Plan 2)
  "4a51bca5-1eff-43f5-878c-177680f191af", // WHITEBOARD_PLAN3: Whiteboard (Plan 3)
  "871d91ec-ec1a-452b-a83f-bd76c7d770ef", // WINDEFATP: Microsoft Defender for Endpoint
] as const;

// Office 365 E5 -> Office 365 E3 (37 plans)
const O365_E5_DIFF_PLANS = [
  "8c098270-9dd4-4350-9b30-ba4703f3b36b", // ADALLOM_S_O365: Office 365 Advanced Security Management
  "70d33638-9c74-4d01-bfd3-562de28bd4ba", // BI_AZURE_P2: Power BI Pro
  "3fb82609-8c27-4f7b-bd51-30634711ee67", // BPOS_S_TODO_3: To-Do (Plan 3)
  "afa73018-811e-46e9-988f-f75d2b1b8430", // CDS_O365_P3: Common Data Service for Teams_P3
  "41fcdd7d-4733-4863-9cf4-c65b83ce2df4", // COMMUNICATIONS_COMPLIANCE: Microsoft Communications Compliance
  "6dc145d6-95dd-4191-b9c3-185575ee6f6b", // COMMUNICATIONS_DLP: Microsoft Communications DLP
  "d9fa6af4-e046-4c89-9226-729a0786685d", // Content_Explorer: Information Protection and Governance Analytics - Premium
  "6db1f1db-2b46-403f-be40-e39395f08dbb", // CUSTOMER_KEY: Microsoft Customer Key
  "46129a58-a698-46f0-aa5b-17f6586297d9", // DATA_INVESTIGATIONS: Microsoft Data Investigations
  "28b0fa46-c39a-4188-89e2-58e979a6b014", // DYN365_CDS_O365_P3: Common Data Service - O365 P3
  "4de31727-a228-4ec3-a5bf-8e45b5ca48cc", // EQUIVIO_ANALYTICS: Office 365 Advanced eDiscovery
  "531ee2f8-b1cb-453b-9c21-d2180d014ca5", // EXCEL_PREMIUM: Microsoft Excel Advanced Analytics
  "34c0d7a0-a70f-4668-9238-47f9fc208882", // EXCHANGE_ANALYTICS: Microsoft MyAnalytics (Full)
  "07699545-9485-468e-95b6-2fca3738be01", // FLOW_O365_P3: Power Automate for Office 365
  "e212cbc7-0961-4c40-9825-01117710dcb1", // FORMS_PLAN_E5: Microsoft Forms (Plan E5)
  "a6520331-d7d4-4276-95f5-15c0933bc757", // GRAPH_CONNECTORS_SEARCH_INDEX: Graph Connectors Search with Index
  "e26c2fcc-ab91-4a61-b35c-03cdc8dddf66", // INFO_GOVERNANCE: Microsoft Information Governance
  "c4801e8a-cb58-4c35-aca6-f2dcc106f287", // INFORMATION_BARRIERS: Information Barriers
  "0898bdbb-73b0-471a-81e5-20f1fe4dd66e", // KAIZALA_STANDALONE: Microsoft Kaizala
  "9f431833-0334-42de-a7dc-70aa40db46db", // LOCKBOX_ENTERPRISE: Customer Lockbox
  "2f442157-a11c-46b9-ae5b-6e39ff4e5849", // M365_ADVANCED_AUDITING: Microsoft 365 Advanced Auditing
  "4828c8ec-dc2e-4779-b502-87ac9ce28ab7", // MCOEV: Microsoft 365 Phone System
  "3e26ee1f-8a5f-4d52-aee2-b81ce45c8f40", // MCOMEETADV: Microsoft 365 Audio Conferencing
  "a413a9ff-720c-4822-98ef-2f37c2a21f4c", // MICROSOFT_COMMUNICATION_COMPLIANCE: M365 Communication Compliance
  "29c62f1c-8ffc-4304-9cb9-398a6aa1852b", // MICROSOFT_TEAMS_EVENTS: Microsoft Teams Events
  "efb0351d-3b08-4503-993d-383af8de41e3", // MIP_S_CLP2: Information Protection for Office 365 - Premium
  "cd31b152-6326-4d1b-ae1b-997b625182e6", // MIP_S_Exchange: Data Classification in Microsoft 365
  "bf28f719-7844-4079-9c78-c1307898e192", // MTP: Microsoft 365 Defender
  "b1188c4c-1b36-4018-b48b-ee07604f6feb", // PAM_ENTERPRISE: Office 365 Privileged Access Management
  "ded3d325-1bdc-453e-8432-5bac26d7a014", // POWER_VIRTUAL_AGENTS_O365_P3: Power Virtual Agents for Office 365 P3
  "9c0dab89-a30c-4117-86e7-97bda240acd2", // POWERAPPS_O365_P3: PowerApps for Office 365 Plan 3
  "617b097b-4b93-4ede-83de-5f075bb5fb2f", // PREMIUM_ENCRYPTION: Premium Encryption in Office 365
  "b21a6b06-1988-436e-a07b-51ec6d9f52ad", // PROJECT_O365_P3: Project for Office (Plan E5)
  "65cc641f-cccd-4643-97e0-a17e3045e541", // RECORDS_MANAGEMENT: Microsoft Records Management
  "6c6042f5-6f01-4d67-b8c1-eb99d36eed3e", // STREAM_O365_E5: Microsoft Stream for O365 E5 SKU
  "8e0c0a52-6a6c-4d40-8370-dd62790dcd70", // THREAT_INTELLIGENCE: Microsoft Defender for Office 365 (Plan 2)
  "4a51bca5-1eff-43f5-878c-177680f191af", // WHITEBOARD_PLAN3: Whiteboard (Plan 3)
] as const;

// Office 365 E3 -> Office 365 E1 (18 plans)
const O365_E3_E1_DIFF_PLANS = [
  "f20fedf3-f3c3-43c3-8267-2bfdd51c0939", // ATP_ENTERPRISE: Microsoft Defender for Office 365 (Plan 1)
  "c87f142c-d1e9-4363-8630-aaea9c4d9ae5", // BPOS_S_TODO_2: To-Do (Plan 2)
  "95b76021-6a53-4741-ab8b-1d1f3d66a95a", // CDS_O365_P2: Common Data Service for Teams
  "2b815d45-56e4-4e3a-b65c-66cb9175b560", // ContentExplorer_Standard: Information Protection and Governance Analytics - Standard
  "4ff01e01-1ba7-4d71-8cf8-ce96c3bbcf14", // DYN365_CDS_O365_P2: Common Data Service
  "efb87545-963c-4e0d-99df-69c6916d9eb0", // EXCHANGE_S_ENTERPRISE: Exchange Online (Plan 2)
  "76846ad7-7776-4c40-a281-a386362dd1b9", // FLOW_O365_P2: Power Automate for Office 365
  "2789c901-c14e-48ab-a76a-be334d9d793a", // FORMS_PLAN_E3: Microsoft Forms (Plan E3)
  "aebd3021-9f8f-4bf8-bbe3-0ed2f4f047a1", // KAIZALA_O365_P3: Microsoft Kaizala Pro
  "5136a095-5cf0-4aff-bec3-e84448b38ea5", // MIP_S_CLP1: Information Protection for Office 365 - Standard
  "43de0ff5-c92c-492b-9116-175376d08c38", // OFFICESUBSCRIPTION: Microsoft 365 Apps for Enterprise
  "041fe683-03e4-45b6-b1af-c0cdc516daee", // POWER_VIRTUAL_AGENTS_O365_P2: Power Virtual Agents for Office 365
  "c68f8d98-5534-41c8-bf36-22fa496fa792", // POWERAPPS_O365_P2: Power Apps for Office 365
  "31b4e2fc-4cd6-4e7d-9c1b-41407303bd66", // PROJECT_O365_P2: Project for Office (Plan E3)
  "bea4c11e-220a-4e6d-8eb8-8ea15d019f90", // RMS_S_ENTERPRISE: Azure Rights Management
  "5dbe027f-2339-4123-9542-606e4d348a72", // SHAREPOINTENTERPRISE: SharePoint (Plan 2)
  "9e700747-8b1d-45e5-ab8d-ef187ceec156", // STREAM_O365_E3: Microsoft Stream for Office 365 E3
  "94a54592-cd8b-425e-87c6-97868b000b91", // WHITEBOARD_PLAN2: Whiteboard (Plan 2)
] as const;

// Microsoft 365 Business Standard -> Microsoft 365 Business Basic (25 plans)
const BUS_STANDARD_BASIC_DIFF_PLANS = [
  "0d0c0d31-fae7-41f2-b909-eaf4d7f26dba", // Bing_Chat_Enterprise: Commercial data protection for Microsoft Copilot
  "95b76021-6a53-4741-ab8b-1d1f3d66a95a", // CDS_O365_P2: Common Data Service for Teams
  "a1ace008-72f3-4ea0-8dac-33b3a23a2472", // CLIPCHAMP: Microsoft Clipchamp
  "8c7d2df8-86f0-4902-b2ed-a0458298f3b3", // Deskless: Microsoft StaffHub
  "4ff01e01-1ba7-4d71-8cf8-ce96c3bbcf14", // DYN365_CDS_O365_P2: Common Data Service
  "39b5c996-467e-4e60-bd62-46066f572726", // DYN365BC_MS_INVOICING: Microsoft Invoicing
  "882e1d05-acd1-4ccb-8708-6ee03664b117", // INTUNE_O365: Mobile Device Management for Office 365
  "54fc630f-5a40-48ee-8965-af0503c1386e", // KAIZALA_O365_P2: Microsoft Kaizala Pro
  "6f23d6a9-adbf-481c-8538-b4c095654487", // M365_LIGHTHOUSE_CUSTOMER_PLAN1: Microsoft 365 Lighthouse (Plan 1)
  "3efbd4ed-8958-4824-8389-1321f8730af8", // MESH_AVATARS_ADDITIONAL_FOR_TEAMS: Avatars for Teams (additional)
  "dcf9d2f4-772e-4434-b757-77a453cfbc02", // MESH_AVATARS_FOR_TEAMS: Avatars for Teams
  "c4b8c31a-fb44-4c65-9837-a21f55fcabda", // MICROSOFT_LOOP: Microsoft Loop
  "94065c59-bc8e-4e8b-89e5-5138d471eaff", // MICROSOFT_SEARCH: Microsoft Search
  "199a5c09-e0ca-4e37-8f7c-b05d533e1ea2", // MICROSOFTBOOKINGS: Microsoft Bookings
  "33c4f319-9bdd-48d6-9c4d-410b750a4a5a", // MYANALYTICS_P2: Insights by MyAnalytics
  "db4d623d-b514-490b-b7ef-8885eee514de", // Nucleus: Nucleus
  "5bfe124c-bbdc-4494-8835-f1297d457d79", // O365_SB_Relationship_Management: RETIRED - Outlook Customer Manager
  "094e7854-93fc-4d55-b2c0-3ab5369ebdc1", // OFFICE_BUSINESS: Microsoft 365 Apps for business
  "041fe683-03e4-45b6-b1af-c0cdc516daee", // POWER_VIRTUAL_AGENTS_O365_P2: Power Virtual Agents for Office 365
  "31b4e2fc-4cd6-4e7d-9c1b-41407303bd66", // PROJECT_O365_P2: Project for Office (Plan E3)
  "31cf2cfc-6b0d-4adc-a336-88b724ed8122", // RMS_S_BASIC: Microsoft Azure Rights Management Service
  "3c53ea51-d578-46fa-a4c0-fd0a92809a60", // STREAM_O365_SMB: Stream for Office 365
  "b76fb638-6ba6-402a-b9f9-83d28acb3d86", // VIVA_LEARNING_SEEDED: Viva Learning Seeded
  "a82fbf69-b4d7-49f4-83a6-915b2cf354f4", // VIVAENGAGE_CORE: Viva Engage Core
  "b8afc642-032e-4de5-8c0a-507a7bba7e5d", // WHITEBOARD_PLAN1: Whiteboard (Plan 1)
] as const;

// Microsoft 365 Business Premium -> Microsoft 365 Business Standard (24 plans)
const BUS_PREMIUM_STANDARD_DIFF_PLANS = [
  "41781fb2-bc02-4b7c-bd55-b576c07bb09d", // AAD_PREMIUM: Microsoft Entra ID P1
  "de377cbc-0019-4ec2-b77c-3f223947e102", // AAD_SMB: Azure Active Directory
  "932ad362-64a8-4783-9106-97849a1a30b9", // ADALLOM_S_DISCOVERY: Microsoft Defender for Cloud Apps Discovery
  "f20fedf3-f3c3-43c3-8267-2bfdd51c0939", // ATP_ENTERPRISE: Microsoft Defender for Office 365 (Plan 1)
  "9bec7e34-c9fa-40b7-a9d1-bd6d1165c7ed", // BPOS_S_DlpAddOn: Data Loss Prevention
  "afa73018-811e-46e9-988f-f75d2b1b8430", // CDS_O365_P3: Common Data Service for Teams
  "28b0fa46-c39a-4188-89e2-58e979a6b014", // DYN365_CDS_O365_P3: Common Data Service
  "176a09a6-7ec5-4039-ac02-b2791c6ba793", // EXCHANGE_S_ARCHIVE_ADDON: Exchange Online Archiving
  "113feb6c-3fe4-4440-bddc-54d774bf0318", // EXCHANGE_S_FOUNDATION: Exchange Foundation
  "c1ec4a95-1f05-45b3-a911-aa3fa01094f5", // INTUNE_A: Microsoft Intune Plan 1
  "8e9ff0ff-aa7a-4b20-83c1-2f636b600ac2", // INTUNE_SMBIZ: Microsoft Intune
  "d55411c9-cfff-40a9-87c7-240f14df7da5", // M365_LIGHTHOUSE_PARTNER_PLAN1: Microsoft 365 Lighthouse (Plan 2)
  "bfc1bbd9-981b-4f71-9b82-17c35fd0e2a4", // MDE_SMB: Microsoft Defender for Business
  "8a256a2b-b617-496d-b51b-e76466e88db0", // MFA_PREMIUM: Microsoft Azure Multi-Factor Authentication
  "276d6e8a-f056-4f70-b7e8-4fc27f79f809", // OFFICE_SHARED_COMPUTER_ACTIVATION: Office Shared Computer Activation
  "ded3d325-1bdc-453e-8432-5bac26d7a014", // POWER_VIRTUAL_AGENTS_O365_P3: Power Virtual Agents for Office 365
  "b21a6b06-1988-436e-a07b-51ec6d9f52ad", // PROJECT_O365_P3: Project for Office (Plan E5)
  "c948ea65-2053-4a5a-8a62-9eaaaf11b522", // PURVIEW_DISCOVERY: Purview Discovery
  "bea4c11e-220a-4e6d-8eb8-8ea15d019f90", // RMS_S_ENTERPRISE: Azure Rights Management
  "6c57d4b6-3b23-47a5-9bc9-69f17b4947b3", // RMS_S_PREMIUM: Azure Information Protection Premium P1
  "743dd19e-1ce3-4c62-a3ad-49ba8f63a2f6", // STREAM_O365_E1: Microsoft Stream for Office 365 E1
  "795f6fe0-cc4d-4773-b050-5dde4dc704c9", // UNIVERSAL_PRINT_01: Universal Print
  "8e229017-d77b-43d5-9305-903395523b99", // WINBIZ: Windows 10/11 Business
  "7bf960f6-2cd9-443a-8046-5dbff9558365", // WINDOWSUPDATEFORBUSINESS_DEPLOYMENTSERVICE: Windows Update for Business Deployment Service
] as const;

/**
 * Capability-group mapping for every E5 differentiating service plan across all
 * M365 E5 and O365 E5 variants. Purview/compliance plans map to
 * advanced_compliance; telephony maps to teams_phone; Power BI Pro maps to
 * power_bi_pro; Defender and Entra ID P2 security plans map to
 * advanced_security; E5 productivity and platform extras map to
 * e5_productivity.
 */
const E5_PLAN_CAPABILITY_GROUP: Readonly<
  Record<string, RightSizeCapabilityGroup>
> = {
  // Teams Phone & Audio Conferencing
  "4828c8ec-dc2e-4779-b502-87ac9ce28ab7": "teams_phone", // MCOEV
  "3e26ee1f-8a5f-4d52-aee2-b81ce45c8f40": "teams_phone", // MCOMEETADV
  // Power BI Pro
  "70d33638-9c74-4d01-bfd3-562de28bd4ba": "power_bi_pro", // BI_AZURE_P2
  // Advanced compliance (Purview, DLP, eDiscovery, Customer Key/Lockbox, Auditing, Governance, Insider Risk)
  "41fcdd7d-4733-4863-9cf4-c65b83ce2df4": "advanced_compliance", // COMMUNICATIONS_COMPLIANCE
  "6dc145d6-95dd-4191-b9c3-185575ee6f6b": "advanced_compliance", // COMMUNICATIONS_DLP
  "d9fa6af4-e046-4c89-9226-729a0786685d": "advanced_compliance", // Content_Explorer
  "6db1f1db-2b46-403f-be40-e39395f08dbb": "advanced_compliance", // CUSTOMER_KEY
  "3ec18638-bd4c-4d3b-8905-479ed636b83e": "advanced_compliance", // CustomerLockboxA_Enterprise
  "46129a58-a698-46f0-aa5b-17f6586297d9": "advanced_compliance", // DATA_INVESTIGATIONS
  "4de31727-a228-4ec3-a5bf-8e45b5ca48cc": "advanced_compliance", // EQUIVIO_ANALYTICS
  "e26c2fcc-ab91-4a61-b35c-03cdc8dddf66": "advanced_compliance", // INFO_GOVERNANCE
  "c4801e8a-cb58-4c35-aca6-f2dcc106f287": "advanced_compliance", // INFORMATION_BARRIERS
  "d587c7a3-bda9-4f99-8776-9bcf59c84f75": "advanced_compliance", // INSIDER_RISK
  "9d0c4ee5-e4a1-4625-ab39-d82b619b1a34": "advanced_compliance", // INSIDER_RISK_MANAGEMENT
  "9f431833-0334-42de-a7dc-70aa40db46db": "advanced_compliance", // LOCKBOX_ENTERPRISE
  "2f442157-a11c-46b9-ae5b-6e39ff4e5849": "advanced_compliance", // M365_ADVANCED_AUDITING
  "f6de4823-28fa-440b-b886-4783fa86ddba": "advanced_compliance", // M365_AUDIT_PLATFORM
  "a413a9ff-720c-4822-98ef-2f37c2a21f4c": "advanced_compliance", // MICROSOFT_COMMUNICATION_COMPLIANCE
  "64bfac92-2b17-4482-b5e5-a0304429de3e": "advanced_compliance", // MICROSOFTENDPOINTDLP
  "efb0351d-3b08-4503-993d-383af8de41e3": "advanced_compliance", // MIP_S_CLP2
  "cd31b152-6326-4d1b-ae1b-997b625182e6": "advanced_compliance", // MIP_S_Exchange
  "d2d51368-76c9-4317-ada2-a12c004c432f": "advanced_compliance", // ML_CLASSIFICATION
  "b1188c4c-1b36-4018-b48b-ee07604f6feb": "advanced_compliance", // PAM_ENTERPRISE
  "617b097b-4b93-4ede-83de-5f075bb5fb2f": "advanced_compliance", // PREMIUM_ENCRYPTION
  "c948ea65-2053-4a5a-8a62-9eaaaf11b522": "advanced_compliance", // PURVIEW_DISCOVERY
  "65cc641f-cccd-4643-97e0-a17e3045e541": "advanced_compliance", // RECORDS_MANAGEMENT
  "5689bec4-755d-4753-8b61-40975025187c": "advanced_compliance", // RMS_S_PREMIUM2
  // Advanced security
  "eec0eb4f-6444-4f95-aba0-50c24d67f998": "advanced_security", // AAD_PREMIUM_P2
  "8c098270-9dd4-4350-9b30-ba4703f3b36b": "advanced_security", // ADALLOM_S_O365
  "2e2ddb96-6af9-4b1d-a3f0-d6ecfd22edb2": "advanced_security", // ADALLOM_S_STANDALONE
  "14ab5db5-e6c4-4b20-b4bc-13e36fd2227f": "advanced_security", // ATA
  "f20fedf3-f3c3-43c3-8267-2bfdd51c0939": "advanced_security", // ATP_ENTERPRISE
  "99cd49a9-0e54-4e07-aea1-d8d9f5f704f5": "advanced_security", // Defender_for_Iot_Enterprise
  "bf28f719-7844-4079-9c78-c1307898e192": "advanced_security", // MTP
  "bf6f5520-59e3-4f82-974b-7dbbc4fd27c7": "advanced_security", // SAFEDOCS
  "8e0c0a52-6a6c-4d40-8370-dd62790dcd70": "advanced_security", // THREAT_INTELLIGENCE
  "871d91ec-ec1a-452b-a83f-bd76c7d770ef": "advanced_security", // WINDEFATP
  // E5 productivity and platform extras
  "3fb82609-8c27-4f7b-bd51-30634711ee67": "e5_productivity", // BPOS_S_TODO_3
  "afa73018-811e-46e9-988f-f75d2b1b8430": "e5_productivity", // CDS_O365_P3
  "28b0fa46-c39a-4188-89e2-58e979a6b014": "e5_productivity", // DYN365_CDS_O365_P3
  "531ee2f8-b1cb-453b-9c21-d2180d014ca5": "e5_productivity", // EXCEL_PREMIUM
  "34c0d7a0-a70f-4668-9238-47f9fc208882": "e5_productivity", // EXCHANGE_ANALYTICS
  "07699545-9485-468e-95b6-2fca3738be01": "e5_productivity", // FLOW_O365_P3
  "e212cbc7-0961-4c40-9825-01117710dcb1": "e5_productivity", // FORMS_PLAN_E5
  "a6520331-d7d4-4276-95f5-15c0933bc757": "e5_productivity", // GRAPH_CONNECTORS_SEARCH_INDEX
  "0898bdbb-73b0-471a-81e5-20f1fe4dd66e": "e5_productivity", // KAIZALA_STANDALONE
  "29c62f1c-8ffc-4304-9cb9-398a6aa1852b": "e5_productivity", // MICROSOFT_TEAMS_EVENTS
  "13b6da2c-0d84-450e-9f69-a33e221387ca": "e5_productivity", // PEOPLE_SKILLS_FOUNDATION
  "ded3d325-1bdc-453e-8432-5bac26d7a014": "e5_productivity", // POWER_VIRTUAL_AGENTS_O365_P3
  "9c0dab89-a30c-4117-86e7-97bda240acd2": "e5_productivity", // POWERAPPS_O365_P3
  "b21a6b06-1988-436e-a07b-51ec6d9f52ad": "e5_productivity", // PROJECT_O365_P3
  "6c6042f5-6f01-4d67-b8c1-eb99d36eed3e": "e5_productivity", // STREAM_O365_E5
  "4a51bca5-1eff-43f5-878c-177680f191af": "e5_productivity", // WHITEBOARD_PLAN3
};

const plansForGroup = (
  group: RightSizeCapabilityGroup,
): readonly { id: string; name: string }[] =>
  Object.entries(E5_PLAN_CAPABILITY_GROUP)
    .filter(([, g]) => g === group)
    .map(([id]) => ({ id, name: SERVICE_PLAN_NAMES[id] ?? id }))
    .sort((a, b) => a.name.localeCompare(b.name));

/**
 * Service plans covered by each E5 capability group, derived directly from
 * E5_PLAN_CAPABILITY_GROUP and SERVICE_PLAN_NAMES so the settings disclosure
 * stays in sync with the engine mapping.
 */
export const RIGHT_SIZE_CAPABILITY_GROUP_PLANS: Readonly<
  Record<RightSizeCapabilityGroup, readonly { id: string; name: string }[]>
> = {
  teams_phone: plansForGroup("teams_phone"),
  power_bi_pro: plansForGroup("power_bi_pro"),
  advanced_security: plansForGroup("advanced_security"),
  advanced_compliance: plansForGroup("advanced_compliance"),
  e5_productivity: plansForGroup("e5_productivity"),
};

const groupsFor = (
  plans: readonly string[],
): Readonly<Record<string, RightSizeCapabilityGroup>> => {
  const map: Record<string, RightSizeCapabilityGroup> = {};
  for (const planId of plans) {
    const group = E5_PLAN_CAPABILITY_GROUP[planId];
    if (group) map[planId] = group;
  }
  return map;
};

export const BUSINESS_PREMIUM_CAUTION =
  "Business Standard drops Entra ID P1 (Conditional Access stops applying), Intune, and Defender for Business.";

export const DOWNGRADE_PATHS: readonly DowngradePath[] = [
  // Microsoft 365 E5 -> Microsoft 365 E3 (standard, no-Teams, EEA no-Teams)
  {
    fromSkuId: "06ebc4ee-1bb5-47dd-8120-11324bc54e06",
    toSkuId: "05e9a617-0261-4cee-bb44-138d3ef5d965",
    differentiatingPlans: M365_E5_STD_DIFF_PLANS,
    capabilityGroups: groupsFor(M365_E5_STD_DIFF_PLANS),
    tiers: ["proven", "usage"],
    usageKind: "e5_capabilities",
  },
  {
    fromSkuId: "18a4bd3f-0b5b-4887-b04f-61dd0ee15f5e",
    toSkuId: "dcf0408c-aaec-446c-afd4-43e3683943ea",
    differentiatingPlans: M365_E5_NO_TEAMS_DIFF_PLANS,
    capabilityGroups: groupsFor(M365_E5_NO_TEAMS_DIFF_PLANS),
    tiers: ["proven", "usage"],
    usageKind: "e5_capabilities",
  },
  {
    fromSkuId: "3271cf8e-2be5-4a09-a549-70fd05baaa17",
    toSkuId: "c2fe850d-fbbb-4858-b67d-bd0c6e746da3",
    differentiatingPlans: M365_E5_EEA_NO_TEAMS_DIFF_PLANS,
    capabilityGroups: groupsFor(M365_E5_EEA_NO_TEAMS_DIFF_PLANS),
    tiers: ["proven", "usage"],
    usageKind: "e5_capabilities",
  },
  // Office 365 E5 -> Office 365 E3
  {
    fromSkuId: "c7df2760-2c81-4ef7-b578-5b5392b571df",
    toSkuId: "6fd2c87f-b296-42f0-b197-1e91e994b900",
    differentiatingPlans: O365_E5_DIFF_PLANS,
    capabilityGroups: groupsFor(O365_E5_DIFF_PLANS),
    tiers: ["proven", "usage"],
    usageKind: "e5_capabilities",
  },
  // Office 365 E3 -> Office 365 E1
  // E3 includes Exchange Online Plan 2 (100 GB + archive); E1 has Plan 1 (50 GB, no archive).
  {
    fromSkuId: "6fd2c87f-b296-42f0-b197-1e91e994b900",
    toSkuId: "18181a46-0d4e-45cd-891e-60aabd171b4e",
    differentiatingPlans: O365_E3_E1_DIFF_PLANS,
    capabilityGroups: {},
    tiers: ["proven", "usage"],
    usageKind: "desktop_apps",
    requiresMailboxCompatibility: true,
  },
  // Microsoft 365 Business Standard -> Microsoft 365 Business Basic
  // Both Business Standard and Business Basic include Exchange Online Plan 1 (50 GB mailbox,
  // no archive), so proven downgrades need no mailbox-size gate.
  {
    fromSkuId: "f245ecc8-75af-4f8e-b61f-27d8114de5f3",
    toSkuId: "3b555118-da6a-4418-894f-7df1e2096870",
    differentiatingPlans: BUS_STANDARD_BASIC_DIFF_PLANS,
    capabilityGroups: {},
    tiers: ["proven", "usage"],
    usageKind: "desktop_apps",
  },
  // Microsoft 365 Business Premium -> Microsoft 365 Business Standard (proven only)
  // Exchange Online Archiving is already in differentiatingPlans, so proven requires it disabled.
  {
    fromSkuId: "cbdc14ab-d96c-4c30-b9f4-6ada7cdc1d46",
    toSkuId: "f245ecc8-75af-4f8e-b61f-27d8114de5f3",
    differentiatingPlans: BUS_PREMIUM_STANDARD_DIFF_PLANS,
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
  if (path.requiresMailboxCompatibility) {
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
