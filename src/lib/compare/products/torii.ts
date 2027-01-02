import type { Product } from "../types";

const SMP = "https://www.toriihq.com/products/saas-management-product";
const ENTRA =
  "https://www.toriihq.com/articles/how-to-find-license-count-entra-id";
const M365 =
  "https://support.toriihq.com/hc/en-us/articles/5192093877659-Microsoft-365-Office-365-Integration";
const PRICING = "https://www.toriihq.com/pricing";
const AWS = "https://aws.amazon.com/marketplace/pp/prodview-2ivpaavvbdtug";

export const torii: Product = {
  slug: "torii",
  name: "Torii",
  url: "https://www.toriihq.com",
  category: "smp",
  checkedOn: "2026-11-06",
  headToHead: true,
  summary: {
    en: "A hosted SaaS and AI management platform that discovers the SaaS and AI stack, reclaims wasted spend and automates onboarding and offboarding, sold as SaaS management, identity governance and AI management. Freshworks acquired Torii in October 2026.",
    de: "Eine gehostete Plattform für SaaS und KI, die den Anwendungsbestand aufspürt, verschwendete Ausgaben zurückholt und Ein- und Austritte automatisiert, angeboten als SaaS-Management, Identity Governance und KI-Management. Freshworks hat Torii im Oktober 2026 übernommen.",
  },
  strengths: [
    {
      en: "Hundreds of pre-built integrations, plus an AI builder, API and CSV for the rest.",
      de: "Hunderte fertige Integrationen, dazu ein KI-Builder, API und CSV für den Rest.",
    },
    {
      en: "No-code workflows that act on findings, including an Unassign Microsoft 365 license action and approvals in Slack.",
      de: "No-Code-Workflows, die bei Funden handeln, darunter eine Aktion zum Entziehen von Microsoft-365-Lizenzen und Freigaben in Slack.",
    },
    {
      en: "Shadow IT discovery from a browser extension, OAuth grants, SSO and finance data.",
      de: "Erkennung von Schatten-IT über Browser-Erweiterung, OAuth-Freigaben, SSO und Finanzdaten.",
    },
    {
      en: "With the AI module, reporting for paid Microsoft 365 Copilot seats: prompt counts and active days per person, and seats without prompts.",
      de: "Mit dem KI-Modul Berichte zu bezahlten Microsoft-365-Copilot-Lizenzen: Anzahl der Prompts und aktive Tage je Person sowie Lizenzen ohne Prompts.",
    },
  ],
  pickThemIf: [
    {
      en: "You need shadow IT discovery and automated joiner, mover and leaver workflows across hundreds of apps.",
      de: "Sie brauchen Erkennung von Schatten-IT und automatisierte Ein-, Wechsel- und Austritts-Workflows über hunderte Anwendungen.",
    },
    {
      en: "You want identity governance and access reviews from the same vendor.",
      de: "Sie wollen Identity Governance und Zugriffsprüfungen vom selben Anbieter.",
    },
  ],
  pickUsIf: [
    {
      en: "You want Microsoft 365 waste found and priced without a sales process or a platform budget.",
      de: "Sie wollen Microsoft-365-Verschwendung finden und beziffern, ohne Vertriebsprozess und ohne Plattform-Budget.",
    },
    {
      en: "You want a tool with a read-only core connector that you can self-host, or run free on EU-hosted licensemeter.com.",
      de: "Sie wollen ein Werkzeug mit nur lesendem Kern-Connector, das Sie selbst betreiben oder kostenlos auf dem in der EU gehosteten licensemeter.com nutzen.",
    },
  ],
  pricing: {
    en: "Quote-based, with no prices on Torii's own site and no free plan. Its AWS Marketplace listing shows $30,000 for 12 months of the Core Platform and asks buyers to request a private offer.",
    de: "Auf Anfrage, ohne Preise auf Toriis eigener Website und ohne kostenlosen Tarif. Der Eintrag im AWS Marketplace zeigt 30.000 $ für 12 Monate der Core Platform und bittet um Anfrage eines individuellen Angebots.",
  },
  features: {
    m365InactiveUsers: {
      value: "yes",
      note: {
        en: "Marks licenses inactive after an inactivity period (default 30 days) and can disable Entra ID users for leavers.",
        de: "Markiert Lizenzen nach einer Inaktivitätsdauer (Standard 30 Tage) als inaktiv und kann Entra-ID-Konten bei Austritten deaktivieren.",
      },
      source: ENTRA,
    },
    m365UnassignedSeats: {
      value: "yes",
      note: {
        en: "Splits license totals into active, inactive and unassigned.",
        de: "Teilt Lizenzbestände in aktiv, inaktiv und nicht zugewiesen.",
      },
      source: ENTRA,
    },
    copilotUsage: {
      value: "yes",
      note: {
        en: "With the AI module, for paid Copilot seats: prompt counts and active days per person over 7, 28, 90 and 180 days, and seats with no prompts in 90 days.",
        de: "Mit dem KI-Modul, für bezahlte Copilot-Lizenzen: Anzahl der Prompts und aktive Tage je Person über 7, 28, 90 und 180 Tage sowie Lizenzen ohne Prompt in 90 Tagen.",
      },
      source: M365,
    },
    costPerFinding: {
      value: "yes",
      note: {
        en: "Each downgrade or reclamation shows its savings impact.",
        de: "Jede Verkleinerung oder Rückholung zeigt ihre Einsparung.",
      },
      source: SMP,
    },
    customPrices: {
      value: "yes",
      note: {
        en: "Copilot cost uses the license price you record in Torii.",
        de: "Copilot-Kosten nutzen den Lizenzpreis, den Sie in Torii hinterlegen.",
      },
      source: M365,
    },
    nonMicrosoftSaas: {
      value: "yes",
      note: {
        en: "Hundreds of pre-built integrations, no exact count published.",
        de: "Hunderte fertige Integrationen, keine genaue Zahl veröffentlicht.",
      },
      source: "https://www.toriihq.com/integration",
    },
    shadowItDiscovery: {
      value: "yes",
      note: {
        en: "Browser extension, OAuth grants, identity, finance and procurement sources.",
        de: "Browser-Erweiterung, OAuth-Freigaben, Identitäts-, Finanz- und Einkaufsquellen.",
      },
      source: SMP,
    },
    aiApiSpend: {
      value: "yes",
      note: {
        en: "Tracks OpenAI API keys and token volume by model; Anthropic is a connected vendor.",
        de: "Verfolgt OpenAI-API-Schlüssel und Token-Volumen je Modell; Anthropic ist angebunden.",
      },
      source: "https://www.toriihq.com/products/openai-spend-management",
    },
    endpointMetering: {
      value: "partial",
      note: {
        en: "No agent of its own; imports app and, for some sources, usage data from MDM tools such as Jamf and Intune.",
        de: "Kein eigener Agent; übernimmt Anwendungs- und teils Nutzungsdaten aus MDM-Werkzeugen wie Jamf und Intune.",
      },
      source:
        "https://support.toriihq.com/hc/en-us/articles/5129309596955-Application-Usage-Data",
    },
    renewals: {
      value: "yes",
      note: {
        en: "Contract ingestion, renewal clause detection and alerts.",
        de: "Vertragserfassung, Erkennung von Verlängerungsklauseln und Alarme.",
      },
      source: SMP,
    },
    automatedRemediation: {
      value: "yes",
      note: {
        en: "Workflows reclaim seats after an inactivity threshold, with Slack approvals.",
        de: "Workflows holen Lizenzen nach einer Inaktivitätsschwelle zurück, mit Freigabe in Slack.",
      },
      source: ENTRA,
    },
    selfHost: {
      value: "no",
      note: {
        en: "Torii states there is no on-premise deployment option.",
        de: "Laut Torii gibt es keine lokale Installation.",
      },
      source:
        "https://www.toriihq.com/articles/seven-best-saas-management-platforms",
    },
    openSource: {
      value: "no",
      note: { en: "Proprietary.", de: "Proprietär." },
      source: PRICING,
    },
    freeTier: {
      value: "no",
      note: {
        en: "No ongoing free plan is listed. Torii offers a free two-week proof of concept on request.",
        de: "Kein dauerhaft kostenloser Tarif aufgeführt. Torii bietet auf Anfrage einen kostenlosen zweiwöchigen Test.",
      },
      source: ENTRA,
    },
    publicPricing: {
      value: "partial",
      note: {
        en: "No prices on Torii's own site. Its AWS Marketplace listing shows $30,000 for 12 months of the Core Platform and refers to private offers.",
        de: "Keine Preise auf Toriis eigener Website. Der Eintrag im AWS Marketplace zeigt 30.000 $ für 12 Monate der Core Platform und verweist auf individuelle Angebote.",
      },
      source: AWS,
    },
    mspMultiTenant: {
      value: "partial",
      note: {
        en: "An MSP partner track exists; a multi-customer console is not documented.",
        de: "Es gibt ein MSP-Partnerprogramm; eine Konsole für viele Kunden ist nicht dokumentiert.",
      },
      source: "https://www.toriihq.com/partners",
    },
    euHosting: {
      value: "yes",
      note: {
        en: "The help center names an EU region for customer accounts (app.euc.toriihq.com). Telemetry from AI coding tools is stored in the US by default, so ask where data for the modules you use is kept.",
        de: "Das Hilfecenter nennt eine EU-Region für Kundenkonten (app.euc.toriihq.com). Telemetrie aus KI-Programmierwerkzeugen liegt standardmäßig in den USA, fragen Sie daher, wo die Daten der genutzten Module liegen.",
      },
      source:
        "https://support.toriihq.com/hc/en-us/articles/5199815253787-Set-up-SSO-for-your-Torii-account",
    },
  },
};
