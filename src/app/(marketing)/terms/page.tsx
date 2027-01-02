import type { Metadata } from "next";
import Link from "next/link";

import { BACKUP_RETENTION_DAYS } from "~/lib/retention";
import { SUPPORT_EMAIL } from "~/lib/support";

export const metadata: Metadata = {
  title: "Terms and Conditions",
  robots: { index: false },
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

export default function TermsPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 pt-6 pb-24">
      <h1 className="font-display text-4xl tracking-tight">
        Terms and Conditions
      </h1>
      <p className="text-ink-faint mt-3 text-xs">
        Last updated: 11 December 2026
      </p>

      <Section title="1. Scope and provider">
        <p>
          These Terms and Conditions govern the use of the online service
          LicenseMeter (the &ldquo;Service&rdquo;) by companies and other
          organizations (the &ldquo;Customer&rdquo;). The provider and
          contracting party is Ugurlabs UG (haftungsbeschränkt), Fährstraße 217,
          40221 Düsseldorf, Germany, registered with the commercial register of
          the Local Court (Amtsgericht) of Düsseldorf under HRB 113979,
          represented by its Managing Director Ugur Koc (the
          &ldquo;Provider&rdquo;). The Service is directed exclusively at
          businesses within the meaning of Section 14 of the German Civil Code
          (BGB), not at consumers.
        </p>
      </Section>

      <Section title="2. Description of the service">
        <p>
          LicenseMeter is an analytics service that surfaces unused and
          oversized software licenses. Once the Customer grants access, the
          Service connects, by default with read-only permissions, to the
          Customer&rsquo;s Microsoft 365 tenant and, optionally, to further
          source systems (including Adobe, Zoom, Atlassian, Salesforce, OpenAI
          and Anthropic) or to member lists the Customer imports by CSV
          (ChatGPT, Claude), evaluates license, seat and activity information,
          and presents it as analyses, reports and exports.
        </p>
        <p>
          The Provider owes no particular economic outcome. Analyses and savings
          suggestions are decision aids; responsibility for license changes
          remains with the Customer.
        </p>
      </Section>

      <Section title="3. Registration and access">
        <p>
          Sign-in is with a Microsoft work or school account through Microsoft
          Entra ID; personal Microsoft accounts and other sign-in methods are
          not supported. Signing in shares only the user&rsquo;s name and email
          address and requires no administrator rights. Connecting a Microsoft
          365 tenant for analysis is a separate step: the Customer ensures that
          the individuals acting are authorized to grant the required
          administrator consent and to connect the tenant. The Customer may use
          the Provider&rsquo;s managed application or register its own
          application (&ldquo;bring your own&rdquo;); any credentials supplied
          for the latter are stored encrypted and used solely for the read-only
          sync. Access credentials must be kept confidential; the Customer is
          responsible for actions taken under its account.
        </p>
      </Section>

      <Section title="4. Connecting source systems; processing on your behalf">
        <p>
          When the Customer connects its tenant or further source systems, the
          Provider processes the data retrieved solely on the instructions and
          on behalf of the Customer (Art. 28 GDPR). The{" "}
          <a
            href="/dpa"
            className="hover:text-ink underline underline-offset-4"
          >
            data processing agreement (DPA)
          </a>{" "}
          forms part of these Terms and is concluded together with them, in
          electronic form, when the Customer first uses the Service. In the
          event of a conflict regarding data processing, the DPA prevails over
          these Terms. On the paid plans the Provider also signs the DPA with
          the Customer named as a party. Mailbox, file or message content is not
          read; the core Service is technically limited to read-only
          permissions. The optional Software Metering module, if the Customer
          enables it, uses a separate application with one write permission,
          used solely for the Service&rsquo;s own Intune Remediation script.
          Optional one-click reclaim on the paid plans, if the Customer connects
          it, uses another separate application with one write permission, used
          solely to remove licenses assigned directly to a user after an
          approved request and to restore them on undo.
        </p>
      </Section>

      <Section title="5. Customer obligations">
        <p>
          The Customer uses the Service in compliance with applicable law and
          only for its own organizational data, or data it is authorized to
          process. The Customer refrains from interfering with the integrity or
          availability of the Service, from circumventing access controls, and
          from automated extraction beyond the functions provided.
        </p>
      </Section>

      <Section title="6. Free and paid plans">
        <p>
          The Free plan is provided free of charge and without a time limit. It
          includes continuous monitoring, reports and exports, and requires no
          payment method. The optional Pro, MSP and Enterprise plans add further
          features for a fee, at the prices shown on the pricing page. The MSP
          plan is for service providers and covers tenants of their clients. The
          Enterprise plan covers tenants of the Customer and its affiliated
          companies. When a paid plan ends, the workspace returns to the Free
          plan and no data is deleted.
        </p>
      </Section>

      <Section title="7. Availability and support">
        <p>
          The Provider strives for high availability of the Service but, absent
          a separate agreement, owes no particular availability (no service
          level). Maintenance, ongoing development and disruptions outside the
          Provider&rsquo;s control (in particular at third parties such as
          Microsoft or the connected source systems) may temporarily limit use.
          For the paid plans, the{" "}
          <Link href="/sla" className="underline underline-offset-4">
            Service Level Agreement
          </Link>{" "}
          is such a separate agreement: it sets out the availability target,
          service credits, support hours and response times. Support by email at{" "}
          {SUPPORT_EMAIL} is included in every paid plan; the Enterprise plan
          adds support by phone and Microsoft Teams during the support hours set
          out there. The Free plan comes without support; messages from Free
          workspaces are answered as time allows, without any commitment.
        </p>
      </Section>

      <Section title="8. Liability">
        <p>
          The Provider is liable without limitation for intent and gross
          negligence and for damage arising from injury to life, body or health.
          For simple negligence the Provider is liable only for breach of a
          material contractual obligation (cardinal obligation), and limited in
          amount to the foreseeable damage typical for this type of contract.
          Liability is otherwise excluded. Liability under the German Product
          Liability Act remains unaffected.
        </p>
      </Section>

      <Section title="9. Term and termination">
        <p>
          The usage relationship runs for an indefinite period. The Customer may
          end it at any time by deleting the workspace (Settings, Danger zone,
          Delete workspace). On deletion, all synchronized data is removed from
          the live database immediately; copies in the database provider&rsquo;s
          daily backups expire after {BACKUP_RETENTION_DAYS} days (see Privacy
          Policy). Revoking the enterprise application in Microsoft Entra ID
          stops the Provider&rsquo;s access. If syncs fail on five separate days
          because admin consent is missing, the Provider automatically
          disconnects Microsoft 365. A successful or partial sync resets the
          count. The disconnect deletes synced Microsoft data from the live
          database and removes the Software Metering and one-click reclaim
          settings that depend on the Microsoft connection. The same backup
          expiry period applies. Prices, other connectors and the workspace
          stay. The right to extraordinary termination for good cause remains
          unaffected for both parties.
        </p>
      </Section>

      <Section title="10. Changes to these Terms and to the service">
        <p>
          The Provider may amend these Terms and the scope of the Service with
          effect for the future where this is necessary for a valid reason (in
          particular a changed legal situation or technical development) and the
          Customer is not unreasonably disadvantaged. Changes are communicated
          to the Customer with reasonable notice. The version published at the
          time of use applies.
        </p>
      </Section>

      <Section title="11. Final provisions">
        <p>
          The law of the Federal Republic of Germany applies, excluding the UN
          Convention on Contracts for the International Sale of Goods. If the
          Customer is a merchant, a legal entity under public law or a special
          fund under public law, the exclusive place of jurisdiction is the
          Provider&rsquo;s registered seat. Should individual provisions of
          these Terms be invalid, the validity of the remaining provisions
          remains unaffected.
        </p>
      </Section>
    </main>
  );
}
