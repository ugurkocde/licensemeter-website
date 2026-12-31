import type { WasteRuleId } from "~/server/types";
import { DEMO_FIGURES, demoEuros } from "~/lib/demoFigures";

/**
 * One indexable explainer per Microsoft 365 waste-detection rule, rendered at
 * /waste/<slug>. Every claim is grounded in the codebase: the signal column of
 * the README rules table, the thresholds exported from
 * ~/server/waste/engine.ts (30-day never-active grace, 90-day default
 * inactivity window, 60-day Copilot window, the shelfware exemptions), the
 * graceful-degradation section of the README and the read-only scopes in
 * ~/lib/scopes.ts. Euro figures come exclusively from DEMO_FIGURES, which
 * demoFigures.test.ts recomputes from the demo fixtures and the rules engine.
 * PowerShell snippets were verified against Microsoft Learn (Get-MgUser
 * advanced queries, the signInActivity filter, Get-MgSubscribedSku and the
 * beta getMicrosoft365CopilotUsageUserDetail report).
 */

export type WasteExplainer = {
  slug: string;
  rule: WasteRuleId;
  /** Short name used in index cards, breadcrumbs and cross-links. */
  name: string;
  metaTitle: string;
  metaDescription: string;
  h1: string;
  intro: string;
  /** One-line teaser for the /waste index cards. */
  summary: string;
  what: { heading: string; paragraphs: string[] };
  manual: {
    heading: string;
    intro: string;
    snippet: string;
    notes: string[];
  };
  automatic: { heading: string; paragraphs: string[] };
  cost: { heading: string; paragraphs: string[] };
  further?: { label: string; href: string; note?: string }[];
};

export const WASTE_EXPLAINERS: WasteExplainer[] = [
  {
    slug: "disabled-accounts-still-licensed",
    rule: "disabled_account_with_license",
    name: "Disabled account still licensed",
    metaTitle: "Find disabled Microsoft 365 users still licensed",
    metaDescription:
      "One Get-MgUser query lists every disabled Entra ID account that still holds a Microsoft 365 license, why the leak happens and what each seat costs.",
    h1: "Disabled accounts that still hold Microsoft 365 licenses",
    further: [
      {
        label: "How to remove licenses from disabled Microsoft 365 users",
        href: "/blog/remove-license-from-disabled-user",
      },
      {
        label: "Microsoft 365 license management tools compared",
        href: "/compare/best-microsoft-365-license-management-tools",
      },
      { label: "LicenseMeter vs CIPP", href: "/compare/cipp" },
    ],
    intro:
      "To find disabled Microsoft 365 accounts that still consume paid licenses, list users where accountEnabled is false and assignedLicenses/$count ne 0 with Microsoft Graph: Get-MgUser -All with ConsistencyLevel eventual and a count request, using the User.Read.All scope (snippet below), then select assignedLicenses to exclude free and trial SKUs against your subscriptions. The Microsoft 365 admin center has no built-in view of disabled-but-licensed users (custom filters on Users > Active users check a specific product license, not any license). Check group assignments and mailbox or OneDrive retention first: removing a license frees the seat, but lowers your bill only when the subscription count is reduced, and many subscriptions allow a reduction only shortly after purchase or at renewal (resellers reduce reseller subscriptions). LicenseMeter's nightly read-only sync flags non-excluded disabled accounts with non-free licenses and prices them from your editable price book, excluding free SKUs and trial seats. The classic offboarding leak: someone leaves, IT disables the Entra ID account, and the Microsoft 365 licenses stay assigned. The person can no longer sign in, but the seat keeps billing every month until someone notices.",
    summary:
      "The offboarding leak: accountEnabled is false, the licenses stay assigned, the seat keeps billing.",
    what: {
      heading: "Why disabled accounts keep their licenses",
      paragraphs: [
        "Disabling an account and unassigning its licenses are two separate operations in Microsoft 365, and offboarding checklists usually stop at the first. Setting accountEnabled to false blocks sign-in immediately, which is the security-critical step, so it happens reliably. License removal is a billing concern with no security urgency, so it slips: it belongs to a different team, a different runbook or a different quarter.",
        "Group-based licensing makes the leak stickier. If the license came from a group assignment, it stays until the account is removed from the group, and disabled accounts are rarely purged from license groups. The admin center offers no built-in view of disabled-but-licensed users, so leavers accumulate quietly, one or two per departure, until the renewal forces a recount.",
      ],
    },
    manual: {
      heading: "Detect it manually",
      intro:
        "With the Microsoft Graph PowerShell SDK, one filtered query lists every disabled account that still holds at least one license:",
      snippet: `Connect-MgGraph -Scopes 'User.Read.All'
$p = @{
  Filter           = 'accountEnabled eq false and assignedLicenses/$count ne 0'
  ConsistencyLevel = 'eventual'
  CountVariable    = 'c'
  All              = $true
}
Get-MgUser @p | Select-Object DisplayName, UserPrincipalName`,
      notes: [
        "The assignedLicenses/$count clause is a Graph advanced query: it only works with ConsistencyLevel eventual and a count request, which is what the splatted parameters provide.",
        "The output is a list of names. Mapping each account's SKUs to what the seats actually cost, and re-running the check next month, is still on you.",
      ],
    },
    automatic: {
      heading: "How LicenseMeter detects it",
      paragraphs: [
        "The nightly read-only sync pulls every directory user with its enabled state and license assignments (the User.Read.All application permission, read-only like the other connector scopes). The rule fires when accountEnabled is false and the account holds at least one license, and the finding is priced at the sum of every SKU the account still carries.",
        "The engine evaluates this rule first and then skips the account, so a disabled leaver is never double-counted by the inactivity rules. Because the signal is pure directory data, this detection works in every tenant: it needs no Entra ID P1 and is unaffected by concealed report names, Microsoft's default since 2021.",
      ],
    },
    cost: {
      heading: "What it costs",
      paragraphs: [
        "Every finding carries the full monthly cost of the SKUs the disabled account holds, taken from an editable per-tenant price book prefilled with list-price estimates, because there is no Microsoft API for your negotiated prices.",
        `In the ${DEMO_FIGURES.users}-person sample tenant, ${DEMO_FIGURES.leaverCount} disabled accounts still hold licenses; accounts disabled in the directory but still licensed add up to € ${demoEuros(DEMO_FIGURES.byCategory.leavers)} a month across Microsoft 365 and connected apps.`,
      ],
    },
  },
  {
    slug: "licensed-but-never-active",
    rule: "never_active",
    name: "Licensed but never active",
    metaTitle: "Microsoft 365 licenses assigned to users who were never active",
    metaDescription:
      "How Microsoft 365 seats go unused, how to spot empty signInActivity, and how LicenseMeter flags never-active users after a 30-day grace period.",
    h1: "Licensed users who were never active",
    intro:
      "To check whether a Microsoft 365 user has a license but has never used it, query /users across all pages in Microsoft Graph with $select for assignedLicenses, createdDateTime and signInActivity, and cross-check Exchange, OneDrive, SharePoint and Teams last-activity dates in the Microsoft 365 Active Users usage report. Reading those user and sign-in fields requires a Microsoft Entra ID P1 or P2 license in the tenant plus User.Read.All and AuditLog.Read.All permissions (and Reports.Read.All for Graph usage reports, with unconcealed user names enabled for per-user rows). On signInActivity, lastSignInDateTime only records interactive sign-in attempts (including failed ones) since April 2020, so also check lastNonInteractiveSignInDateTime (retained since May 2020) and lastSuccessfulSignInDateTime (successful sign-ins recorded from December 1, 2023, without backfill). An omitted signInActivity or blank timestamp can also mean a sign-in before those cutoffs or a brand-new account, so compare createdDateTime before acting. LicenseMeter joins available Entra interactive and non-interactive sign-in attempt timestamps with identifiable Exchange, OneDrive, SharePoint, Teams and Copilot usage reports into one last-activity timestamp per user. An enabled non-guest account (unless excluded or holding only known free SKUs) with no observed activity that is at least 30 days old is flagged as a never-active review candidate, with monthly cost estimated across its assigned SKUs from your editable price book (excluding known free SKUs and trial seats). Without Entra ID P1, per-user detection falls back to identifiable usage reports; if report names are concealed too, per-user inactivity rules are skipped and an unpriced aggregate finding reports any users with no workload activity. The core Microsoft 365 connector is read-only; admins can review and run a generated PowerShell script, or on Pro and MSP an Owner can opt in to a separate app for approved one-click reclaim of directly assigned licenses.",
    summary:
      "Seats assigned ahead of onboarding or by a group rule where the user never signed in at all.",
    what: {
      heading: "Where never-active seats come from",
      paragraphs: [
        "Licenses get assigned ahead of onboarding for a start date that moved, for a project that fizzled before kickoff, or by an over-broad group rule that licenses everyone in a department including service and test accounts. The user object exists, the license is consumed, and from the billing side the seat is indistinguishable from a productive one.",
        "Nothing cleans these up on its own. The account never appears in sign-in logs, so activity-based reports simply omit it, and the license report shows it as assigned, which reads as fine. Unless someone explicitly asks which licensed accounts have never been active, the seat renews forever.",
      ],
    },
    manual: {
      heading: "Detect it manually",
      intro:
        "With Entra ID P1 you can read each user's signInActivity through Graph PowerShell and look for licensed accounts where it is empty:",
      snippet: `Connect-MgGraph -Scopes 'User.Read.All', 'AuditLog.Read.All'
Get-MgUser -All -Property 'displayName,userPrincipalName,createdDateTime,signInActivity,assignedLicenses' |
  Where-Object {
    $_.AssignedLicenses.Count -gt 0 -and
    -not $_.SignInActivity.LastSignInDateTime
  } | Select-Object DisplayName, UserPrincipalName, CreatedDateTime`,
      notes: [
        "Reading signInActivity requires an Entra ID P1 or P2 license in the tenant plus the AuditLog.Read.All permission; without P1 the property is unavailable and you have to correlate per-workload usage reports instead.",
        "An empty lastSignInDateTime also occurs when the last sign-in predates April 2020, and a brand-new account has not had a fair chance yet: compare createdDateTime before acting on the list.",
      ],
    },
    automatic: {
      heading: "How LicenseMeter detects it",
      paragraphs: [
        "LicenseMeter joins Entra sign-in activity with per-workload usage reports (Exchange, OneDrive, SharePoint, Teams, Copilot) and Microsoft 365 apps usage into one last-activity timestamp per user. The rule fires when a licensed account has no observed activity from any of these sources and the account is at least 30 days old, a grace period that keeps freshly created accounts from being flagged during onboarding.",
        "The rule needs a reliable per-user activity signal. If the tenant has no Entra ID P1, detection falls back to the per-workload usage reports alone; if report names are also concealed, per-user inactivity rules are skipped entirely and an aggregate finding reports how many users show no activity, with a hint on how to enable identifiable report names.",
        "Accounts synced from on-premises Active Directory are marked in the finding. Someone who only signs in to a domain controller leaves no trace in Microsoft 365, so import the sign-in dates from Active Directory or check lastLogonTimestamp there before removing those licenses.",
      ],
    },
    cost: {
      heading: "What it costs",
      paragraphs: [
        "A never-active finding is priced at the full monthly cost of every SKU the account holds, from the per-tenant price book prefilled with list-price estimates and editable to your negotiated rates.",
        `In the ${DEMO_FIGURES.users}-person sample tenant, never-active and long-inactive seats together waste € ${demoEuros(DEMO_FIGURES.byCategory.idle)} a month across Microsoft 365 and connected apps.`,
      ],
    },
  },
  {
    slug: "inactive-licensed-users",
    rule: "inactive_90d",
    name: "Inactive seat",
    metaTitle: "Find inactive Microsoft 365 (Office 365) licenses",
    metaDescription:
      "Find inactive Microsoft 365 users who still hold E3, E5 or other licenses. Review sign-in and workload activity over 90 days and estimate monthly seat costs.",
    h1: "How to find inactive Microsoft 365 licenses",
    further: [
      {
        label: "Find inactive users in Microsoft 365 with PowerShell",
        href: "/blog/find-inactive-users-microsoft-365",
      },
      {
        label: "Check whether E5 assignments need review",
        href: "/blog/check-microsoft-365-e5-assignments",
      },
      {
        label: "Reclaim licenses from deleted users",
        href: "/blog/reclaim-licenses-from-deleted-users",
      },
      {
        label: "Microsoft 365 license management tools compared",
        href: "/compare/best-microsoft-365-license-management-tools",
      },
    ],
    intro:
      "To find Microsoft 365 users with assigned licenses who have been inactive for 90 days, start with licensed accounts in Users > Active users in the Microsoft 365 admin center. Compare each user's Exchange, OneDrive, SharePoint and Teams last activity dates under Reports > Usage > Microsoft 365 apps > Active users with their last successful Entra sign-in. For Microsoft Graph app access, select assignedLicenses and signInActivity on /beta/users, follow all pages, and read lastSuccessfulSignInDateTime. This requires User.Read.All and AuditLog.Read.All application permissions and Microsoft Entra ID P1 or P2. Review licensed accounts whose most recent recorded activity is at least 90 days old, and verify any missing dates separately. LicenseMeter combines available Entra sign-in attempts and workload activity dates to flag review candidates using a 90-day default and estimate their monthly license cost. The core Microsoft 365 connector is read-only. LicenseMeter can generate a script for admins to review and run. On Pro and MSP, an Owner can opt in to one-click reclaim, a separate app that removes directly assigned licenses after approval, with a 14-day undo while the app stays connected and a seat is available.",
    summary:
      "Users whose last sign-in and workload activity are older than your inactivity window, 90 days by default.",
    what: {
      heading: "Why idle seats stay invisible",
      paragraphs: [
        "Inactivity is a join problem. A user can be absent from the sign-in logs but still show up in a mailbox report, or vice versa, so any single report understates or overstates the problem. Judging a seat idle honestly means taking the most recent of the sign-in timestamp and the per-workload last-activity dates, per user, and comparing that against a threshold.",
        "Role changes, long leaves, contractors who rolled off without a leaver process, shared accounts whose purpose ended: none of these disable the account, so the offboarding checks never trigger. The license renews monthly against an account nobody uses.",
      ],
    },
    manual: {
      heading: "Detect it manually",
      intro:
        "With Entra ID P1, Graph supports filtering users by their last sign-in timestamp directly:",
      snippet: `Connect-MgGraph -Scopes 'User.Read.All', 'AuditLog.Read.All'
$cutoff = (Get-Date).AddDays(-90).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
Get-MgUser -All -Filter "signInActivity/lastSignInDateTime le $cutoff" -Property 'displayName,userPrincipalName,signInActivity' |
  Select-Object DisplayName, UserPrincipalName`,
      notes: [
        "Graph does not allow combining the signInActivity filter with other filterable properties, so restricting the list to licensed users happens client-side, and users who never signed in at all are not matched by this filter.",
        "lastSignInDateTime counts interactive sign-in attempts including failed ones; sign-ins are not the whole picture either, so a thorough audit also pulls the Exchange, OneDrive, SharePoint and Teams usage reports and takes the most recent activity per user.",
      ],
    },
    automatic: {
      heading: "How LicenseMeter detects it",
      paragraphs: [
        "The nightly sync joins sign-in activity with the Exchange, OneDrive, SharePoint and Teams usage reports and Microsoft 365 apps usage into a single last-activity timestamp per user. The rule fires when that timestamp is older than the workspace's inactivity window: 90 days by default, adjustable per workspace between 30 and 180 days, and each finding's title states the exact day count.",
        "Detection degrades gracefully instead of failing. Without Entra ID P1, signInActivity is unavailable and inactivity falls back to the per-workload usage reports. If the tenant also conceals report display names, per-user findings are impossible, so the engine emits one aggregate finding stating how many of the tenant's users show no activity, along with the admin-center setting that restores per-user detail.",
      ],
    },
    cost: {
      heading: "What it costs",
      paragraphs: [
        "Each inactive user is priced at the full monthly cost of every SKU they hold, from the editable per-tenant price book prefilled with list-price estimates. That turns a list of stale accounts into a monthly euro figure finance can act on.",
        `In the ${DEMO_FIGURES.users}-person sample tenant, idle and never-active seats together waste € ${demoEuros(DEMO_FIGURES.byCategory.idle)} a month across Microsoft 365 and connected apps.`,
      ],
    },
  },
  {
    slug: "unassigned-microsoft-365-licenses",
    rule: "shelfware",
    name: "Unassigned paid seats",
    metaTitle: "Unassigned Microsoft 365 licenses (shelfware)",
    metaDescription:
      "Find unused Microsoft 365 licenses across a tenant, compare purchased and assigned seats, and check which paid licenses can be reclaimed.",
    h1: "How to find and reclaim unused Microsoft 365 licenses",
    further: [
      {
        label: "Find unassigned Microsoft 365 licenses with PowerShell",
        href: "/blog/find-unassigned-microsoft-365-licenses",
      },
      {
        label: "Reclaim licenses from deleted users",
        href: "/blog/reclaim-licenses-from-deleted-users",
      },
    ],
    intro:
      "To find unassigned paid Microsoft 365 seats, compare total and assigned seats per product under Billing > Licenses. Check Billing > Your products for individual subscriptions, since one product can include both paid and trial seats. In Microsoft Graph PowerShell, Get-MgBetaSubscribedSku returns enabled seats (PrepaidUnits.Enabled) and assigned seats (ConsumedUnits) per SKU. Exclude free SKUs, subtract enabled trial seats from enabled capacity, then subtract assigned seats. Multiply any positive remainder by your monthly contract price per seat to estimate the cost. Confirm the paid seat count before reducing a subscription. An available seat can be reused to avoid a new purchase. To lower your bill, reduce the subscription quantity under your billing terms, keeping enough seats for current assignments. If you bought through a reseller or Microsoft representative, ask them about a reduction. Assigned seats need a separate review. Use Users > Active users and Reports > Usage to check account and workload activity. Usage reports hide user names by default, with the setting under Settings > Org settings > Reports. Reading signInActivity in Microsoft Graph requires Microsoft Entra ID P1 or P2 and AuditLog.Read.All, but the seat inventory check works without sign-in data. Before removing an assignment, check onboarding, leave, group membership, and Exchange and OneDrive retention. A shared mailbox over 50 GB or on litigation hold needs a license. The standard recovery window for a user mailbox without a hold is 30 days after Exchange Online license removal. Check whether Delicensing Resiliency applies. LicenseMeter's read-only Microsoft 365 connector finds unassigned paid seats and flags assigned seats for review, including disabled, never-active and inactive accounts. Admins can review and run a generated PowerShell script for selected assignments. On Pro and MSP, a workspace Owner can connect a separate app for one-click reclaim. It requires approval, rechecks assignments before removal and skips any seat the user receives through a group. You can undo a removal for 14 days while reclaim stays connected and a seat is available.",
    summary:
      "Paid seats without an assignment and how to check whether you can reuse them or reduce your subscription count.",
    what: {
      heading: "Which unused seats can you reclaim?",
      paragraphs: [
        "Start at the subscription level to separate spare paid seats from assigned waste. In the Microsoft 365 admin center, Billing > Licenses shows total and assigned seats per product, while Billing > Your products lists each subscription on its own row so you can compare separate subscriptions of the same product. With Microsoft Graph, subtract consumedUnits from prepaidUnits.enabled per SKU, exclude free and viral SKUs, and subtract enabled trial units before counting paid seats.",
        "Assigned seats that go unused need an account-level review before you unassign them: check disabled accounts, never-active accounts, and accounts inactive beyond your threshold (90 days by default). Each check has its own explainer under Related waste patterns below.",
        "When can you reduce your Microsoft 365 subscription seat count instead of reassigning a seat? You can reassign an available paid seat right away, but unassigning a user does not lower your bill until you remove seats from the subscription under Billing > Your products. You cannot reduce total seats below the number currently assigned. On a Microsoft Customer Agreement (MCA) billing account, recurring billing must be on and you can remove seats only within 7 days of buying or renewing the subscription or, for extra seats bought mid-term, within 7 days of that purchase; after that window, the change appears on the first invoice after the renewal date. On a Microsoft Online Subscription Agreement (MOSA) billing account, you can reduce seats on Your products and Microsoft adjusts the next invoice with prorated charges. If you bought through a partner or a Microsoft representative, ask them to change the count.",
      ],
    },
    manual: {
      heading: "Detect it manually",
      intro:
        "In the Microsoft 365 admin center, compare Billing > Licenses with Billing > Your products. For a repeatable tenant inventory via Microsoft Graph PowerShell, use Get-MgSubscribedSku to compare enabled and assigned units for each SKU. Add -All to follow all pages. The Purchased column below shows enabled units before you screen for free and trial seats.",
      snippet: `Connect-MgGraph -Scopes 'Organization.Read.All'
Get-MgSubscribedSku | Select-Object SkuPartNumber,
  @{ n = 'Purchased'; e = { $_.PrepaidUnits.Enabled } },
  ConsumedUnits,
  @{ n = 'Unassigned'; e = { $_.PrepaidUnits.Enabled - $_.ConsumedUnits } }`,
      notes: [
        "Check the four counts in PrepaidUnits. Use Enabled for the active seat count and review Warning, Suspended, and LockedOut separately. Exclude free and viral SKUs such as WINDOWS_STORE, FLOW_FREE, POWERAPPS_VIRAL, and TEAMS_EXPLORATORY. Check the subscription for trial units and exclude them from the paid count.",
        "Use the related explainers to find licensed accounts that are disabled, inactive, or never active. Before unassigning a seat, check whether it comes from a group and remove any inherited assignment through that group. Confirm mailbox and OneDrive retention needs and whether to convert the mailbox to a shared mailbox first.",
      ],
    },
    automatic: {
      heading: "How LicenseMeter detects and helps reclaim unused seats",
      paragraphs: [
        "The Microsoft 365 connector is read-only, and LicenseMeter does not change your tenant on its own. For unassigned paid seats, LicenseMeter skips SKUs marked free in its catalog, subtracts enabled trial units from enabled prepaid units, then subtracts assigned units, and flags the SKU when unassigned paid seats remain. Findings are review candidates rather than automatic removals.",
        "How can you check purchased, assigned, and unused seats without Entra ID P1? Because unassigned paid seats come from subscription inventory, this check works without Entra ID P1 and is unaffected by concealed usage report names. Alongside the Findings view and license inventory CSV export, the read-only list_licenses MCP tool (Pro and MSP) reports purchased, assigned, and unused seats per product with the monthly price and monthly cost of unused seats.",
        "Does LicenseMeter remove unused Microsoft 365 licenses automatically? No. By default, remediation is a separate admin action such as a generated PowerShell script that your admins review and run themselves. On the Pro and MSP plans, a workspace Owner can optionally connect one-click reclaim through a separate Microsoft app holding LicenseAssignment.ReadWrite.All. It is off until a workspace Owner connects it, requires approval, rechecks every user in Microsoft right before changing anything, removes only directly assigned licenses, and lets you undo each removal for 14 days while reclaim stays connected.",
      ],
    },
    cost: {
      heading: "What it costs",
      paragraphs: [
        "LicenseMeter estimates the monthly cost by multiplying unassigned paid seats by the SKU's monthly price from your editable per-tenant price book, prefilled with list-price estimates. Replace estimates with your contract rates for a tenant-specific total.",
        `In the ${DEMO_FIGURES.users}-person sample tenant, unassigned paid seats waste € ${demoEuros(DEMO_FIGURES.byCategory.shelfware)} a month, the largest single category in the demo workspace.`,
      ],
    },
  },
  {
    slug: "unused-copilot-licenses",
    rule: "copilot_unused",
    name: "Copilot seat unused",
    metaTitle: "Unused Microsoft 365 Copilot licenses",
    metaDescription:
      "Audit assigned Microsoft 365 Copilot licenses and find users who have not used Copilot, in the admin center or with Graph, and see how LicenseMeter flags them.",
    h1: "Unused Microsoft 365 Copilot licenses",
    intro:
      "To audit assigned Microsoft 365 Copilot licenses and find people who have not used Copilot, open the Microsoft 365 admin center, go to Reports > Usage > Microsoft Copilot > Copilot, select the Usage tab and read the per-user last activity table (the report filters over the last 7, 28, 90 or 180 days while per-app last activity dates stay fixed, activity typically appears within 48 hours of the end of the day in UTC, and user names are hidden by default under Settings > Org settings > Reports). Because that table lists anyone licensed for Copilot at any point over the past 180 days even if the license was later removed, cross-check it against current Copilot license assignments, or query Microsoft Graph getMicrosoft365CopilotUsageUserDetail (on /v1.0/copilot/reports or /beta/reports with Reports.Read.All) and join it against assignedLicenses (User.Read.All). LicenseMeter runs this join in a read-only sync: for accounts not already flagged by disabled, guest or general inactivity rules, it flags assigned Copilot seats whose last Copilot activity is more than 60 days old or that have never been used, flags paid seats used only for Copilot Chat in the last 60 days (after a 90-day adoption window) as a separate right-sizing finding (per-user details on Pro and MSP), shows a total count of Copilot seats with no usage when report names are concealed, and prices findings from your editable price book (excluding trial seats), leaving unused-seat removal to an admin-reviewed PowerShell script or optional approved one-click reclaim of directly assigned licenses on Pro and MSP.",
    summary:
      "Copilot add-on seats with no Copilot activity in 60 days, or none ever.",
    what: {
      heading: "Why Copilot seats go idle",
      paragraphs: [
        "Copilot adoption is uneven by nature: some users make it part of every document, others try it for a week and quietly stop. Pilots get provisioned optimistically, rollout waves license whole departments, and the seats of the non-adopters keep billing at full price while their Word and Teams usage looks perfectly healthy.",
        "Ordinary activity monitoring misses this completely. The user signs in daily and uses every workload, so no inactivity rule fires; only the Copilot-specific usage signal reveals that the add-on itself is untouched.",
      ],
    },
    manual: {
      heading: "Detect it manually",
      intro:
        "Microsoft Graph exposes a per-user Copilot usage report (beta) with a last-activity date per Copilot app. Export it and cross-check against your Copilot license assignments:",
      snippet: `Connect-MgGraph -Scopes 'Reports.Read.All'
$uri = 'https://graph.microsoft.com/beta/reports/getMicrosoft365CopilotUsageUserDetail(period=''D90'')?$format=text/csv'
Invoke-MgGraphRequest -Method GET -Uri $uri -OutputFilePath copilot-usage.csv`,
      notes: [
        "The endpoint lives on the beta Graph version and reports a Last Activity Date per user and per Copilot app (Teams, Word, Excel, PowerPoint, Outlook, OneNote, Loop, Copilot Chat).",
        "Since 2021 Microsoft conceals user names in usage reports by default, so the CSV may come back pseudonymized; the setting lives in the Microsoft 365 admin center under Org settings, Reports. You still have to join the report against license assignments yourself.",
      ],
    },
    automatic: {
      heading: "How LicenseMeter detects it",
      paragraphs: [
        "The sync reads the Copilot usage report through the read-only Reports.Read.All permission and joins it against license assignments. The rule fires for any user holding the Copilot SKU whose last Copilot activity is more than 60 days old, or who never used Copilot at all.",
        "If the tenant conceals report names, LicenseMeter reports the total number of Copilot seats with no usage. It prices only the portion that could not already be counted in per-user findings. The settings page explains how to enable identifiable report names to get back to per-user findings.",
      ],
    },
    cost: {
      heading: "What it costs",
      paragraphs: [
        "Each idle Copilot seat is priced at the Copilot add-on's monthly price from the per-tenant price book, prefilled with a list-price estimate and editable to your contract rate. Because the add-on price is high and constant per seat, even a handful of idle seats produces a figure worth acting on.",
        `In the ${DEMO_FIGURES.users}-person sample tenant, unused Copilot seats waste € ${demoEuros(DEMO_FIGURES.byCategory.copilotUnused)} a month.`,
      ],
    },
  },
  {
    slug: "licensed-guest-accounts",
    rule: "licensed_guest",
    name: "Licensed guest account",
    metaTitle: "Guest accounts holding paid Microsoft 365 licenses",
    metaDescription:
      "Why guest accounts end up with paid Microsoft 365 licenses, how to list them with Get-MgUser, and how LicenseMeter flags licensed guests.",
    h1: "Guest accounts holding paid Microsoft 365 licenses",
    further: [
      {
        label: "Find licensed guest users with PowerShell",
        href: "/blog/find-licensed-guest-users-microsoft-365",
      },
    ],
    intro:
      "Guest accounts exist so external people can collaborate in Teams and SharePoint without a seat in your tenant. When a guest ends up holding a paid license anyway, you are paying for an external user who usually should not consume one, and often for a collaboration that ended long ago.",
    summary:
      "External accounts with userType Guest that hold paid licenses from your tenant.",
    what: {
      heading: "How guests end up licensed",
      paragraphs: [
        "Most guest collaboration needs no license assigned in your tenant: sharing settings and the guest's own organization cover the common Teams and SharePoint scenarios. Paid licenses land on guests anyway, through group-based licensing rules that match external accounts, through a manual assignment made to unblock a project, or through a contractor setup that outlived the contract.",
        "Because guests sit outside the joiner-mover-leaver process, nobody offboards them when the engagement ends. The account stays enabled, the license stays assigned, and no internal process ever touches it again.",
      ],
    },
    manual: {
      heading: "Detect it manually",
      intro:
        "A Graph advanced query lists every guest account that holds at least one license:",
      snippet: `Connect-MgGraph -Scopes 'User.Read.All'
$p = @{
  Filter           = 'userType eq ''Guest'' and assignedLicenses/$count ne 0'
  ConsistencyLevel = 'eventual'
  CountVariable    = 'c'
  All              = $true
}
Get-MgUser @p | Select-Object DisplayName, UserPrincipalName, UserType`,
      notes: [
        "Filtering on userType and on assignedLicenses/$count are both Graph advanced-query features, so the ConsistencyLevel eventual header and the count request are required. The single-quoted filter keeps PowerShell from expanding $count, with the inner quotes around Guest doubled.",
        "Review the list before removing anything: a few guest licensing setups are deliberate, such as externally licensed contractors. The point is that each one should be a decision, not a leftover.",
      ],
    },
    automatic: {
      heading: "How LicenseMeter detects it",
      paragraphs: [
        "The directory sync carries each user's userType, and the rule fires when an account with userType Guest holds at least one license. The finding is priced at the sum of every SKU the guest carries.",
        "Like the disabled-account and shelfware rules, this is pure directory data: it works without Entra ID P1 and is unaffected by concealed report names, so licensed guests are caught in every tenant configuration.",
      ],
    },
    cost: {
      heading: "What it costs",
      paragraphs: [
        "Each licensed guest is priced at the full monthly cost of the SKUs assigned to the account, from the editable per-tenant price book prefilled with list-price estimates.",
        `In the ${DEMO_FIGURES.users}-person sample tenant, paid licenses on guest accounts waste € ${demoEuros(DEMO_FIGURES.byCategory.guests)} a month.`,
      ],
    },
  },
];

export const wasteExplainer = (slug: string): WasteExplainer | undefined =>
  WASTE_EXPLAINERS.find((e) => e.slug === slug);
