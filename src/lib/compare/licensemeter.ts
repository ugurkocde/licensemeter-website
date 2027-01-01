import { CONNECTOR_GUIDES } from "~/lib/connectorGuides";
import { SUPPORTED_CURRENCIES } from "~/lib/currency";

/**
 * What the comparison pages say about LicenseMeter itself. Every compare
 * page and every feature table reads its LicenseMeter cells from here, so a
 * shipped feature or a changed default is one edit in one file.
 *
 * Where a claim depends on the product, it is derived from the code that
 * defines it (the connector guides, the currency list) rather than typed out,
 * so the marketing copy cannot drift from what the app does.
 */

/** "A, B and C" */
export const listJoin = (items: readonly string[], and = "and"): string =>
  items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} ${and} ${items.at(-1)}`;

/** Every connector beyond Microsoft 365, in the order the guides list them. */
export const NON_MICROSOFT_CONNECTORS: readonly string[] =
  CONNECTOR_GUIDES.filter((g) => g.slug !== "microsoft").map((g) => g.name);

/** GitHub reports logins, not email addresses, so its seats have no Entra ID match. */
const ENTRA_MATCHED_CONNECTORS: readonly string[] = CONNECTOR_GUIDES.filter(
  (g) => g.slug !== "microsoft" && g.slug !== "github",
).map((g) => g.name);

/** "EUR, USD, GBP and 8 more" */
const currencySummary = (lead: number): string =>
  `${SUPPORTED_CURRENCIES.slice(0, lead).join(", ")} and ${
    SUPPORTED_CURRENCIES.length - lead
  } more`;

export const CURRENCY_SUMMARY = currencySummary(3);

/** LicenseMeter cells shared by the comparison tables. */
export const LICENSEMETER_CLAIMS = {
  cost: "Free for every tenant, including continuous monitoring and exports.",
  costFigures: `Priced findings carry a monthly cost from an editable per-tenant price book, prefilled with list-price estimates, in your workspace currency (${CURRENCY_SUMMARY}). Right-sizing recommendations price a target license your tenant does not own from the catalog list estimate. A few informational notices, such as disabled service plans or aggregate Microsoft 365 inactivity counts when report names are concealed, carry no price. Aggregate Copilot inactivity can still carry an estimated cost.`,
  perUserJoin:
    "With the live connector, one nightly sync joins directory status, license assignments and the sign-in, Exchange, OneDrive, SharePoint, Teams, Copilot and Microsoft 365 apps activity your tenant makes available into a single per-user picture. Usage per person needs visible user names in Microsoft's reports.",
  cadence:
    "Nightly and manual sync with the live connector, a list of recent syncs, a weekly digest with the waste number and the largest open findings, and an optional monthly PDF report.",
  findingsWorkflow:
    "Findings persist across syncs with an acknowledge and reopen workflow, so the seats you have already handled stay handled.",
  financeHandoff:
    "One CSV of all findings with owner, rule and monthly cost, current as of the last sync and written for the finance side of the renewal conversation.",
  offboarding:
    "Disabled accounts still holding paid seats surface automatically as findings, including connected-app seats matched to the same accounts, with an estimated monthly cost where a price is available.",
  remediation:
    "Generates the PowerShell remediation script for the seats you choose. Your IT reviews and runs it. The Microsoft 365 connector holds no write permission; on hosted Pro and MSP and in self-hosted installations an Owner can optionally connect one-click reclaim, a separate app that removes directly assigned licenses only after an approved request, with a 14-day undo.",
  beyondMicrosoft: `Connectors match seats or members from ${listJoin(ENTRA_MATCHED_CONNECTORS)} against Entra ID. For OpenAI and Anthropic these are API console members. ChatGPT and Claude seats come from the latest member list you import. GitHub Copilot seats are checked for stale or missing activity instead.`,
} as const;

export type LicenseMeterClaim = keyof typeof LICENSEMETER_CLAIMS;
