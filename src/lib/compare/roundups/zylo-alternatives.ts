import { NON_MICROSOFT_CONNECTORS } from "../licensemeter";
import type { Roundup } from "../types";
import { LICENSEMETER_GAPS, SOURCED } from "./shared";

const n = NON_MICROSOFT_CONNECTORS.length;

export const zyloAlternatives: Roundup = {
  slug: "zylo-alternatives",
  subject: "zylo",
  seoTitle: "Zylo alternatives for Microsoft 365: 6 tools compared",
  seoDescription:
    "Zylo alternatives if you mostly optimize Microsoft 365 seats: LicenseMeter (free plan), CoreView, Syskit Point, Torii, BetterCloud and Vertice.",
  title: {
    en: "Zylo alternatives for Microsoft 365 and SaaS licenses",
    de: "Zylo-Alternativen für Microsoft-365- und SaaS-Lizenzen",
  },
  description: {
    en: "Alternatives to Zylo if you mostly need to optimize Microsoft 365 seats: LicenseMeter, CoreView, Syskit Point, Torii, BetterCloud and Vertice, with sourced features, hosting and prices.",
    de: "Alternativen zu Zylo, wenn Sie vor allem Microsoft-365-Lizenzen optimieren wollen: LicenseMeter, CoreView, Syskit Point, Torii, BetterCloud und Vertice, mit belegten Funktionen, Hosting und Preisen.",
  },
  answer: {
    en: `If you mostly need to optimize Microsoft 365 seats, compare LicenseMeter, CoreView and Syskit Point. LicenseMeter's Free plan uses read-only access to find paid licenses on inactive or disabled accounts, unassigned paid seats and unused Copilot licenses, with no seat or tenant limit and the client portfolio view included. It estimates the monthly cost where a price is available, for Copilot only on supported standalone licenses. CoreView adds Microsoft 365 administration and automation. Syskit Point adds governance, and its license reports need a paid add-on. If you also manage many other SaaS apps, Torii and BetterCloud are closer to Zylo, and Vertice focuses on procurement and negotiation. LicenseMeter does not discover shadow IT and covers only ${n} sources outside Microsoft 365, with ChatGPT and Claude members imported as lists.`,
    de: `Wenn Sie vor allem Microsoft-365-Lizenzen optimieren wollen, vergleichen Sie LicenseMeter, CoreView und Syskit Point. Der Free-Tarif von LicenseMeter findet mit reinem Lesezugriff bezahlte Lizenzen auf inaktiven oder deaktivierten Konten, nicht zugewiesene bezahlte Lizenzen und ungenutzte Copilot-Lizenzen, ohne Nutzer- oder Tenant-Limit und einschließlich der Portfolio-Ansicht über Kunden-Tenants. Er schätzt die monatlichen Kosten, wenn ein Preis vorliegt, bei Copilot nur für unterstützte Einzellizenzen. CoreView ergänzt Administration und Automatisierung für Microsoft 365. Syskit Point ergänzt Governance, und seine Lizenzberichte brauchen ein kostenpflichtiges Zusatzmodul. Wenn Sie auch viele andere SaaS-Anwendungen verwalten, liegen Torii und BetterCloud näher an Zylo, und Vertice konzentriert sich auf Einkauf und Verhandlung. LicenseMeter erkennt keine Schatten-IT und deckt nur ${n} Quellen außerhalb von Microsoft 365 ab, wobei Mitglieder von ChatGPT und Claude als Listen importiert werden.`,
  },
  pricingTable: {
    title: {
      en: "What the Zylo alternatives cost",
      de: "Was die Zylo-Alternativen kosten",
    },
    note: {
      en: "Zylo itself is quote-based: no prices on its own site and no free plan. Its AWS Marketplace listing shows $50,000 for 12 months and asks buyers to request a private offer. Prices are as each vendor publishes them, in the vendor's own currency, and each row links its source.",
      de: "Zylo selbst gibt es nur auf Anfrage: keine Preise auf der eigenen Website und kein kostenloser Tarif. Der Eintrag im AWS Marketplace zeigt 50.000 $ für 12 Monate und bittet um Anfrage eines individuellen Angebots. Die Preise stehen so da, wie jeder Anbieter sie veröffentlicht, in der Währung des Anbieters, und jede Zeile verlinkt ihre Quelle.",
    },
  },
  intro: [
    {
      en: "The first three tools are built for Microsoft 365. The other three manage SaaS across vendors, like Zylo. Which group fits depends on where your money goes: Microsoft 365 seats or many other apps.",
      de: "Die ersten drei Tools sind für Microsoft 365 gebaut. Die anderen drei verwalten SaaS über viele Anbieter, so wie Zylo. Welche Gruppe passt, hängt davon ab, wohin Ihr Geld fließt: in Microsoft-365-Lizenzen oder in viele andere Anwendungen.",
    },
    {
      en: "Ownership in this market changed in 2026. Freshworks acquired Torii in October 2026. CoreStack acquired BetterCloud (announced 31 March 2026). Vertice acquired Vendr (announced 1 June 2026). Ask each vendor about roadmap and contract terms before you sign.",
      de: "Die Eigentümer in diesem Markt haben sich 2026 geändert. Freshworks hat Torii im Oktober 2026 übernommen. CoreStack hat BetterCloud übernommen (bekanntgegeben am 31. März 2026). Vertice hat Vendr übernommen (bekanntgegeben am 1. Juni 2026). Fragen Sie jeden Anbieter vor dem Vertrag nach Roadmap und Vertragsbedingungen.",
    },
  ],
  criteria: [
    {
      en: "It finds unused Microsoft 365 licenses, or it manages SaaS licenses or spend across vendors.",
      de: "Es findet ungenutzte Microsoft-365-Lizenzen oder verwaltet SaaS-Lizenzen oder -Ausgaben über mehrere Anbieter.",
    },
    {
      en: "It was on sale or maintained when we checked in January 2027.",
      de: "Es wurde verkauft oder gepflegt, als wir im Januar 2027 geprüft haben.",
    },
    SOURCED,
  ],
  entries: [
    {
      product: "licensemeter",
      bestFor: {
        en: "Microsoft 365 teams that want to find unused seats and see estimated costs, where a price is available, before they buy a platform.",
        de: "Microsoft-365-Teams, die ungenutzte Lizenzen finden und geschätzte Kosten sehen wollen, sofern ein Preis vorliegt, bevor sie eine Plattform kaufen.",
      },
      verdict: {
        en: `The Free plan has no time limit, and paid hosted plans (Pro and MSP) exist. It is open source, EU-hosted and can be self-hosted, with findings for Microsoft 365 and Copilot. No shadow IT discovery. ${LICENSEMETER_GAPS.en}`,
        de: `Der Free-Tarif hat kein Zeitlimit, und es gibt bezahlte gehostete Tarife (Pro und MSP). Es ist quelloffen, in der EU gehostet und lässt sich selbst betreiben, mit Funden zu Microsoft 365 und Copilot. Keine Erkennung von Schatten-IT. ${LICENSEMETER_GAPS.de}`,
      },
    },
    {
      product: "coreview",
      bestFor: {
        en: "Enterprise IT teams that want Microsoft 365 administration, automation and licensing in one platform.",
        de: "IT-Teams in Konzernen, die Administration, Automatisierung und Lizenzen für Microsoft 365 in einer Plattform wollen.",
      },
      verdict: {
        en: "Adds Microsoft 365 administration and automation: workflows that assign or remove licenses, cost reports per department and configuration backup. The platform plans are quote-based. A separate read-only tool, Tenant Observer, is free. It lists no license sources outside Microsoft 365 and on-premises Active Directory and Exchange.",
        de: "Ergänzt Administration und Automatisierung für Microsoft 365: Workflows, die Lizenzen zuweisen oder entziehen, Kostenberichte je Abteilung und Konfigurationssicherung. Die Tarife der Plattform gibt es auf Anfrage. Ein separates, nur lesendes Werkzeug, Tenant Observer, ist kostenlos. Lizenzquellen außerhalb von Microsoft 365 und lokalem Active Directory und Exchange führt es nicht auf.",
      },
    },
    {
      product: "syskit-point",
      bestFor: {
        en: "Teams that want Microsoft 365 governance, with license reports as one part of it.",
        de: "Teams, die Governance für Microsoft 365 wollen, mit Lizenzberichten als einem Teil davon.",
      },
      verdict: {
        en: "Adds permissions, external sharing and auditing. Admins can revoke licenses directly from its license reports and see possible savings by department. Check that the License Optimization add-on, priced on request, is available for your plan. There is a 21-day trial and no free plan.",
        de: "Ergänzt Berechtigungen, externe Freigaben und Auditing. Admins können Lizenzen direkt aus den Lizenzberichten entziehen und mögliche Einsparungen nach Abteilung sehen. Klären Sie, ob das Zusatzmodul License Optimization, Preis auf Anfrage, für Ihren Tarif verfügbar ist. Es gibt eine Testphase von 21 Tagen und keinen kostenlosen Tarif.",
      },
    },
    {
      product: "torii",
      bestFor: {
        en: "Shadow IT discovery and automated joiner, mover and leaver workflows.",
        de: "Erkennung von Schatten-IT und automatisierte Ein-, Wechsel- und Austritts-Workflows.",
      },
      verdict: {
        en: "Hundreds of integrations, no-code workflows that reclaim seats, and, with the AI module, reporting per person for paid Copilot seats. Quote-based. Ask about the roadmap after the Freshworks acquisition.",
        de: "Hunderte Integrationen, No-Code-Workflows zum Zurückholen von Lizenzen und, mit dem KI-Modul, Berichte je Person zu bezahlten Copilot-Lizenzen. Preise auf Anfrage. Fragen Sie nach der Roadmap nach der Übernahme durch Freshworks.",
      },
    },
    {
      product: "bettercloud",
      bestFor: {
        en: "Automating onboarding and offboarding across Google Workspace and Microsoft 365.",
        de: "Ein- und Austritte über Google Workspace und Microsoft 365 automatisieren.",
      },
      verdict: {
        en: "Deep workflow automation and AI governance, with a free Spend Optimization Basic tier. Customer personal data is stored in the United States. Ask about the roadmap after the CoreStack acquisition.",
        de: "Tiefe Workflow-Automatisierung und KI-Governance, mit kostenlosem Tarif Spend Optimization Basic. Personenbezogene Kundendaten liegen in den USA. Fragen Sie nach der Roadmap nach der Übernahme durch CoreStack.",
      },
    },
    {
      product: "vertice",
      bestFor: {
        en: "Finance and procurement teams that want negotiation done for them.",
        de: "Finanz- und Einkaufsteams, die Verhandlungen abgeben wollen.",
      },
      verdict: {
        en: "Procurement workflows, a large pricing dataset and contractually guaranteed savings in the Spend Optimization plan, which starts at $40,000. It documents usage monitoring from SSO data and lists no per-app license connectors for it. Vertice says it stores personal information primarily in the European Economic Area, so ask where your platform data is kept.",
        de: "Beschaffungs-Workflows, ein großer Preisdatenbestand und vertraglich garantierte Einsparungen im Tarif Spend Optimization, der bei 40.000 $ beginnt. Dokumentiert ist eine Nutzungsanalyse aus SSO-Daten, Lizenz-Konnektoren je Anwendung sind dafür nicht aufgeführt. Vertice speichert personenbezogene Daten nach eigener Aussage vorrangig im Europäischen Wirtschaftsraum, fragen Sie daher, wo Ihre Plattformdaten liegen.",
      },
    },
  ],
  featureKeys: [
    "m365InactiveUsers",
    "m365UnassignedSeats",
    "copilotUsage",
    "costPerFinding",
    "customPrices",
    "nonMicrosoftSaas",
    "shadowItDiscovery",
    "aiApiSpend",
    "renewals",
    "automatedRemediation",
    "freeTier",
    "publicPricing",
    "euHosting",
  ],
  related: [
    {
      href: "/compare/best-microsoft-365-license-management-tools",
      deHref: "/de/compare/best-microsoft-365-license-management-tools",
      label: {
        en: "Microsoft 365 license management tools",
        de: "Tools für Microsoft-365-Lizenzmanagement",
      },
      body: {
        en: "More tools compared for finding and reclaiming unused Microsoft 365 seats.",
        de: "Weitere Tools im Vergleich, um ungenutzte Microsoft-365-Lizenzen zu finden und zurückzuholen.",
      },
    },
    {
      href: "/compare/unused-copilot-license-tools",
      deHref: "/de/compare/unused-copilot-license-tools",
      label: {
        en: "Unused Copilot license tools",
        de: "Tools für ungenutzte Copilot-Lizenzen",
      },
      body: {
        en: "Which tools show Copilot seats that nobody uses.",
        de: "Welche Tools Copilot-Lizenzen zeigen, die niemand nutzt.",
      },
    },
    {
      href: "/compare/coreview-alternatives",
      deHref: "/de/compare/coreview-alternatives",
      label: {
        en: "CoreView alternatives",
        de: "CoreView-Alternativen",
      },
      body: {
        en: "For teams that use or consider CoreView mainly for licenses.",
        de: "Für Teams, die CoreView vor allem für Lizenzen nutzen oder prüfen.",
      },
    },
    {
      href: "/compare/torii",
      deHref: "/de/compare/torii",
      label: {
        en: "LicenseMeter vs Torii",
        de: "LicenseMeter vs. Torii",
      },
      body: {
        en: "A head-to-head look at the SaaS management platform now owned by Freshworks.",
        de: "Ein direkter Vergleich mit der SaaS-Management-Plattform, die jetzt Freshworks gehört.",
      },
    },
    {
      href: "/compare/bettercloud",
      deHref: "/de/compare/bettercloud",
      label: {
        en: "LicenseMeter vs BetterCloud",
        de: "LicenseMeter vs. BetterCloud",
      },
      body: {
        en: "A head-to-head look at the workflow platform now owned by CoreStack.",
        de: "Ein direkter Vergleich mit der Workflow-Plattform, die jetzt CoreStack gehört.",
      },
    },
  ],
  updated: "2027-01-02",
};
