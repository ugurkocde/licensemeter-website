import type { Metadata } from "next";
import Link from "next/link";

import { publicSiteUrl, reverseTrialEnabled } from "~/env";
import { REVERSE_TRIAL_COPY } from "~/lib/reverseTrialCopy";
import { CONNECTOR_SCOPES } from "~/lib/scopes";
import { BACKUP_RETENTION_DAYS } from "~/lib/retention";
import { SUPPORT_MAILTO } from "~/lib/support";
import { socialMetadata } from "~/lib/socialMetadata";

const title = "FAQ";
const description =
  "The questions IT and security teams ask before granting LicenseMeter admin consent: write access, mailbox content, data residency, retention, Entra P1, DPA.";

export const metadata: Metadata = {
  title,
  description,
  ...socialMetadata(`${title} | LicenseMeter`, description, "/faq"),
};

const FAQS = [
  {
    q: "What is LicenseMeter, and where is the official website?",
    a: "LicenseMeter is a hosted SaaS product that finds and prices unused Microsoft 365 and SaaS licenses. Its official website is licensemeter.com (www.licensemeter.com) and its documentation is at docs.licensemeter.com. It is a web application you sign in to with a Microsoft account, operated by Ugurlabs UG, not a script you run yourself. The Free plan has no time limit. An MIT-licensed self-hosted edition (Docker) also exists, with its source on GitHub at ugurkocde/licensemeter-website.",
  },
  {
    q: "Does LicenseMeter automatically remove licenses?",
    a: "No. LicenseMeter never removes a license on its own, and the Microsoft 365 connector cannot change your tenant. On every plan, findings are review candidates and remediation can be a PowerShell script that your admins review and run themselves. On the hosted Pro and MSP plans, an Owner can optionally connect one-click reclaim, a separate Microsoft app that holds exactly one Microsoft Graph application permission, LicenseAssignment.ReadWrite.All. With it, LicenseMeter removes licenses that are assigned directly to a user, only after a request is approved (by a different admin or owner by default, or by the requesting admin alone if the Owner chooses one-admin approval), and every removal can be undone for 14 days while reclaim stays connected. It is off until an Owner connects it. See the reclaim documentation at docs.licensemeter.com/findings/reclaim/.",
  },
  {
    q: "Can LicenseMeter change anything in our tenant?",
    a: "Not through the core application. The Microsoft 365 connector holds read-only application permissions only: User.Read.All, AuditLog.Read.All, Reports.Read.All, LicenseAssignment.Read.All, ReportSettings.Read.All and GroupMember.Read.All. Two optional modules have their own app registration and separate admin consent, and are inactive unless you enable them: Software Metering uses DeviceManagementScripts.ReadWrite.All, solely to create, assign and update LicenseMeter's own Intune Remediation script for software usage metering; and one-click reclaim (Pro and MSP) uses LicenseAssignment.ReadWrite.All, solely to remove directly assigned licenses after an approved request and to restore them on undo. No other write permissions are used. By default, license remediation happens through PowerShell scripts we generate for your admins to review and run themselves.",
  },
  {
    q: "Can you read our email, files or Teams messages?",
    a: "No. The granted scopes cannot access mailbox content, files or messages. Usage reports are consumed as last-activity dates and counts: metadata, never content.",
  },
  {
    q: "Where is our data stored, and for how long?",
    a: `In Postgres in the EU (Frankfurt). Data is kept for as long as the workspace exists, including after a paid plan lapses, except that data synced from Microsoft is deleted after an automatic disconnect. Deleting the workspace in Settings removes all synced data from the live database immediately; copies in the database provider's daily backups expire after ${BACKUP_RETENTION_DAYS} days. You can also revoke the enterprise application in Microsoft Entra ID at any time to stop our access. If syncs fail on five separate days because admin consent is missing, LicenseMeter automatically disconnects Microsoft 365. A successful or partial sync resets the count. The disconnect deletes synced Microsoft data from the live database and removes the Software Metering and one-click reclaim settings that depend on the Microsoft connection. Prices, other connectors and the workspace stay. The same backup expiry period applies.`,
  },
  {
    q: "How are the Adobe, Zoom, Atlassian, Salesforce, OpenAI and Anthropic credentials stored?",
    a: `Encrypted at rest (AES-256-GCM) and used exclusively to read seat assignments, member lists and daily cost totals, never content or prompts. Disconnecting the connector or deleting the workspace removes the credentials from the live database immediately; copies in the database provider's daily backups expire after ${BACKUP_RETENTION_DAYS} days. The security overview lists what each connector stores.`,
  },
  {
    q: "Who in our company can see the data?",
    a: "Only people the workspace owner invites, in the role they assign. A viewer has read-only access to dashboards and exports (built for finance); an admin can also run syncs, edit prices, change settings and invite people; an owner can additionally manage other owners and delete the workspace. Signing in with an account from your tenant grants nothing by itself.",
  },
  {
    q: "Do we need Entra ID P1?",
    a: "No. With P1, LicenseMeter uses precise last-sign-in timestamps. Without it, detection automatically falls back to Microsoft 365 usage reports. The settings page shows exactly which signals are active for your tenant.",
  },
  {
    q: "Some of our users only sign in to on-premises Active Directory. Are they reported as inactive?",
    a: "They can be, because Microsoft 365 does not record sign-ins that only reach a domain controller. LicenseMeter labels these findings as AD-synced, so you know to check before removing a license. Admins can also export the last sign-in dates from Active Directory with a PowerShell command and import them, and a recent date clears the finding. Use of Exchange, OneDrive, SharePoint, Teams, Copilot or the Microsoft 365 apps counts as activity too, when your usage reports show user names.",
  },
  {
    q: "Our usage reports have concealed user names. Does it still work?",
    a: "Yes, with reduced granularity: directory-based findings (disabled accounts, shelfware, guests) stay per-user, usage-based findings become aggregate counts. A Global Admin can enable identifiable report names in the Microsoft 365 admin center; the change is audit-logged.",
  },
  {
    q: "Are you a verified Microsoft publisher?",
    a: "Yes. All LicenseMeter Microsoft apps (the read-only LicenseMeter Connector, the sign-in app, the Software Metering app and the opt-in one-click reclaim app) are publisher verified by Microsoft as Ugurlabs UG (haftungsbeschränkt). Microsoft displays the current verification status directly in the consent dialog, so your admin can confirm it independently of this site.",
  },
  {
    q: "Does connecting really require a Global Administrator?",
    a: `Consent for the connector's Microsoft Graph application permissions can be granted by a Global Administrator or Privileged Role Administrator. An Application Administrator is not sufficient for Graph application permissions, which is a Microsoft platform rule, not ours. An Application Administrator can also run a one-time instant scan with delegated permissions: no standing access, no stored tokens. Larger organizations can delegate consent for exactly LicenseMeter's ${CONNECTOR_SCOPES.length} read-only permissions to a designated role via an app consent policy; the security overview documents the setup. And you can start without any consent at all: the CSV import computes your waste number from two Microsoft 365 admin center exports.`,
  },
  {
    q: "Do you offer a DPA (AVV)?",
    a: "Yes. LicenseMeter acts as a data processor under Art. 28 GDPR. The standard DPA is accepted online on every plan and available before you connect production data. On the Pro and MSP plans we also sign a DPA with your company.",
  },
  {
    q: "Is LicenseMeter really free? What is the catch?",
    a: "There is no catch. LicenseMeter is free to use, including continuous monitoring, nightly syncs, new findings as people join and leave, exports and remediation scripts. The Free plan has no time limit and needs no credit card. The optional Pro and MSP plans add one-click reclaim with approval and a 14-day undo, a savings ledger of realized savings, Software Metering for Windows apps, support by email, a signed DPA (AVV), white-label PDF reports, an MCP server and 24 months of waste history. The pricing page lists what each plan includes.",
  },
  {
    q: "We are an MSP. Can we manage several client tenants?",
    a: `Yes. Each client tenant is its own workspace, and a Global Administrator or Privileged Role Administrator on the client side completes Microsoft's consent dialog, so there are no shared credentials. Once you belong to two or more workspaces, because clients invited you or because you connected them yourself, a portfolio view sorts them by monthly waste, each with its own price book and a PDF waste report for the QBR. Every client workspace and the portfolio are free. See the MSP page for details.`,
  },
] as const;

const BASE = publicSiteUrl();

/** Stable anchor per question so answers can be deep-linked. */
const slugify = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export default function FaqPage() {
  // The free Pro trial's two main questions, only while trials are on.
  const faqs = reverseTrialEnabled()
    ? [...FAQS, ...REVERSE_TRIAL_COPY.en.faq.slice(0, 2)]
    : FAQS;
  return (
    <main className="mx-auto max-w-3xl px-6 pt-6 pb-24">
      <p className="text-brand-text text-xs font-medium tracking-[0.2em] uppercase">
        FAQ
      </p>
      <h1 className="font-display mt-4 text-4xl tracking-tight text-balance">
        The questions that come before consent.
      </h1>

      <h2 id="faq-list-heading" className="sr-only">
        Questions
      </h2>
      <dl
        aria-labelledby="faq-list-heading"
        className="border-line bg-card mt-10 border"
      >
        {faqs.map((item) => (
          <div
            key={item.q}
            id={slugify(item.q)}
            className="border-line scroll-mt-24 border-b px-6 py-5 last:border-b-0"
          >
            <dt className="text-ink font-medium">{item.q}</dt>
            <dd className="text-ink-soft mt-2 text-sm leading-relaxed">
              {item.a}
            </dd>
          </div>
        ))}
      </dl>

      <p className="text-ink-soft mt-8 text-sm">
        Anything missing?{" "}
        <a
          href={SUPPORT_MAILTO}
          className="text-ink hover:text-brand-text font-medium underline underline-offset-4"
        >
          Ask directly
        </a>{" "}
        or read the{" "}
        <Link
          href="/security"
          className="text-ink hover:text-brand-text font-medium underline underline-offset-4"
        >
          security overview
        </Link>
        .
      </p>

      <script
        type="application/ld+json"
        // Static content from the local FAQS const (plus the trial entries
        // while trials are on); "<" escaped so nothing can
        // terminate the script element.
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "FAQPage",
                mainEntity: faqs.map((item) => ({
                  "@type": "Question",
                  name: item.q,
                  acceptedAnswer: { "@type": "Answer", text: item.a },
                })),
              },
              {
                "@type": "BreadcrumbList",
                itemListElement: [
                  {
                    "@type": "ListItem",
                    position: 1,
                    name: "Home",
                    item: BASE,
                  },
                  {
                    "@type": "ListItem",
                    position: 2,
                    name: "FAQ",
                    item: `${BASE}/faq`,
                  },
                ],
              },
            ],
          }).replaceAll("<", "\\u003c"),
        }}
      />
    </main>
  );
}
