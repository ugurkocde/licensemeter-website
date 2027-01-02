import type { Product } from "../types";

const PRICING = "https://zylo.com/pricing";
const AWS = "https://aws.amazon.com/marketplace/pp/prodview-amjjpn3byw55c";
const STACK = "https://zylo.com/blog/does-zylo-work-with-your-tech-stack";
const PRODUCT = "https://zylo.com/product";
const OFFBOARDING = "https://zylo.com/blog/saas-offboarding-automation";

export const zylo: Product = {
  slug: "zylo",
  name: "Zylo",
  url: "https://zylo.com",
  category: "smp",
  checkedOn: "2027-01-02",
  headToHead: true,
  summary: {
    en: "A hosted SaaS and AI spend management platform for enterprises. It builds a system of record for software spend, usage, AI consumption and contracts, mainly from finance data and direct integrations, with license reclamation, renewal management and optional managed services for operations and negotiation.",
    de: "Eine gehostete Plattform für SaaS- und KI-Ausgaben in Konzernen. Sie baut ein zentrales Verzeichnis für Software-Ausgaben, Nutzung, KI-Verbrauch und Verträge auf, vor allem aus Finanzdaten und direkten Integrationen, mit Rückholung von Lizenzen, Verlängerungsmanagement und optionalen Diensten für Betrieb und Verhandlung.",
  },
  strengths: [
    {
      en: "Sees paid apps across the whole portfolio: discovery from finance data, 61 direct integrations (as of September 2026) and no-code import of usage data for other apps.",
      de: "Sieht bezahlte Anwendungen im gesamten Portfolio: Erkennung aus Finanzdaten, 61 direkte Integrationen (Stand September 2026) und No-Code-Import von Nutzungsdaten für andere Anwendungen.",
    },
    {
      en: "Pricing benchmarks and a managed negotiation service for renewals.",
      de: "Preis-Benchmarks und ein Verhandlungsservice für Verlängerungen.",
    },
    {
      en: "Starts from actual payments rather than sign-in logs and ranks every upcoming renewal by savings potential, with a renewal calendar.",
      de: "Geht von tatsächlichen Zahlungen statt Anmeldeprotokollen aus und ordnet jede anstehende Verlängerung nach Sparpotenzial, mit Verlängerungskalender.",
    },
    {
      en: "Can survey users about idle licenses. On Premium and Enterprise it can route the follow-up to Jira or trigger Okta or Microsoft Entra to remove access to apps behind single sign-on.",
      de: "Kann Personen zu ungenutzten Lizenzen befragen. In Premium und Enterprise kann es die nächsten Schritte an Jira übergeben oder Okta oder Microsoft Entra anstoßen, den Zugriff auf Anwendungen mit Single Sign-on zu entziehen.",
    },
  ],
  pickThemIf: [
    {
      en: "You manage a large software portfolio across many vendors and need spend, contracts and renewals in one system of record.",
      de: "Sie verwalten ein großes Software-Portfolio über viele Anbieter und brauchen Ausgaben, Verträge und Verlängerungen in einem zentralen Verzeichnis.",
    },
    {
      en: "You want help negotiating renewals, not only the data for them.",
      de: "Sie wollen Unterstützung bei Verlängerungsverhandlungen, nicht nur die Daten dafür.",
    },
  ],
  pickUsIf: [
    {
      en: "Most of your waste is in Microsoft 365 and Copilot, and you want it found and priced today, for free.",
      de: "Der Großteil Ihrer Verschwendung liegt in Microsoft 365 und Copilot, und Sie wollen sie heute finden und beziffern, kostenlos.",
    },
    {
      en: "You want a tool with a read-only core connector that you can self-host, or run free on EU-hosted licensemeter.com.",
      de: "Sie wollen ein Werkzeug mit nur lesendem Kern-Connector, das Sie selbst betreiben oder kostenlos auf dem in der EU gehosteten licensemeter.com nutzen.",
    },
  ],
  pricing: {
    en: "Quote-based. Zylo's pricing page lists three plans (Core, Premium, Enterprise) without prices and no free plan. Its AWS Marketplace listing shows $50,000 for 12 months and asks buyers to request a private offer.",
    de: "Auf Anfrage. Die Preisseite von Zylo nennt drei Tarife (Core, Premium, Enterprise) ohne Preise und keinen kostenlosen Tarif. Der Eintrag im AWS Marketplace zeigt 50.000 $ für 12 Monate und bittet um Anfrage eines individuellen Angebots.",
  },
  features: {
    m365InactiveUsers: {
      value: "yes",
      note: {
        en: "Pinpoints inactive or low-use Microsoft 365 licenses and alerts when former employees keep access.",
        de: "Findet inaktive oder wenig genutzte Microsoft-365-Lizenzen und warnt, wenn ehemalige Beschäftigte Zugriff behalten.",
      },
      source: "https://zylo.com/blog/microsoft-365-license-management",
    },
    m365UnassignedSeats: {
      value: "partial",
      note: {
        en: "Describes showing used, underused and unassigned licenses for SaaS in general. Microsoft 365 seats bought but not assigned are not named.",
        de: "Beschreibt genutzte, wenig genutzte und nicht zugewiesene Lizenzen für SaaS allgemein. Gekaufte, aber nicht zugewiesene Microsoft-365-Lizenzen werden nicht genannt.",
      },
      source: "https://zylo.com/solutions/license-waste",
    },
    copilotUsage: {
      value: "unknown",
      note: {
        en: "No page found on Microsoft 365 Copilot seat usage.",
        de: "Keine Seite zur Nutzung von Microsoft-365-Copilot-Lizenzen gefunden.",
      },
      source: STACK,
    },
    costPerFinding: {
      value: "yes",
      note: {
        en: "Shows who holds a license, who has used it and what each idle license costs, and ranks renewals by savings potential.",
        de: "Zeigt, wer eine Lizenz hat, wer sie genutzt hat und was jede ungenutzte Lizenz kostet, und ordnet Verlängerungen nach Sparpotenzial.",
      },
      source: PRODUCT,
    },
    customPrices: {
      value: "yes",
      note: {
        en: "On Premium and Enterprise, Cost Allocation works out the cost per user from your contract data, and admins can enter or adjust it by hand.",
        de: "In Premium und Enterprise berechnet Cost Allocation die Kosten je Person aus Ihren Vertragsdaten, und Admins können sie von Hand eingeben oder anpassen.",
      },
      source:
        "https://zylo.com/blog/zylo-tips-how-to-calculate-cost-per-user-and-showbacks",
    },
    nonMicrosoftSaas: {
      value: "yes",
      note: {
        en: "61 direct integrations as of September 2026, plus no-code import of usage data with Usage Connect.",
        de: "61 direkte Integrationen, Stand September 2026, plus No-Code-Import von Nutzungsdaten mit Usage Connect.",
      },
      source: STACK,
    },
    shadowItDiscovery: {
      value: "yes",
      note: {
        en: "App discovery, mainly from financial data, so free apps usually do not appear.",
        de: "Erkennung von Anwendungen, vor allem aus Finanzdaten, kostenlose Anwendungen erscheinen daher meist nicht.",
      },
      source: STACK,
    },
    aiApiSpend: {
      value: "yes",
      note: {
        en: "OpenAI and Anthropic cost integrations, by SKU, project or account.",
        de: "Kosten-Integrationen für OpenAI und Anthropic, nach SKU, Projekt oder Konto.",
      },
      source: STACK,
    },
    endpointMetering: {
      value: "unknown",
      note: {
        en: "No desktop or endpoint agent mentioned.",
        de: "Kein Desktop- oder Endgeräte-Agent erwähnt.",
      },
      source: "https://zylo.com/product/integrations",
    },
    renewals: {
      value: "yes",
      note: {
        en: "Renewal calendar from contract, spend and app data, with renewal support.",
        de: "Verlängerungskalender aus Vertrags-, Ausgaben- und Anwendungsdaten, mit Unterstützung bei Verlängerungen.",
      },
      source: "https://zylo.com/solutions/renewal-savings",
    },
    automatedRemediation: {
      value: "partial",
      note: {
        en: "On Premium and Enterprise it can open a Jira ticket or trigger Okta or Microsoft Entra, which then remove access to apps behind single sign-on. Zylo's 2026 offboarding guide says it does not remove or downgrade access natively, although a 2020 article described removing Office 365 licenses in Zylo.",
        de: "In Premium und Enterprise kann es ein Jira-Ticket anlegen oder Okta oder Microsoft Entra anstoßen, die dann den Zugriff auf Anwendungen mit Single Sign-on entziehen. Laut Zylos Offboarding-Leitfaden von 2026 entzieht oder verkleinert es Zugriffe nicht selbst, obwohl ein Artikel von 2020 den Entzug von Office-365-Lizenzen in Zylo beschrieb.",
      },
      source: OFFBOARDING,
    },
    selfHost: {
      value: "unknown",
      note: {
        en: "Sold as hosted SaaS; a self-hosted edition is not documented.",
        de: "Als gehostetes SaaS angeboten; eine selbst betriebene Edition ist nicht dokumentiert.",
      },
      source: PRICING,
    },
    openSource: {
      value: "no",
      note: { en: "Proprietary.", de: "Proprietär." },
      source: PRICING,
    },
    freeTier: {
      value: "no",
      note: {
        en: "All three plans are quote-based.",
        de: "Alle drei Tarife nur auf Anfrage.",
      },
      source: PRICING,
    },
    publicPricing: {
      value: "partial",
      note: {
        en: "No prices on Zylo's own site. Its AWS Marketplace listing shows $50,000 for 12 months and refers to private offers.",
        de: "Keine Preise auf Zylos eigener Website. Der Eintrag im AWS Marketplace zeigt 50.000 $ für 12 Monate und verweist auf individuelle Angebote.",
      },
      source: AWS,
    },
    mspMultiTenant: {
      value: "unknown",
      note: {
        en: "No MSP program found; Enterprise supports multiple business units.",
        de: "Kein MSP-Programm gefunden; Enterprise unterstützt mehrere Geschäftsbereiche.",
      },
      source: PRICING,
    },
    euHosting: {
      value: "unknown",
      note: {
        en: "Its Slack Marketplace listing names data centers in the United States on AWS. An EU hosting option is not documented.",
        de: "Der Eintrag im Slack Marketplace nennt Rechenzentren in den USA auf AWS. Eine Hosting-Option in der EU ist nicht dokumentiert.",
      },
      source: "https://slack.com/marketplace/A37JHBS0G-zylo",
    },
  },
};
