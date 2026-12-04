/**
 * Suites whose included services make a separately assigned standalone SKU
 * redundant (classic double-pay). Curated from Microsoft's licensing
 * reference; impact is priced as the redundant standalone.
 */
export const OVERLAP_MAP: Record<string, string[]> = {
  // Microsoft 365 E3
  "05e9a617-0261-4cee-bb44-138d3ef5d965": [
    "4b9405b0-7788-4568-add1-99614e613b69", // Exchange Online P1
    "19ec0d23-8335-4cbd-94ac-6050e30712fa", // Exchange Online P2
    "078d2b04-f1bd-4111-bbd4-b4b1b354cef4", // Entra ID P1
    "efccb6f7-5641-4e0e-bd10-b4976e1bf68e", // EMS E3
    "061f9ace-7d42-4136-88ac-31dc755f143f", // Intune Plan 1
    "18181a46-0d4e-45cd-891e-60aabd171b4e", // Office 365 E1
    "6fd2c87f-b296-42f0-b197-1e91e994b900", // Office 365 E3
  ],
  // Microsoft 365 E5
  "06ebc4ee-1bb5-47dd-8120-11324bc54e06": [
    "4b9405b0-7788-4568-add1-99614e613b69",
    "19ec0d23-8335-4cbd-94ac-6050e30712fa",
    "078d2b04-f1bd-4111-bbd4-b4b1b354cef4",
    "84a661c4-e949-4bd2-a560-ed7766fcaf2b", // Entra ID P2
    "efccb6f7-5641-4e0e-bd10-b4976e1bf68e",
    "b05e124f-c7cc-45a0-a6aa-8cf78c946968", // EMS E5
    "061f9ace-7d42-4136-88ac-31dc755f143f",
    "e43b5b99-8dfb-405f-9987-dc307f34bcbd", // Teams Phone
    "0c266dff-15dd-4b49-8397-2bb16070ed52", // Audio Conferencing
    "f8a1db68-be16-40ed-86d5-cb42ce701560", // Power BI Pro
    "4ef96642-f096-40de-a3e9-d83fb2f90211", // Defender for O365 P1
    "3dd6cf57-d688-4eed-ba52-9e40b5468c3e", // Defender for O365 P2
    "18181a46-0d4e-45cd-891e-60aabd171b4e",
    "6fd2c87f-b296-42f0-b197-1e91e994b900",
    "c7df2760-2c81-4ef7-b578-5b5392b571df", // Office 365 E5
    "05e9a617-0261-4cee-bb44-138d3ef5d965", // Microsoft 365 E3
  ],
  // Office 365 E3
  "6fd2c87f-b296-42f0-b197-1e91e994b900": [
    "4b9405b0-7788-4568-add1-99614e613b69",
    "19ec0d23-8335-4cbd-94ac-6050e30712fa",
    "18181a46-0d4e-45cd-891e-60aabd171b4e",
  ],
  // Office 365 E5
  "c7df2760-2c81-4ef7-b578-5b5392b571df": [
    "4b9405b0-7788-4568-add1-99614e613b69",
    "19ec0d23-8335-4cbd-94ac-6050e30712fa",
    "e43b5b99-8dfb-405f-9987-dc307f34bcbd",
    "0c266dff-15dd-4b49-8397-2bb16070ed52",
    "f8a1db68-be16-40ed-86d5-cb42ce701560",
    "4ef96642-f096-40de-a3e9-d83fb2f90211",
    "3dd6cf57-d688-4eed-ba52-9e40b5468c3e",
    "18181a46-0d4e-45cd-891e-60aabd171b4e",
  ],
  // Microsoft 365 Business Premium
  "cbdc14ab-d96c-4c30-b9f4-6ada7cdc1d46": [
    "4b9405b0-7788-4568-add1-99614e613b69",
    "078d2b04-f1bd-4111-bbd4-b4b1b354cef4",
    "061f9ace-7d42-4136-88ac-31dc755f143f",
    "4ef96642-f096-40de-a3e9-d83fb2f90211",
    "3b555118-da6a-4418-894f-7df1e2096870", // Business Basic
    "f245ecc8-75af-4f8e-b61f-27d8114de5f3", // Business Standard
  ],
};

// https://learn.microsoft.com/en-us/entra/identity/users/licensing-service-plan-reference
const PLAN = {
  EXCHANGE_S_STANDARD: "9aaf7827-d63c-4b61-89c3-182f06f82e5c", // EXCHANGE_S_STANDARD
  EXCHANGE_S_ENTERPRISE: "efb87545-963c-4e0d-99df-69c6916d9eb0", // EXCHANGE_S_ENTERPRISE
  SHAREPOINTSTANDARD: "c7699d2e-19aa-44de-8edf-1736da088ca1", // SHAREPOINTSTANDARD
  SHAREPOINTENTERPRISE: "5dbe027f-2339-4123-9542-606e4d348a72", // SHAREPOINTENTERPRISE
  SHAREPOINTWAC: "e95bec33-7c88-4a70-8e19-b10bd9d0c014", // SHAREPOINTWAC
  TEAMS1: "57ff2da0-773e-42df-b2af-ffb7a2317929", // TEAMS1
  OFFICESUBSCRIPTION: "43de0ff5-c92c-492b-9116-175376d08c38", // OFFICESUBSCRIPTION
  OFFICE_BUSINESS: "094e7854-93fc-4d55-b2c0-3ab5369ebdc1", // OFFICE_BUSINESS
  AAD_PREMIUM: "41781fb2-bc02-4b7c-bd55-b576c07bb09d", // AAD_PREMIUM
  AAD_PREMIUM_P2: "eec0eb4f-6444-4f95-aba0-50c24d67f998", // AAD_PREMIUM_P2
  INTUNE_A: "c1ec4a95-1f05-45b3-a911-aa3fa01094f5", // INTUNE_A
  MCOEV: "4828c8ec-dc2e-4779-b502-87ac9ce28ab7", // MCOEV
  MCOMEETADV: "3e26ee1f-8a5f-4d52-aee2-b81ce45c8f40", // MCOMEETADV
  BI_AZURE_P2: "70d33638-9c74-4d01-bfd3-562de28bd4ba", // BI_AZURE_P2
  ATP_ENTERPRISE: "f20fedf3-f3c3-43c3-8267-2bfdd51c0939", // ATP_ENTERPRISE
  THREAT_INTELLIGENCE: "8e0c0a52-6a6c-4d40-8370-dd62790dcd70", // THREAT_INTELLIGENCE
  MTP: "bf28f719-7844-4079-9c78-c1307898e192", // MTP
  RMS_S_ENTERPRISE: "bea4c11e-220a-4e6d-8eb8-8ea15d019f90", // RMS_S_ENTERPRISE
  RMS_S_PREMIUM: "6c57d4b6-3b23-47a5-9bc9-69f17b4947b3", // RMS_S_PREMIUM
  RMS_S_PREMIUM2: "5689bec4-755d-4753-8b61-40975025187c", // RMS_S_PREMIUM2
  ATA: "14ab5db5-e6c4-4b20-b4bc-13e36fd2227f", // ATA
  ADALLOM_S_DISCOVERY: "932ad362-64a8-4783-9106-97849a1a30b9", // ADALLOM_S_DISCOVERY
  ADALLOM_S_STANDALONE: "2e2ddb96-6af9-4b1d-a3f0-d6ecfd22edb2", // ADALLOM_S_STANDALONE
  WIN10_PRO_ENT_SUB: "21b439ba-a0ca-424f-a6cc-52f954a5b111", // WIN10_PRO_ENT_SUB
};

const webOffice = [
  PLAN.EXCHANGE_S_STANDARD,
  PLAN.SHAREPOINTSTANDARD,
  PLAN.SHAREPOINTWAC,
  PLAN.TEAMS1,
];
const enterpriseOffice = [
  PLAN.EXCHANGE_S_ENTERPRISE,
  PLAN.SHAREPOINTENTERPRISE,
  PLAN.SHAREPOINTWAC,
  PLAN.TEAMS1,
  PLAN.OFFICESUBSCRIPTION,
  PLAN.ATP_ENTERPRISE,
];
const ems = [
  PLAN.AAD_PREMIUM,
  PLAN.INTUNE_A,
  PLAN.RMS_S_ENTERPRISE,
  PLAN.RMS_S_PREMIUM,
];

const REQUIRED_PLANS: Record<string, readonly string[]> = {
  // Exchange Online P1
  "4b9405b0-7788-4568-add1-99614e613b69": [PLAN.EXCHANGE_S_STANDARD],
  // Exchange Online P2
  "19ec0d23-8335-4cbd-94ac-6050e30712fa": [PLAN.EXCHANGE_S_ENTERPRISE],
  // Entra ID P1
  "078d2b04-f1bd-4111-bbd4-b4b1b354cef4": [PLAN.AAD_PREMIUM],
  // Entra ID P2
  "84a661c4-e949-4bd2-a560-ed7766fcaf2b": [
    PLAN.AAD_PREMIUM,
    PLAN.AAD_PREMIUM_P2,
  ],
  // Intune Plan 1
  "061f9ace-7d42-4136-88ac-31dc755f143f": [PLAN.INTUNE_A],
  // Teams Phone
  "e43b5b99-8dfb-405f-9987-dc307f34bcbd": [PLAN.MCOEV],
  // Audio Conferencing
  "0c266dff-15dd-4b49-8397-2bb16070ed52": [PLAN.MCOMEETADV],
  // Power BI Pro
  "f8a1db68-be16-40ed-86d5-cb42ce701560": [PLAN.BI_AZURE_P2],
  // Defender for Office 365 P1
  "4ef96642-f096-40de-a3e9-d83fb2f90211": [PLAN.ATP_ENTERPRISE],
  // Defender for Office 365 P2
  "3dd6cf57-d688-4eed-ba52-9e40b5468c3e": [
    PLAN.ATP_ENTERPRISE,
    PLAN.THREAT_INTELLIGENCE,
    PLAN.MTP,
  ],
};

const BUNDLE_REQUIRED_PLANS: Record<string, readonly string[]> = {
  // Office 365 E1
  "18181a46-0d4e-45cd-891e-60aabd171b4e": [...webOffice],
  // Office 365 E3
  "6fd2c87f-b296-42f0-b197-1e91e994b900": [...enterpriseOffice],
  // Office 365 E5
  "c7df2760-2c81-4ef7-b578-5b5392b571df": [
    ...enterpriseOffice,
    PLAN.MCOEV,
    PLAN.MCOMEETADV,
    PLAN.BI_AZURE_P2,
    PLAN.THREAT_INTELLIGENCE,
    PLAN.MTP,
  ],
  // EMS E3
  "efccb6f7-5641-4e0e-bd10-b4976e1bf68e": [...ems, PLAN.ADALLOM_S_DISCOVERY],
  // EMS E5
  "b05e124f-c7cc-45a0-a6aa-8cf78c946968": [
    ...ems,
    PLAN.AAD_PREMIUM_P2,
    PLAN.RMS_S_PREMIUM2,
    PLAN.ATA,
    PLAN.ADALLOM_S_STANDALONE,
  ],
  // Microsoft 365 E3
  "05e9a617-0261-4cee-bb44-138d3ef5d965": [
    ...enterpriseOffice,
    ...ems,
    PLAN.ADALLOM_S_DISCOVERY,
    PLAN.WIN10_PRO_ENT_SUB,
  ],
  // Business Basic
  "3b555118-da6a-4418-894f-7df1e2096870": [...webOffice],
  // Business Standard
  "f245ecc8-75af-4f8e-b61f-27d8114de5f3": [...webOffice, PLAN.OFFICE_BUSINESS],
};

// The enterprise suites provide higher plans for these services. Business
// Premium uses the standard Exchange and SharePoint plans.
const enterpriseUpgrades: Record<string, string> = {
  [PLAN.EXCHANGE_S_STANDARD]: PLAN.EXCHANGE_S_ENTERPRISE,
  [PLAN.SHAREPOINTSTANDARD]: PLAN.SHAREPOINTENTERPRISE,
};
const e5Upgrades: Record<string, string> = {
  ...enterpriseUpgrades,
  [PLAN.ADALLOM_S_DISCOVERY]: PLAN.ADALLOM_S_STANDALONE,
};

export function suiteCoversSku(
  suiteSkuId: string,
  suiteDisabledPlans: readonly string[] | null | undefined,
  redundantSkuId: string,
  redundantDisabledPlans: readonly string[] | null | undefined,
): boolean {
  const suite = suiteSkuId.toLowerCase();
  const redundant = redundantSkuId.toLowerCase();
  if (!OVERLAP_MAP[suite]?.includes(redundant) || !suiteDisabledPlans)
    return false;
  if (suiteDisabledPlans.length === 0) return true;
  const bundleRequired = BUNDLE_REQUIRED_PLANS[redundant];
  const required = bundleRequired ?? REQUIRED_PLANS[redundant];
  if (!required) return false;
  const upgrades =
    suite === "06ebc4ee-1bb5-47dd-8120-11324bc54e06" // Microsoft 365 E5
      ? e5Upgrades
      : suite === "cbdc14ab-d96c-4c30-b9f4-6ada7cdc1d46" // Business Premium
        ? {}
        : enterpriseUpgrades;
  const disabled = new Set(
    suiteDisabledPlans.map((plan) => plan.toLowerCase()),
  );
  if (!required.every((plan) => !disabled.has(upgrades[plan] ?? plan)))
    return false;
  if (!bundleRequired) return true;

  // The curated bundle list omits some services. Require every plan disabled
  // in the suite to also be disabled in the standalone bundle.
  const redundantDisabled = new Set(
    redundantDisabledPlans?.map((plan) => plan.toLowerCase()),
  );
  return suiteDisabledPlans.every((plan) =>
    redundantDisabled.has(plan.toLowerCase()),
  );
}
