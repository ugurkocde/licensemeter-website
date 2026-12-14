import type { Metadata } from "next";

import { SUBPROCESSORS } from "~/lib/dpa";
import { BACKUP_RETENTION_DAYS } from "~/lib/retention";
import { SUPPORT_EMAIL } from "~/lib/support";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How LicenseMeter processes personal data: website visits, sign-in, product data processed on your behalf under Art. 28 GDPR, subprocessors, retention and your rights.",
};

const Section = ({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) => (
  <section className="mt-8">
    <h2 className="text-ink font-medium">{title}</h2>
    <div className="text-ink-soft mt-2 flex flex-col gap-2 text-sm leading-relaxed">
      {children}
    </div>
  </section>
);

export default function PrivacyPolicyPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 pt-6 pb-24">
      <h1 className="font-display text-4xl tracking-tight">Privacy Policy</h1>
      <p className="text-ink-faint mt-3 text-xs">
        Last updated: 11 December 2026
      </p>

      <Section title="1. Controller">
        <p>
          Ugurlabs UG (haftungsbeschränkt)
          <br />
          Fährstraße 217, 40221 Düsseldorf, Germany
          <br />
          Commercial register: Amtsgericht Düsseldorf, HRB 113979
          <br />
          Managing Director: Ugur Koc
          <br />
          Email: {SUPPORT_EMAIL}
        </p>
      </Section>

      <Section title="2. Processing when you visit this website">
        <p>
          When you open this website, our hosting provider (Vercel Inc.)
          processes technically necessary data (IP address, time, page
          requested, user agent) in server logs in order to provide and secure
          the service (Art. 6(1)(f) GDPR). The application runs in EU data
          centers; a data processing agreement including the EU Standard
          Contractual Clauses is in place with Vercel.
        </p>
        <p>
          This website uses session cookies for sign-in and workspace selection.
          See our{" "}
          <a
            href="/cookies"
            className="hover:text-ink underline underline-offset-4"
          >
            Cookie Policy
          </a>{" "}
          for details.
        </p>
        <p>
          For reach measurement we use Vercel Web Analytics, a cookieless method
          that records anonymized page views and clicks on Book a demo buttons,
          including the clicked button’s placement on the site, for aggregated
          statistics (Art. 6(1)(f) GDPR). No cross-device profiles are built and
          no IP addresses are stored.
        </p>
      </Section>

      <Section title="3. Sign-in">
        <p>
          You sign in with a Microsoft work or school account through Microsoft
          Entra ID. There is no other sign-in method and LicenseMeter never sees
          or stores a password. Microsoft receives the sign-in request: which
          application is asking (LicenseMeter), the address to return you to,
          and the three permissions requested (openid, profile, email).
          Microsoft then authenticates you under your organization&rsquo;s own
          rules, including multi-factor authentication.
        </p>
        <p>
          LicenseMeter receives your display name, your username, your email
          address where Microsoft releases it, your Microsoft object ID and your
          tenant ID. Signing in requires no administrator rights and reads
          nothing in your organization&rsquo;s Microsoft 365. This data is
          required to provide the account (Art. 6(1)(b) GDPR).
        </p>
        <p>
          On your first sign-in we also keep the address of the page on this
          website you started from, for example the pricing page, without any
          query parameters. We use it only to see which pages lead people to
          sign up (Art. 6(1)(f) GDPR, our legitimate interest in improving the
          website). It travels inside the short-lived lm_oauth cookie that
          protects the sign-in flow (see the Cookie Policy) and is then stored
          with the sign-in record; no additional cookie or tracking identifier
          is set for it.
        </p>
        <p>
          Microsoft is listed as a subprocessor below. Sessions are then
          maintained by a first-party, HTTP-only cookie set by LicenseMeter (see
          our{" "}
          <a
            href="/cookies"
            className="hover:text-ink underline underline-offset-4"
          >
            Cookie Policy
          </a>
          ).
        </p>
      </Section>

      <Section title="4. Product data (processing on your behalf)">
        <p>
          When an organization connects its Microsoft 365 tenant, LicenseMeter
          processes the following data of the tenant&rsquo;s users on that
          organization&rsquo;s behalf (Art. 28 GDPR): display name, UPN, account
          status, user type, creation date, license assignments, last sign-in
          timestamp and the last activity date per service. Mailbox, file or
          message content is never read; the core application is technically
          limited to read-only permissions. The optional Software Metering
          module, if the organization enables it, uses a separate application
          with one write permission, used solely for LicenseMeter&rsquo;s own
          Intune Remediation script. Optional one-click reclaim on the Pro and
          MSP plans, if the organization connects it, uses another separate
          application with one write permission,
          LicenseAssignment.ReadWrite.All, used solely to remove licenses
          assigned directly to a user after an approved request and to restore
          them on undo.
        </p>
        <p>
          If the organization additionally connects optional connectors,
          LicenseMeter processes, under the same engagement, the following data
          as well: member email addresses and product assignments from Adobe,
          Zoom, Atlassian and Salesforce; console member lists and daily API
          cost totals from OpenAI and Anthropic; and member lists pasted via CSV
          from ChatGPT and Claude.
        </p>
        <p>
          The data is stored in a Postgres database in the EU (Frankfurt region)
          and is retained as described in section 8, including when Microsoft
          365 is disconnected automatically. When the workspace is deleted, the
          data is removed from the live database immediately. Copies in the
          database provider&rsquo;s daily backups expire after{" "}
          {BACKUP_RETENTION_DAYS} days. Where the organization connects its
          Microsoft tenant using its own application registration (&ldquo;bring
          your own&rdquo;), the credentials it supplies are stored encrypted
          (AES-256-GCM) and used solely for the read-only sync; they are never
          logged or disclosed. A data processing agreement (DPA) is provided to
          each organization before production use.
        </p>
      </Section>

      <Section title="4a. Optional Windows Software Metering">
        <p>
          When an organization enables Software Metering, a separate Microsoft
          application requests additional consent. It reads Intune devices and
          apps, and creates or updates LicenseMeter&rsquo;s own collector script
          only when a workspace Admin asks it to. The customer controls the
          Windows detection script, which reports the program file names of
          started apps deployed through its Intune, their last start, the number
          of starts in the last 24 hours, coverage dates and collection health
          to the organization’s own Intune tenant. Its output excludes
          usernames, command lines, file paths and raw event logs. Device-linked
          activity can still relate to employees and requires the organization’s
          review before collection.
        </p>
        <p>
          LicenseMeter does not store these results. It reads them, together
          with device names and identifiers and each app’s per-device install
          status, from Intune when a workspace member views or exports the
          report, and keeps them in server memory for at most five minutes. It
          requests no user names from Intune. Only the metering settings are
          stored: that it is enabled, the selected package, the observation
          period, the consent status, apps left out, program files entered by an
          Admin and the program lists of generated collectors. Disabling
          metering deletes these settings and pending consent requests. The
          organization must separately revoke the app’s consent in Microsoft
          Entra and unassign its collector in Intune.
        </p>
      </Section>

      <Section title="5. Free and paid plans">
        <p>
          The Free plan requires no payment method. Paid plans are bought
          through Microsoft Marketplace or through Polar, which sells them as
          merchant of record. Payment details are entered with and processed by
          those providers; we do not receive or store card details.
        </p>
      </Section>

      <Section title="5a. Free Pro trial">
        <p>
          Workspaces that never had a paid plan can try Pro free for 14 days,
          once per Microsoft Entra tenant. To make sure each tenant gets the
          trial only once, we keep one record per tenant: a keyed one-way hash
          (HMAC) of the tenant ID, when the trial started and ends, whether and
          when it was extended or ended early, and whether it started at the
          first sync or at a sign-in or visit. This record contains no names,
          email addresses or the tenant ID itself, and it is not linked to a
          workspace, so it stays when a workspace is deleted. We keep it for as
          long as the service runs, also after we stop offering the trial,
          because deleting it would let the same tenant start another one. The
          legal basis is our legitimate interest in offering the trial once per
          organization (Art. 6(1)(f) GDPR).
        </p>
        <p>
          Owners and admins of the workspace receive at most five emails about
          the trial: when it starts, five days before the end, on the last day
          and after it ends. Each email has an unsubscribe link, and the emails
          can be switched off under Settings. The weekly digest may mention the
          trial once before it starts, while it runs and for 30 days after it
          ends. Each trial email is logged with its recipient address so it is
          not sent twice. When a trial starts, we receive an internal notice
          with the workspace ID, how the trial started and its end date, and no
          names or email addresses.
        </p>
      </Section>

      <Section title="6. Support conversations">
        <p>
          Messages and contact details you choose to provide through the support
          form or by email are processed to respond to your request.
        </p>
        <p>
          Resend delivers support form submissions by email. Submission limits
          and a hidden spam field help prevent abuse. Where enabled, Cloudflare
          Turnstile additionally verifies submissions. Please do not include
          passwords, access tokens or tenant exports in support messages.
        </p>
        <p>
          Contact {SUPPORT_EMAIL} for questions about or deletion of your
          support request.
        </p>
      </Section>

      <Section title="6a. Demo booking">
        <p>
          The demo booking buttons on this website open a scheduling calendar
          from Cal.com, Inc. (USA) in a dialog. The calendar loads only after
          you click a demo booking button. Before that, no data is sent to
          Cal.com. Without JavaScript, the button opens Cal.com directly. See
          our{" "}
          <a
            href="/cookies"
            className="hover:text-ink underline underline-offset-4"
          >
            Cookie Policy
          </a>{" "}
          for details about the cookie the calendar sets.
        </p>
        <p>
          When you book, Cal.com processes your name, email address, the booking
          details you enter (your chosen time and any notes), and technically
          necessary data such as your IP address on our behalf to schedule the
          demo call and send a confirmation. We use this data only to schedule
          and hold the demo call.
        </p>
        <p>
          The legal basis is Art. 6(1)(b) GDPR (steps taken at your request
          prior to entering into a contract).
        </p>
        <p>
          Cal.com is a US company, so data may be processed in the United
          States. A data processing agreement is in place with Cal.com. Cal.com
          is certified under the EU-U.S. Data Privacy Framework, and the EU
          Standard Contractual Clauses apply where the framework does not cover
          a transfer. For more information, see{" "}
          <a
            href="https://cal.com/privacy"
            className="hover:text-ink underline underline-offset-4"
            target="_blank"
            rel="noopener noreferrer"
          >
            Cal.com&apos;s privacy policy
          </a>
          .
        </p>
      </Section>

      <Section title="7. Subprocessors">
        <p>
          We engage the following subprocessors to process personal data on your
          behalf:
        </p>
        <ul className="flex flex-col gap-1.5">
          {SUBPROCESSORS.map((sp) => (
            <li key={sp.name} className="flex gap-2.5">
              <span aria-hidden="true" className="text-moss mt-0.5">
                ·
              </span>
              <span>
                <span className="text-ink">{sp.name}</span>: {sp.purpose},{" "}
                {sp.location} ({sp.basis}).
              </span>
            </li>
          ))}
        </ul>
        <p>
          The current list is part of the{" "}
          <a
            href="/dpa"
            className="hover:text-ink underline underline-offset-4"
          >
            DPA
          </a>
          .
        </p>
        <p>
          To be distinguished from these are the source systems named in section
          4 (Adobe, Zoom, Atlassian, Salesforce, OpenAI, Anthropic, and the
          lists pasted via CSV from ChatGPT and Claude): LicenseMeter reads data
          from them, on the organization&rsquo;s behalf, on a read-only basis.
          They are data sources, not subprocessors of LicenseMeter; no personal
          data is shared with them beyond the authenticated read request.
        </p>
      </Section>

      <Section title="8. Retention">
        <p>
          Account and product data is kept for as long as the workspace exists,
          including after a paid plan lapses, except that data synced from
          Microsoft is deleted after an automatic disconnect. When the workspace
          is deleted, all synchronized data is removed from the live database
          immediately; copies in the database provider&rsquo;s daily backups
          expire after {BACKUP_RETENTION_DAYS} days. Revoking the enterprise
          application in Microsoft Entra ID stops our access. If syncs fail on
          five separate days because admin consent is missing, LicenseMeter
          automatically disconnects Microsoft 365. A successful or partial sync
          resets the count. The disconnect deletes synced Microsoft data from
          the live database and removes the Software Metering and one-click
          reclaim settings that depend on the Microsoft connection. The same
          backup expiry period applies. Prices, other connectors and the
          workspace stay. An MSP account (its name, the owner&rsquo;s Microsoft
          Entra object ID and its report branding) spans several workspaces and
          is not deleted with any one of them; it is kept until the MSP asks us
          to delete it. The hosting provider&rsquo;s server logs are subject to
          that provider&rsquo;s deletion periods.
        </p>
      </Section>

      <Section title="9. Your rights">
        <p>
          You have the right of access (Art. 15), rectification (Art. 16),
          erasure (Art. 17), restriction of processing (Art. 18), data
          portability (Art. 20) and objection (Art. 21 GDPR), as well as the
          right to lodge a complaint with a supervisory authority (Art. 77
          GDPR). For data we process on behalf of your organization, please
          contact your organization as the controller in the first instance.
        </p>
      </Section>

      <Section title="10. Contact">
        <p>Privacy questions: {SUPPORT_EMAIL}</p>
      </Section>
    </main>
  );
}
