import type { Metadata } from "next";
import {
  isDemoMode,
  publicSiteUrl,
  reverseTrialEnabled,
  signInEnabled,
  signInPath,
} from "~/env";
import { LandingSections } from "~/components/landing/LandingSections";
import { OrbitHero } from "~/components/landing/OrbitHero";
import { PLAN_PRICES } from "~/lib/pricing";
import { SITE_DEFINITION, SITE_DESCRIPTION, SITE_TITLE } from "~/lib/site";

const BASE = publicSiteUrl();

export const metadata: Metadata = {
  title: { absolute: SITE_TITLE },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: "LicenseMeter",
    url: BASE,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    creator: "@ugurkocde",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
};

/* Page-level JSON-LD describes the application and the plans it is sold
 * under. The prices come from ~/lib/pricing, the same source as /pricing. */
const HOME_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "SoftwareApplication",
      "@id": `${BASE}/#software`,
      name: "LicenseMeter",
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      url: BASE,
      description: SITE_DEFINITION,
      publisher: { "@id": `${BASE}/#organization` },
      isAccessibleForFree: true,
      softwareHelp: {
        "@type": "CreativeWork",
        name: "LicenseMeter documentation",
        url: "https://docs.licensemeter.com/",
      },
      featureList: [
        "Finds disabled, never-active, inactive and unassigned Microsoft 365 license assignments",
        "Prices every finding in euros per month",
        "Nightly sync with a weekly email digest",
        "Optional one-click reclaim on Pro and MSP, with approval and a 14-day undo",
      ],
      offers: [
        {
          "@type": "Offer",
          name: "Free",
          description: "No time limit, no credit card.",
          price: "0",
          priceCurrency: "EUR",
          url: `${BASE}/pricing`,
        },
        {
          "@type": "Offer",
          name: "Pro",
          price: String(PLAN_PRICES.pro.month),
          priceCurrency: "EUR",
          priceSpecification: {
            "@type": "UnitPriceSpecification",
            price: String(PLAN_PRICES.pro.month),
            priceCurrency: "EUR",
            unitCode: "MON",
            valueAddedTaxIncluded: false,
          },
          url: `${BASE}/pricing`,
        },
        {
          "@type": "Offer",
          name: "MSP",
          price: String(PLAN_PRICES.msp.month),
          priceCurrency: "EUR",
          priceSpecification: {
            "@type": "UnitPriceSpecification",
            price: String(PLAN_PRICES.msp.month),
            priceCurrency: "EUR",
            unitCode: "MON",
            valueAddedTaxIncluded: false,
          },
          url: `${BASE}/pricing`,
        },
      ],
    },
  ],
};

/* Fully static marketing page; daily revalidation is a safe default that keeps
 * it CDN-cacheable while letting content edits propagate within a day. */
export const revalidate = 86400;

export default function LandingPage() {
  const signInOk = signInEnabled();
  const signInHref = signInPath();
  const demoEnabled = isDemoMode();
  return (
    <main>
      <OrbitHero
        signInEnabled={signInOk}
        signInHref={signInHref}
        demoEnabled={demoEnabled}
      />
      <LandingSections
        signInEnabled={signInOk}
        signInHref={signInHref}
        demoEnabled={demoEnabled}
        reverseTrial={reverseTrialEnabled()}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(HOME_LD).replaceAll("<", "\\u003c"),
        }}
      />
    </main>
  );
}
