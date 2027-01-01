import type { Metadata } from "next";
import Link from "next/link";

import { isDemoMode, signInEnabled, signInPath, publicSiteUrl } from "~/env";
import { SignInButtons } from "~/components/SignInButtons";
import { ComparisonTable } from "~/components/compare/ComparisonTable";
import { CorrectionNote } from "~/components/compare/CorrectionNote";
import { statusQuoSourcePath } from "~/lib/compare";
import {
  M365_ADMIN_CENTER_GUIDE as GUIDE,
  m365AdminCenter,
} from "~/lib/compare/status-quo/m365-admin-center";

const TITLE = "Microsoft 365 admin center vs a license optimization tool";

export const metadata: Metadata = {
  title: TITLE,
  description:
    "Is the Microsoft 365 admin center enough to find unused licenses? What it shows, what is left to you, and when a license tool helps.",
  alternates: { canonical: "/compare/m365-admin-center" },
};

const BASE = publicSiteUrl();

const LINK =
  "text-ink hover:text-brand-text font-medium underline underline-offset-4";

const TH =
  "text-ink-faint px-4 py-3 text-xs font-medium tracking-[0.18em] uppercase";

const checkedOnLabel = new Date(
  `${GUIDE.checkedOn}T00:00:00Z`,
).toLocaleDateString("en-US", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/* Static JSON-LD; "<" escaped so nothing can terminate the script. */
const COMPARE_LD = {
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [
    { "@type": "ListItem", position: 1, name: "Home", item: BASE },
    {
      "@type": "ListItem",
      position: 2,
      name: TITLE,
      item: `${BASE}/compare/m365-admin-center`,
    },
  ],
};

const FAQ_LD = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: GUIDE.faq.map((item) => ({
    "@type": "Question",
    name: item.q,
    acceptedAnswer: { "@type": "Answer", text: item.a },
  })),
};

const ld = (data: object) => ({
  __html: JSON.stringify(data).replaceAll("<", "\\u003c"),
});

export default function M365AdminCenterComparePage() {
  const demoEnabled = isDemoMode();
  const signInOk = signInEnabled();
  const signInHref = signInPath();

  return (
    <main className="mx-auto max-w-5xl px-6 pt-6 pb-24">
      <p className="text-brand-text text-xs font-medium tracking-[0.2em] uppercase">
        Compare
      </p>
      <h1 className="font-display mt-4 text-4xl tracking-tight text-balance">
        {TITLE}
      </h1>
      <section className="border-line bg-card mt-6 border px-6 py-5">
        <p className="text-brand-text text-xs font-medium tracking-[0.18em] uppercase">
          Short answer
        </p>
        <p className="text-ink mt-2 max-w-3xl leading-relaxed">
          {GUIDE.answer}
        </p>
      </section>
      <p className="text-ink-soft mt-4 max-w-2xl text-lg leading-relaxed">
        {GUIDE.intro}
      </p>
      <p className="text-ink-faint mt-3 text-xs">
        Microsoft documentation checked on {checkedOnLabel}.
      </p>

      <section className="mt-12" aria-labelledby="tasks-heading">
        <h2 id="tasks-heading" className="font-display text-2xl tracking-tight">
          {GUIDE.tasksTitle}
        </h2>
        <div className="border-line mt-4 overflow-x-auto border">
          <table
            className="w-full border-collapse text-sm"
            style={{ minWidth: "760px" }}
          >
            <thead>
              <tr className="border-line bg-card border-b text-left">
                <th scope="col" className={TH}>
                  You want to find
                </th>
                <th scope="col" className={TH}>
                  Where to look
                </th>
                <th scope="col" className={TH}>
                  What is left to you
                </th>
                <th scope="col" className={TH}>
                  Source
                </th>
              </tr>
            </thead>
            <tbody>
              {GUIDE.tasks.map((task) => (
                <tr
                  key={task.find}
                  className="border-line border-b align-top last:border-b-0"
                >
                  <th
                    scope="row"
                    className="text-ink px-4 py-3 text-left font-medium"
                  >
                    {task.find}
                  </th>
                  <td className="text-ink-soft px-4 py-3 leading-relaxed">
                    {task.where}
                  </td>
                  <td className="text-ink-soft px-4 py-3 leading-relaxed">
                    {task.leftToYou}
                  </td>
                  <td className="px-4 py-3">
                    <a
                      href={task.source.href}
                      rel="nofollow noopener"
                      className="text-ink hover:text-brand-text underline underline-offset-4"
                    >
                      {task.source.label}
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-14 grid gap-8 md:grid-cols-2">
        <div className="border-line bg-card border px-6 py-6">
          <h2 className="font-display text-xl tracking-tight">
            Stay with the admin center if
          </h2>
          <ul className="text-ink-soft mt-3 flex list-disc flex-col gap-2 pl-5 text-sm leading-relaxed">
            {GUIDE.stayWith.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
        <div className="border-line bg-card border px-6 py-6">
          <h2 className="font-display text-xl tracking-tight">
            Add a license tool if
          </h2>
          <ul className="text-ink-soft mt-3 flex list-disc flex-col gap-2 pl-5 text-sm leading-relaxed">
            {GUIDE.addTool.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </section>
      <p className="text-ink-soft mt-4 max-w-3xl text-sm leading-relaxed">
        {GUIDE.otherToolsNote}{" "}
        <Link
          href="/compare/best-microsoft-365-license-management-tools"
          className={LINK}
        >
          See the comparison
        </Link>
        .
      </p>

      <p className="text-ink-soft border-line mt-8 max-w-3xl border-l-2 pl-4 text-sm leading-relaxed">
        {GUIDE.billNote.text}{" "}
        <a
          href={GUIDE.billNote.source.href}
          rel="nofollow noopener"
          className={LINK}
        >
          {GUIDE.billNote.source.label}
        </a>
      </p>

      <section className="mt-14">
        <h2 className="font-display text-2xl tracking-tight">
          Side by side, dimension by dimension
        </h2>
        <ComparisonTable comparison={m365AdminCenter} />
      </section>

      <section className="mt-14">
        <h2 className="font-display text-2xl tracking-tight">
          What the admin center does not do
        </h2>
        <div className="mt-6 grid gap-8 md:grid-cols-2">
          <div>
            <h3 className="font-display text-xl tracking-tight">
              Product names, sign-ins and Copilot in one view
            </h3>
            <p className="text-ink-soft mt-3 text-sm leading-relaxed">
              The Active users report gives you one row per person, with last
              active dates and assigned licenses for five services. It does not
              name the product, such as E3, E5 or Business Premium. It has no
              sign-in dates, no Copilot or desktop app activity and no price.
              Those are on other pages, in other reports or on your invoice, and
              you join them by hand. With the live connector, LicenseMeter joins
              the signals your tenant makes available every night. Per-person
              usage needs visible user names in the reports.
            </p>
          </div>
          <div>
            <h3 className="font-display text-xl tracking-tight">
              A cost figure per wasted seat
            </h3>
            <p className="text-ink-soft mt-3 text-sm leading-relaxed">
              Usage reports show activity metrics, not seat costs, and the
              Copilot Cost Management API returns no price or currency amounts.
              Copilot &gt; Cost management does track spend, but Microsoft
              documents it for Copilot Credits consumed by usage-billed
              services, not for the seats you pay for whether anyone uses them
              or not. For Microsoft Customer Agreement billing accounts, Billing
              &gt; Cost management shows invoiced costs by product and service,
              and Microsoft documents no view there of whether a licensed person
              is active. LicenseMeter closes that gap with an editable
              per-tenant price book, prefilled with list-price estimates and
              adjustable to your negotiated rates, so every priced finding
              arrives as a monthly cost in your currency rather than a row
              count.
            </p>
          </div>
          <div>
            <h3 className="font-display text-xl tracking-tight">
              Watching, not just looking
            </h3>
            <p className="text-ink-soft mt-3 text-sm leading-relaxed">
              The admin center answers when asked and volunteers little. Its
              cost alerts are spending alerts: Copilot &gt; Cost management lets
              administrators configure alerts and user-level threshold
              notifications for Copilot Credit usage, and Billing &gt; Cost
              management budgets notify the admin who created them when costs
              pass the threshold. Neither is documented to flag an idle seat or
              a leaver who still holds a license, so new leavers keeping seats
              and new idle licenses bill quietly between visits. LicenseMeter
              syncs nightly, keeps findings across runs with an acknowledge and
              reopen workflow, emails a weekly digest and can email a monthly
              PDF report, so the audit becomes a process instead of an errand.
            </p>
          </div>
          <div>
            <h3 className="font-display text-xl tracking-tight">
              Concealed names, on both sides
            </h3>
            <p className="text-ink-soft mt-3 text-sm leading-relaxed">
              Since September 2021 Microsoft conceals user names in usage
              reports by default, in the admin center and in the Graph API
              alike. The same setting applies to the reports LicenseMeter reads.
              While names are hidden, some usage findings are only available as
              totals. Disabled licensed accounts and licensed guests are still
              listed by person, and unassigned seats are counted by product. The
              settings page explains how a Global Administrator re-enables
              identifiable names for both tools at once.
            </p>
          </div>
        </div>
      </section>

      <section className="mt-14" aria-labelledby="faq-heading">
        <h2 id="faq-heading" className="font-display text-2xl tracking-tight">
          Questions and answers
        </h2>
        <dl className="border-line bg-card mt-6 max-w-3xl border">
          {GUIDE.faq.map((item) => (
            <div
              key={item.q}
              className="border-line border-b px-6 py-5 last:border-b-0"
            >
              <dt className="text-ink font-medium">{item.q}</dt>
              <dd className="text-ink-soft mt-2 text-sm leading-relaxed">
                {item.a}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="border-line mt-14 border-t pt-10">
        <h2 className="font-display text-2xl tracking-tight">Related</h2>
        <ul className="mt-5 flex max-w-3xl flex-col gap-3">
          {GUIDE.related.map((r) => (
            <li key={r.href} className="text-ink-soft leading-relaxed">
              <Link href={r.href} className={LINK}>
                {r.label}
              </Link>
              <span className="mt-0.5 block text-sm">{r.body}</span>
            </li>
          ))}
        </ul>
      </section>

      <CorrectionNote repoPath={statusQuoSourcePath(m365AdminCenter.slug)} />

      {/* Final CTA band, same pattern as the landing page and /msp. */}
      <section className="border-line mt-14 border-t pt-10">
        <h2 className="font-display text-3xl tracking-tight text-balance">
          Keep the admin center. Add the joined, priced view.
        </h2>
        <p className="text-ink-soft mt-3 max-w-xl leading-relaxed">
          Connect read-only and the free scan turns the reports you already have
          into findings with an estimated monthly cost where a price is
          available. The{" "}
          <Link
            href="/security"
            className="text-ink hover:text-brand-text font-medium underline underline-offset-4"
          >
            security overview
          </Link>{" "}
          lists the permissions of the live Microsoft 365 connector.
        </p>
        <div className="mt-8">
          <SignInButtons
            signInEnabled={signInOk}
            signInHref={signInHref}
            demoEnabled={demoEnabled}
            showNote={false}
            primaryLabel="Run my free scan"
          />
          <p className="text-ink-faint mt-3 text-xs">
            Free scans and continuous monitoring. No credit card, read-only
            access.
          </p>
        </div>
      </section>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={ld(COMPARE_LD)}
      />
      <script type="application/ld+json" dangerouslySetInnerHTML={ld(FAQ_LD)} />
    </main>
  );
}
