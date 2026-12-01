import type { Metadata } from "next";
import Link from "next/link";

import { publicSiteUrl } from "~/env";
import { SITE_DEFINITION } from "~/lib/site";
import { SLA_TERMS, formatPct } from "~/lib/sla";

export const metadata: Metadata = {
  title: "About LicenseMeter",
  description:
    "LicenseMeter is a hosted SaaS product for finding and pricing unused Microsoft 365 and SaaS licenses. Its official website is licensemeter.com. Who runs it, what it does and what it does not do.",
  alternates: { canonical: "/about" },
};

const BASE = publicSiteUrl();

const LINK =
  "text-ink hover:text-brand-text font-medium underline underline-offset-4";

/* AboutPage JSON-LD that points at the Organization and SoftwareApplication
 * entities declared in the root layout and on the home page. "<" is escaped
 * so nothing can terminate the script element. */
const ABOUT_LD = {
  "@context": "https://schema.org",
  "@type": "AboutPage",
  "@id": `${BASE}/about#page`,
  url: `${BASE}/about`,
  name: "About LicenseMeter",
  description: SITE_DEFINITION,
  about: { "@id": `${BASE}/#software` },
  publisher: { "@id": `${BASE}/#organization` },
};

export default function AboutPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-16 sm:py-24">
      <p className="text-brand-text text-xs font-medium tracking-[0.12em] uppercase">
        About
      </p>
      <h1 className="font-display mt-4 text-4xl tracking-tight text-balance">
        About LicenseMeter
      </h1>
      <p className="text-ink-soft mt-5 text-lg leading-8">{SITE_DEFINITION}</p>

      <h2 className="font-display mt-12 text-2xl tracking-tight">
        Official website and documentation
      </h2>
      <p className="text-ink-soft mt-3 leading-7">
        The official LicenseMeter website is{" "}
        <Link href="/" className={LINK}>
          licensemeter.com
        </Link>
        . The documentation is at{" "}
        <a href="https://docs.licensemeter.com/" className={LINK}>
          docs.licensemeter.com
        </a>
        , live service status is on the{" "}
        <Link href="/status" className={LINK}>
          status page
        </Link>
        , and the source code is on{" "}
        <a
          href="https://github.com/ugurkocde/licensemeter-website"
          className={LINK}
        >
          GitHub
        </a>
        .
      </p>

      <h2 className="font-display mt-12 text-2xl tracking-tight">
        What kind of product it is
      </h2>
      <p className="text-ink-soft mt-3 leading-7">
        LicenseMeter is a hosted web application. You sign in with a Microsoft
        account, a Global Administrator or Privileged Role Administrator grants
        consent once, and the first scan runs in the hosted service. The Free
        plan has no time limit and needs no credit card. The optional Pro and
        MSP plans add features such as one-click reclaim, support by email, a
        signed DPA and an MCP server; see{" "}
        <Link href="/pricing" className={LINK}>
          pricing
        </Link>
        . Teams that prefer to run it themselves can use the MIT-licensed
        self-hosted edition, which uses Docker; this page describes the hosted
        service.
      </p>

      <h2 className="font-display mt-12 text-2xl tracking-tight">
        What it changes in your tenant
      </h2>
      <p className="text-ink-soft mt-3 leading-7">
        The Microsoft 365 connection is read-only and never reads mailbox or
        file content. By default, remediation is a PowerShell script that your
        admins review and run themselves. On Pro and MSP, an Owner can
        optionally connect one-click reclaim, which removes directly assigned
        Microsoft 365 licenses only after an approved request, and every removal
        can be undone for 14 days while reclaim stays connected. Details are in
        the{" "}
        <a
          href="https://docs.licensemeter.com/findings/reclaim/"
          className={LINK}
        >
          reclaim documentation
        </a>{" "}
        and the{" "}
        <Link href="/faq" className={LINK}>
          FAQ
        </Link>
        .
      </p>

      <h2 className="font-display mt-12 text-2xl tracking-tight">
        Who runs it
      </h2>
      <p className="text-ink-soft mt-3 leading-7">
        LicenseMeter is operated by Ugurlabs UG (haftungsbeschränkt) in
        Düsseldorf, Germany, and maintained by Ugur Koc, Microsoft MVP for
        Intune and Security Copilot. Data is stored in the EU (Postgres,
        Frankfurt). Paid plans come with a Service Level Agreement that sets a{" "}
        {formatPct(SLA_TERMS.availabilityTargetPct, "en")} monthly availability
        target; see the{" "}
        <Link href="/sla" className={LINK}>
          SLA
        </Link>
        ,{" "}
        <Link href="/security" className={LINK}>
          security overview
        </Link>{" "}
        and{" "}
        <Link href="/trust-center" className={LINK}>
          Trust Center
        </Link>
        . Questions? Use the{" "}
        <Link href="/support" className={LINK}>
          support form
        </Link>
        .
      </p>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(ABOUT_LD).replaceAll("<", "\\u003c"),
        }}
      />
    </main>
  );
}
