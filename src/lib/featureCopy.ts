import type { Feature } from "~/server/entitlement";

export type FeatureCopy = {
  label: string;
  /** One sentence for the lock panel. */
  description: string;
};

/** Record<Feature, ...> makes a new Feature without copy a compile error. */
export const FEATURE_COPY: Record<Feature, FeatureCopy> = {
  signedDpa: {
    label: "Signed data processing agreement",
    description:
      "A data processing agreement (AVV) signed with your company, in German or English.",
  },
  history24: {
    label: "24 months of history",
    description:
      "Waste history and trends go back 24 months instead of the 12 months every workspace keeps.",
  },
  savingsLedger: {
    label: "Savings ledger",
    description:
      "Track reclaimed licenses, monthly savings and how much spend uses your prices.",
  },
  renewalPlans: {
    label: "Renewal savings plan",
    description:
      "For every upcoming renewal, the seats to renew, the seats to cut and the yearly savings, with reminder emails 90, 60 and 30 days before annual and multi-year renewals and a calendar (.ics) export.",
  },
  execReport: {
    label: "Executive savings report",
    description:
      "A one-page PDF for finance and leadership: license spend, open waste, realized savings, renewal actions for the next 90 days and a 6-month trend. Share it with a read-only link or email it to finance every month.",
  },
  reclaim: {
    label: "One-click reclaim",
    description:
      "Remove unused Microsoft 365 licenses from LicenseMeter with approval and a 14-day undo, through a separate opt-in app. The Microsoft 365 connector stays read-only.",
  },
  rightSizing: {
    label: "Priced license right-sizing",
    description:
      "See which users could move to a smaller Microsoft 365 suite or keep using Copilot Chat without a paid add-on, with evidence and estimated monthly savings.",
  },
  mcp: {
    label: "MCP server",
    description:
      "A read-only MCP server that lets an AI assistant query your waste, findings and trends.",
  },
  chatAlerts: {
    label: "Teams, Slack & webhook alerts",
    description:
      "Send new waste findings and reclaim approval requests to Microsoft Teams, Slack or a signed custom webhook.",
  },
  metering: {
    label: "Windows Software Metering",
    description:
      "See when selected Windows applications were last launched, read live from your Intune Remediations results.",
  },
  whiteLabel: {
    label: "White-label reports",
    description: "PDF reports carry your own logo and brand colour.",
  },
  portfolioAlerts: {
    label: "Portfolio alerts",
    description:
      "One set of alerts covers every client tenant, instead of one workspace at a time.",
  },
  mspTeam: {
    label: "One team across all covered tenants",
    description:
      "Invite a colleague once and they can open every tenant your plan covers, without an invitation per workspace.",
  },
};

export const featureCopy = (feature: Feature): FeatureCopy =>
  FEATURE_COPY[feature];
