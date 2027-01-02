import { publicSiteUrl } from "~/env";
import { BLOG_POSTS } from "~/lib/blog";
import { CONNECTOR_GUIDES } from "~/lib/connectorGuides";
import { BACKUP_RETENTION_DAYS } from "~/lib/retention";
import { SITE_DEFINITION } from "~/lib/site";
import {
  ENTERPRISE_INCLUDED_TENANTS,
  ENTERPRISE_PRICE_YEAR,
} from "~/lib/pricing";
import { SLA_TERMS, formatPct } from "~/lib/sla";
import { HEAD_TO_HEAD, ROUNDUPS } from "~/lib/compare/registry";

/* Read the public origin at request time for self-hosted Docker images. */
export const dynamic = "force-dynamic";

export function GET(): Response {
  const base = publicSiteUrl();
  const body = `# LicenseMeter

> ${SITE_DEFINITION}

Official website: ${base}/ (documentation at https://docs.licensemeter.com/). LicenseMeter is a hosted web application you sign in to with a Microsoft account, operated by Ugurlabs UG and maintained by Ugur Koc, Microsoft MVP for Intune and Security Copilot. An MIT-licensed self-hosted edition (Docker) is also available; this file describes the hosted service. Key facts:

- Read-only core: the Microsoft 365 connector app holds only read permissions (User.Read.All, AuditLog.Read.All, Reports.Read.All, LicenseAssignment.Read.All, ReportSettings.Read.All, GroupMember.Read.All) and cannot change the tenant. On every plan, remediation can be a generated PowerShell script that admins review and run themselves. The optional Software Metering app is separate and can only create, assign or update LicenseMeter's own Intune collector package, after an Admin confirms.
- One-click reclaim (every paid plan, off until a workspace Owner connects it): LicenseMeter can remove unused Microsoft 365 licenses itself, through a separate opt-in Microsoft app that holds exactly one Microsoft Graph application permission, LicenseAssignment.ReadWrite.All. It removes only licenses assigned directly to a user, only after an approved request (approved by a different admin or owner by default, or by the requesting admin alone if the Owner chooses one-admin approval), re-reads each user from Microsoft right before removing, and every removal can be undone for 14 days while reclaim stays connected. It changes nothing without an approved request. Documentation: https://docs.licensemeter.com/findings/reclaim/
- Never reads content: no mailboxes, files or messages. License assignments, sign-in activity and usage metadata only.
- EU data residency (Postgres, Frankfurt); deleting a workspace removes all synced data from the live database immediately. Copies in the database provider's daily backups expire after ${BACKUP_RETENTION_DAYS} days.
- AI seats and API spend: daily OpenAI and Anthropic API costs in USD through read-only use of an admin key, and ChatGPT and Claude subscription seats from a pasted member list, matched against Microsoft Entra ID and priced from the workspace price book. ChatGPT and Claude seats do not sync automatically, and prompts and responses are never read. Guide: ${base}/blog/track-chatgpt-claude-seats-api-spend
- Free for every workspace: all connectors, waste rules, continuous monitoring, reports and exports, with no time limit. MSP portfolios are free too. The optional Pro and MSP plans add one-click reclaim, support by email, a signed DPA (AVV), an MCP server, Windows Software Metering through Intune and 24 months of waste history. MSP covers client tenants of a service provider. Enterprise covers tenants an organization owns itself (${ENTERPRISE_INCLUDED_TENANTS} included, from EUR ${ENTERPRISE_PRICE_YEAR} per year) and adds priority support and procurement help. On MSP and Enterprise, one shared team can open every covered tenant.
- Renewal planning: every workspace can record contract dates and notice periods. When upcoming renewals have paid seats to cut and their decision deadline has not passed, the Free plan shows one combined number for them. The Pro and MSP plans add a renewal savings plan: the seats to renew and to cut for upcoming paid renewals with enough data, estimated yearly savings where prices allow it, a calendar export and reminder emails. Saving a renewal never changes a subscription. Guide: ${base}/blog/microsoft-365-license-review-before-renewal
- Availability: paid plans carry a ${formatPct(SLA_TERMS.availabilityTargetPct, "en")} monthly availability target with service credits, set out in the Service Level Agreement (see below).
- Works with and without Entra ID P1: detection falls back to Microsoft 365 usage reports when precise sign-in timestamps are unavailable.

## Pages

- [Home](${base}/): product overview, live demo entry and the free waste scan
- [About](${base}/about): what LicenseMeter is (a hosted SaaS product with its official website at licensemeter.com), who operates it and what it changes in a tenant
- [Pricing](${base}/pricing): the Free, Pro, MSP and Enterprise plans with prices, a feature comparison and the two ways to buy (German version at ${base}/de/pricing)
- [Blog](${base}/blog): product announcements (${BLOG_POSTS.map((p) => p.title).join("; ")})
- [For MSPs](${base}/msp): portfolio view across client tenants, consultant consent flow, per-client price books and QBR-ready reports
- [ROI calculator](${base}/roi): estimate the monthly license waste for a tenant by seat count and per-seat cost, computed entirely in the browser
- [Waste patterns](${base}/waste): explainer per detection rule (disabled accounts still licensed, never active, inactive 90+ days, unassigned seats, unused Copilot, licensed guests) with manual PowerShell detection and how LicenseMeter automates it
- [Sample report](${base}/sample-report): what a first scan surfaces, walked through on the synthetic demo tenant (clearly labeled; not a customer story)
- [Compare](${base}/compare): every comparison below, plus head-to-heads with ${HEAD_TO_HEAD()
    .map((p) => p.name)
    .join(
      ", ",
    )}; each states where the other product is stronger and links a source for every claim (German version at ${base}/de/compare)
${ROUNDUPS.map((r) => `- [${r.title.en}](${base}/compare/${r.slug}): ${r.description.en}`).join("\n")}
- [vs PowerShell audit](${base}/compare/powershell-audit): honest comparison of a manual Get-MgUser/Get-MgSubscribedSku audit with continuous joined-signal detection
- [vs the M365 admin center](${base}/compare/m365-admin-center): is the admin center enough to find wasted licenses? What it shows at no extra charge, what is left to you, and when a license tool helps (estimated monthly cost of waste, nightly checks without exports, several tenants)
- [vs Excel tracking](${base}/compare/excel-license-tracking): why license spreadsheets go stale and what live sync plus activity-joined findings add
- [Security](${base}/security): granted scopes, stored data, residency, subprocessors, DPA
- [Trust Center](${base}/trust-center): how data is accessed, where it lives, who processes it, retention, the security program, vulnerability management, incident response, business continuity, sub-processor certifications and the documents behind it (German version at ${base}/de/trust-center)
- [Service Level Agreement](${base}/sla): availability target, service credits, support hours and response times for paid plans (German version at ${base}/de/sla)
- [DPA](${base}/dpa): pre-signed Art. 28 GDPR data processing agreement, downloadable in English and German (German version at ${base}/de/dpa)
- [FAQ](${base}/faq): the questions IT and security teams ask before granting admin consent
- [Connectors](${base}/connectors): step-by-step setup guides for all ${CONNECTOR_GUIDES.length} connectors (${CONNECTOR_GUIDES.map((g) => g.name).join(", ")})
- [Support](${base}/support): contact the Ugurlabs team through the support form or by email
- [MCP server docs](https://docs.licensemeter.com/mcp/): connect Claude, GitHub Copilot or another MCP client to a Pro or MSP workspace with a read-only token, and the four tools it offers
`;
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
