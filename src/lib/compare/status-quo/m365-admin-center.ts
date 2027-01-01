import { LICENSEMETER_CLAIMS as LM } from "../licensemeter";
import type { StatusQuoComparison } from "../types";

/*
 * Admin-center cells are grounded in Microsoft's own documentation
 * (learn.microsoft.com: activity-reports overview, active-users-ww,
 * assign-licenses-to-users, reports-show-anonymous-user-name,
 * usage-based-billing-overview-copilot-credits, use-cost-mgmt). LicenseMeter
 * cells come from ../licensemeter.ts, except where the dimension only exists
 * on this page.
 */
export const m365AdminCenter: StatusQuoComparison = {
  slug: "m365-admin-center",
  title: "LicenseMeter vs the Microsoft 365 admin center",
  themLabel: "M365 admin center",
  rows: [
    {
      dimension: "Cost",
      them: "Included with every tenant. The only spend is the admin time it takes to walk the reports.",
      licensemeter: LM.cost,
    },
    {
      dimension: "Assignment counts",
      them: "Authoritative. Billing > Licenses is the source of truth for assigned and unassigned seats per product.",
      licensemeter:
        "With the live connector, purchased and assigned seat counts are read nightly from Microsoft Graph. Unassigned paid seats become findings per product, with an estimated monthly cost where a price is available.",
    },
    {
      dimension: "Activity per user",
      them: "Reports > Usage > Microsoft 365 apps > Active users has one row per user, with last active dates and assigned licenses for Exchange, OneDrive, SharePoint, Viva Engage and Teams, and an export. The documented columns have no sign-in dates, Copilot or desktop app activity, or price. Microsoft also documents that you cannot enter one account and get a list of the services it uses.",
      licensemeter: LM.perUserJoin,
    },
    {
      dimension: "User names in reports",
      them: "Concealed by default since September 2021. A Global Administrator can re-enable identifiable names tenant-wide under Org Settings > Reports.",
      licensemeter:
        "Reads the same reports, so the same setting applies. With names concealed, some usage findings are only available as totals. Disabled licensed accounts and licensed guests are still listed by person, and the settings page explains the switch.",
    },
    {
      dimension: "Cost figures",
      them: "License counts and usage counts, with no documented cost per seat attached to either. Copilot > Cost management tracks Copilot Credit spend for usage-billed services, and Billing > Cost management shows invoiced costs by product and service for Microsoft Customer Agreement accounts, but neither is documented to price an idle seat.",
      licensemeter: LM.costFigures,
    },
    {
      dimension: "Cadence and alerts",
      them: "The reports are there when you go and look. Nothing emails you when a new idle seat starts billing.",
      licensemeter: LM.cadence,
    },
    {
      dimension: "Offboarding leaks",
      them: "On the Active users page, a custom filter can combine blocked sign-in with an assigned product license, so you can list blocked users who hold a license you select. You run that check yourself.",
      licensemeter: LM.offboarding,
    },
    {
      dimension: "Finance handoff",
      them: "Usage data, including the Active users report, exports to CSV with names concealed by default. You add the cost from your billing data.",
      licensemeter: LM.financeHandoff,
    },
    {
      dimension: "Remediation",
      them: "Unassign licenses for one user or for several at once, or use scripts you write and maintain yourself.",
      licensemeter: LM.remediation,
    },
    {
      dimension: "Beyond Microsoft 365",
      them: "Stops at the Microsoft bill. Adobe, Zoom, Atlassian, Salesforce and the AI consoles each have their own admin pages.",
      licensemeter: LM.beyondMicrosoft,
    },
  ],
};

type GuideLink = { readonly label: string; readonly href: string };

type GuideTask = {
  readonly find: string;
  readonly where: string;
  readonly leftToYou: string;
  readonly source: GuideLink;
};

type GuideFaq = { readonly q: string; readonly a: string };

type GuideRelated = {
  readonly href: string;
  readonly label: string;
  readonly body: string;
};

type M365AdminCenterGuide = {
  readonly answer: string;
  /** ISO date the Microsoft pages were last read. */
  readonly checkedOn: string;
  readonly intro: string;
  readonly tasksTitle: string;
  readonly tasks: readonly GuideTask[];
  readonly stayWith: readonly string[];
  readonly addTool: readonly string[];
  readonly otherToolsNote: string;
  readonly billNote: { readonly text: string; readonly source: GuideLink };
  readonly faq: readonly GuideFaq[];
  readonly related: readonly GuideRelated[];
};

const LEARN = "https://learn.microsoft.com/en-us/";

export const M365_ADMIN_CENTER_GUIDE: M365AdminCenterGuide = {
  answer:
    "Yes, for a one-time check of one small tenant. Billing > Licenses shows unassigned seats, and the Active users report exports one row per user with last activity dates for five services. User names are hidden until a Global Administrator shows them. A license tool helps when you want an estimated monthly cost for unused seats, the same check every night without exports, or several tenants. LicenseMeter does this through a read-only connector, and its Free plan has no seat limit.",
  checkedOn: "2027-01-01",
  intro:
    "The admin center comes with Microsoft 365 and is the source of truth for license counts. Here is what you can find in it, what is left to you, and when a tool is worth it.",
  tasksTitle: "What you can find without buying anything",
  tasks: [
    {
      find: "Unassigned seats",
      where:
        "Billing > Licenses in the Microsoft 365 admin center. It shows assigned and unassigned licenses per product.",
      leftToYou:
        "Which assigned seats nobody uses is a separate check, and so is their cost.",
      source: {
        label: "Usage reports overview",
        href: `${LEARN}microsoft-365/admin/activity-reports/activity-reports?view=o365-worldwide`,
      },
    },
    {
      find: "Licensed people with no recent activity",
      where:
        "Reports > Usage > Microsoft 365 apps > Active users. One row per user, one export.",
      leftToYou:
        "The columns are last active dates and assigned licenses for Exchange, OneDrive, SharePoint, Viva Engage and Teams. The documented columns have no sign-in dates, Copilot or desktop app activity, or price. User names are hidden by default, and a Global Administrator can show them. You pick the cutoff and read the dates yourself.",
      source: {
        label: "Active users report",
        href: `${LEARN}microsoft-365/admin/activity-reports/active-users-ww?view=o365-worldwide`,
      },
    },
    {
      find: "Unused Copilot seats",
      where:
        "Reports > Usage > Microsoft Copilot > Copilot. The user table has last activity dates per person.",
      leftToYou:
        "The table includes everyone who had a license in the past 180 days, so check who still has one. A blank date is not proof that a seat is unused.",
      source: {
        label: "Copilot usage report",
        href: `${LEARN}microsoft-365/admin/activity-reports/microsoft-365-copilot-usage?view=o365-worldwide`,
      },
    },
    {
      find: "Last sign-in",
      where:
        "Microsoft Entra admin center > Entra ID > Users. Add the Last interactive sign-in time column and filter by date.",
      leftToYou:
        "It counts interactive sign-ins only, and failed attempts count too. The last successful sign-in through Microsoft Graph needs Entra ID P1 or P2. You match the list to your license holders yourself.",
      source: {
        label: "Manage inactive user accounts",
        href: `${LEARN}entra/identity/monitoring-health/howto-manage-inactive-user-accounts`,
      },
    },
    {
      find: "What an unused seat costs",
      where: "Billing > Cost management in the Microsoft 365 admin center.",
      leftToYou:
        "It needs a Microsoft Customer Agreement billing account. It shows cost by product and service, not by idle seat. You work out the cost of unused seats yourself.",
      source: {
        label: "Cost management",
        href: `${LEARN}microsoft-365/commerce/use-cost-mgmt?view=o365-worldwide`,
      },
    },
    {
      find: "Several client tenants",
      where:
        "Microsoft 365 Lighthouse, for managed service providers. Users > Account management > Inactive users.",
      leftToYou:
        "It finds accounts inactive for over six months, based on sign-ins, and shows up to 500 per tenant. Estimate the cost of unused licenses separately.",
      source: {
        label: "Lighthouse inactive users",
        href: `${LEARN}microsoft-365/lighthouse/m365-lighthouse-manage-inactive-users?view=o365-worldwide`,
      },
    },
  ],
  stayWith: [
    "You check one small tenant once, for example before a renewal.",
    "Unassigned seats and a list of last active dates are enough for you.",
    "You are happy to read dates and work out the cost yourself.",
    "You do not need the check to run again on its own.",
  ],
  addTool: [
    "You want an estimated monthly cost for unused seats.",
    "You want the same check every night without exports.",
    "You want sign-in dates, Copilot use and other activity in one view.",
    "You look after several tenants.",
  ],
  otherToolsNote:
    "LicenseMeter is one of several tools for this job. The guide to Microsoft 365 license management tools compares them.",
  billNote: {
    text: "Unassigning a license frees the seat but does not lower the bill. The bill drops when the subscription has fewer licenses. With a Microsoft Customer Agreement, recurring billing must be on, and you can remove licenses within seven days of buying or renewing. If you add seats midterm, you have seven days to remove only the seats you just added. A later reduction shows on the first invoice after renewal.",
    source: {
      label: "Buy or remove licenses",
      href: `${LEARN}microsoft-365/commerce/buy-licenses?view=o365-worldwide`,
    },
  },
  faq: [
    {
      q: "Does the Microsoft 365 admin center show what unused licenses cost?",
      a: "No. Cost management needs a Microsoft Customer Agreement billing account and shows cost by product and service, not by idle seat. You work out the cost of unused seats yourself.",
    },
    {
      q: "Can the admin center show inactive licensed users in one report?",
      a: "In part. The Active users report has user names hidden by default. It has one row per user with last active dates and assigned licenses for Exchange, OneDrive, SharePoint, Viva Engage and Teams, and you can export it. The documented columns have no sign-in dates, Copilot or desktop app activity, or price.",
    },
    {
      q: "Does removing a license lower my Microsoft 365 bill?",
      a: "Not by itself. Unassigning frees the seat, but the bill drops only when the subscription has fewer licenses. With a Microsoft Customer Agreement, recurring billing must be on, and you can remove licenses within seven days of buying or renewing. If you add seats midterm, you have seven days to remove only the seats you just added. A later reduction shows on the first invoice after renewal.",
    },
    {
      q: "Does LicenseMeter replace the Microsoft 365 admin center?",
      a: "No. You still buy and assign licenses there. The Microsoft 365 connector is read-only, and every plan can generate a removal script that your admins review and run. On hosted Pro and MSP, and in self-hosted installations, an Owner can connect a separate app with write permission. It removes only directly assigned licenses, and only after an approved request.",
    },
  ],
  related: [
    {
      href: "/compare/best-microsoft-365-license-management-tools",
      label: "Best Microsoft 365 license management tools",
      body: "How the tools compare, including free ones.",
    },
    {
      href: "/blog/find-unused-microsoft-365-licenses",
      label: "How to find unused Microsoft 365 licenses",
      body: "The steps, with and without a tool.",
    },
    {
      href: "/compare/powershell-audit",
      label: "LicenseMeter vs a PowerShell audit",
      body: "When a script is enough.",
    },
    {
      href: "/blog/lighthouse-inactive-users-license-cleanup",
      label: "Lighthouse inactive users and license cleanup",
      body: "For managed service providers with many tenants.",
    },
  ],
};
