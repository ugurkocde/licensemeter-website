import {
  formatPrice,
  MSP_EXTRA_TENANT_PRICE,
  MSP_INCLUDED_TENANTS,
  planPriceLabel,
} from "~/lib/pricing";

import { listJoin, NON_MICROSOFT_CONNECTORS } from "../licensemeter";
import type { Product } from "../types";

const DOCS = "https://docs.licensemeter.com";
const REPO = "https://github.com/ugurkocde/licensemeter-website";

const connectors = NON_MICROSOFT_CONNECTORS.length;

/*
 * LicenseMeter's own column in every feature table. Sources are our public
 * docs, so a reader can check each cell; prices and connector counts come
 * from the code that defines them.
 */
export const licensemeter: Product = {
  slug: "licensemeter",
  name: "LicenseMeter",
  url: "https://www.licensemeter.com",
  category: "licensemeter",
  checkedOn: "2026-12-01",
  headToHead: false,
  summary: {
    en: "A free, MIT-licensed product, hosted at licensemeter.com or self-hosted, that connects read-only to Microsoft 365, finds paid licenses on disabled or inactive accounts, unassigned paid seats and unused Copilot licenses, estimates the monthly cost where a price is available (for Copilot only on supported standalone licenses), and cross-checks a handful of other SaaS tools against Entra ID. Built for Microsoft 365 admins and MSPs who want the waste number without buying a platform.",
    de: "Ein kostenloses Produkt unter MIT-Lizenz, gehostet auf licensemeter.com oder selbst betrieben, das sich nur lesend mit Microsoft 365 verbindet, bezahlte Lizenzen auf deaktivierten oder inaktiven Konten, nicht zugewiesene bezahlte Lizenzen und ungenutzte Copilot-Lizenzen findet, die monatlichen Kosten schätzt, wenn ein Preis vorliegt (bei Copilot nur für unterstützte Einzellizenzen), und einige weitere SaaS-Anwendungen mit Entra ID abgleicht. Gebaut für Microsoft-365-Admins und MSPs, die die Verschwendung beziffern wollen, ohne eine Plattform zu kaufen.",
  },
  strengths: [],
  pickThemIf: [],
  pickUsIf: [],
  pricing: {
    en: `Free, including continuous monitoring and the client portfolio view, with no time limit and no seat or tenant limit. Optional hosted plans: Pro at ${planPriceLabel("pro", "month")} for one workspace, and MSP at ${planPriceLabel("msp", "month")} for ${MSP_INCLUDED_TENANTS} client tenants, then ${formatPrice(MSP_EXTRA_TENANT_PRICE.month)} per month for each extra one. Self-hosted installs include every feature.`,
    de: `Kostenlos, einschließlich laufender Überwachung und der Portfolio-Ansicht über Kunden-Tenants, ohne Zeitlimit und ohne Nutzer- oder Tenant-Limit. Optionale gehostete Tarife: Pro für ${planPriceLabel("pro", "month").replace("per month", "pro Monat")} für einen Workspace und MSP für ${planPriceLabel("msp", "month").replace("per month", "pro Monat")} für ${MSP_INCLUDED_TENANTS} Kunden-Tenants, jeder weitere kostet ${formatPrice(MSP_EXTRA_TENANT_PRICE.month)} pro Monat. Selbst betriebene Installationen enthalten alle Funktionen.`,
  },
  repo: { url: REPO, license: "MIT" },
  features: {
    m365InactiveUsers: {
      value: "yes",
      note: {
        en: "Disabled accounts that keep licenses, licensed accounts that were never active, and seats idle past your threshold, from sign-in activity and per-workload usage.",
        de: "Deaktivierte Konten mit Lizenz, nie aktive lizenzierte Konten und Lizenzen, die länger als Ihr Schwellenwert ungenutzt sind, aus Anmeldeaktivität und Nutzungsberichten je Dienst.",
      },
      source: `${DOCS}/findings/rules/`,
    },
    m365UnassignedSeats: {
      value: "yes",
      note: {
        en: "Paid seats bought but assigned to nobody become findings, with a monthly cost where a price is available.",
        de: "Bezahlte, aber niemandem zugewiesene Lizenzen werden als Funde ausgewiesen, mit monatlichen Kosten, wenn ein Preis vorliegt.",
      },
      source: `${DOCS}/findings/rules/`,
    },
    copilotUsage: {
      value: "yes",
      note: {
        en: "Copilot seats with no Copilot activity in the threshold window are their own finding.",
        de: "Copilot-Lizenzen ohne Copilot-Aktivität im Zeitfenster sind ein eigener Fund.",
      },
      source: `${DOCS}/findings/rules/`,
    },
    costPerFinding: {
      value: "yes",
      note: {
        en: "Findings carry an estimated monthly cost where a price is available. Some findings and notices have none, and unused Copilot seats are priced for supported standalone licenses only.",
        de: "Funde tragen geschätzte monatliche Kosten, wenn ein Preis vorliegt. Manche Funde und Hinweise haben keinen, und ungenutzte Copilot-Lizenzen werden nur für unterstützte Einzellizenzen beziffert.",
      },
      source: `${DOCS}/licenses-and-prices/`,
    },
    customPrices: {
      value: "yes",
      note: {
        en: "An editable price book per workspace, prefilled with list-price estimates.",
        de: "Eine bearbeitbare Preisliste je Workspace, vorbelegt mit Listenpreis-Schätzungen.",
      },
      source: `${DOCS}/licenses-and-prices/`,
    },
    nonMicrosoftSaas: {
      value: "yes",
      note: {
        en: `${connectors} sources: ${listJoin(NON_MICROSOFT_CONNECTORS)}. ChatGPT and Claude members are imported as lists. Far fewer than a SaaS management platform.`,
        de: `${connectors} Quellen: ${listJoin(NON_MICROSOFT_CONNECTORS, "und")}. Mitglieder von ChatGPT und Claude werden als Listen importiert. Deutlich weniger als eine SaaS-Management-Plattform.`,
      },
      source: `${DOCS}/connectors/`,
    },
    shadowItDiscovery: {
      value: "no",
      note: {
        en: "Only sources you connect or import are read. There is no discovery of unknown apps.",
        de: "Gelesen werden nur Quellen, die Sie verbinden oder importieren. Unbekannte Anwendungen werden nicht aufgespürt.",
      },
      source: `${DOCS}/connectors/`,
    },
    aiApiSpend: {
      value: "yes",
      note: {
        en: "Daily OpenAI and Anthropic API spend, kept separate from per-seat costs.",
        de: "Tägliche API-Kosten bei OpenAI und Anthropic, getrennt von den Lizenzkosten.",
      },
      source: `${DOCS}/ai-costs/`,
    },
    endpointMetering: {
      value: "partial",
      note: {
        en: "Windows apps deployed through Intune only, read from an Intune Remediation. Hosted Pro and MSP plans, or self-hosted.",
        de: "Nur Windows-Anwendungen, die über Intune verteilt werden, gelesen über eine Intune-Remediation. Gehostet in Pro und MSP, oder selbst betrieben.",
      },
      source: `${DOCS}/connectors/windows-metering/`,
    },
    renewals: {
      value: "yes",
      note: {
        en: "Contract dates and notice deadlines per vendor, shown next to the open findings they affect.",
        de: "Vertragsdaten und Kündigungsfristen je Anbieter, neben den offenen Funden, die sie betreffen.",
      },
      source: `${DOCS}/renewals/`,
    },
    automatedRemediation: {
      value: "yes",
      note: {
        en: "Opt-in, and only for directly assigned Microsoft 365 licenses. On the hosted Pro and MSP plans and in self-hosted installations, and only if an Owner connects it: one-click reclaim removes directly assigned Microsoft 365 licenses after an approved request, through a separate app with one permission, and a removal can be undone for 14 days while reclaim stays connected and a seat is free. Independently of reclaim, LicenseMeter generates a PowerShell script for the seats you pick, and your IT reviews and runs it.",
        de: "Optional und nur für direkt zugewiesene Microsoft-365-Lizenzen. In den gehosteten Tarifen Pro und MSP sowie selbst betrieben, und nur, wenn ein Owner es verbindet: Der One-Click-Reclaim entzieht direkt zugewiesene Microsoft-365-Lizenzen nach einer freigegebenen Anfrage, über eine separate App mit einer Berechtigung, und ein Entzug lässt sich 14 Tage rückgängig machen, solange Reclaim verbunden und eine Lizenz frei ist. Unabhängig vom Reclaim erzeugt LicenseMeter ein PowerShell-Skript für die gewählten Lizenzen, das Ihre IT prüft und ausführt.",
      },
      source: `${DOCS}/findings/reclaim/`,
    },
    selfHost: {
      value: "yes",
      note: {
        en: "Docker Compose, with every feature included.",
        de: "Docker Compose, mit allen Funktionen.",
      },
      source: `${DOCS}/self-hosting/`,
    },
    openSource: {
      value: "yes",
      note: { en: "MIT license.", de: "MIT-Lizenz." },
      source: REPO,
    },
    freeTier: {
      value: "yes",
      note: {
        en: "Free with no time limit, including monitoring and exports.",
        de: "Kostenlos ohne Zeitlimit, einschließlich Überwachung und Exporten.",
      },
      source: "https://www.licensemeter.com/pricing",
    },
    publicPricing: {
      value: "yes",
      note: {
        en: `Pro ${planPriceLabel("pro", "month")}, MSP ${planPriceLabel("msp", "month")}.`,
        de: `Pro ${planPriceLabel("pro", "month").replace("per month", "pro Monat")}, MSP ${planPriceLabel("msp", "month").replace("per month", "pro Monat")}.`,
      },
      source: "https://www.licensemeter.com/pricing",
    },
    mspMultiTenant: {
      value: "yes",
      note: {
        en: "The portfolio view across client tenants is in every plan. The MSP plan adds portfolio alerts and the paid features for each covered client tenant.",
        de: "Die Portfolio-Ansicht über Kunden-Tenants ist in jedem Tarif enthalten. Der MSP-Tarif ergänzt übergreifende Alarme und die Bezahlfunktionen für jeden abgedeckten Kunden-Tenant.",
      },
      source: "https://www.licensemeter.com/msp",
    },
    euHosting: {
      value: "yes",
      note: {
        en: "Hosted data lives in Frankfurt (AWS eu-central-1).",
        de: "Gehostete Daten liegen in Frankfurt (AWS eu-central-1).",
      },
      source: "https://www.licensemeter.com/security",
    },
    softwareInventory: {
      value: "partial",
      note: {
        en: "Intune-deployed Windows apps only, as part of software metering.",
        de: "Nur über Intune verteilte Windows-Anwendungen, im Rahmen der Software-Messung.",
      },
      source: `${DOCS}/connectors/windows-metering/`,
    },
    hardwareAssets: {
      value: "no",
      note: {
        en: "Not an asset register.",
        de: "Keine Asset-Verwaltung.",
      },
    },
    hostedOption: {
      value: "yes",
      note: {
        en: "licensemeter.com, free, with optional paid plans.",
        de: "licensemeter.com, kostenlos, mit optionalen Bezahltarifen.",
      },
      source: "https://www.licensemeter.com/pricing",
    },
  },
};
