import type { Product } from "../types";

const SITE = "https://www.manageengine.com/microsoft-365-management-reporting/";
const PRICING = `${SITE}pricing-details.html`;
const LICENSES = `${SITE}microsoft-365-license-management.html`;
const EDITIONS = `${SITE}help/getting-started/licensing-microsoft-365-manager-plus.html`;

export const m365ManagerPlus: Product = {
  slug: "m365-manager-plus",
  name: "ManageEngine M365 Manager Plus",
  url: SITE,
  category: "m365",
  checkedOn: "2026-12-29",
  headToHead: false,
  summary: {
    en: "An on-premises application for Microsoft 365 reporting, management, auditing and monitoring that you install on a Windows machine. License reports and bulk license changes are part of it.",
    de: "Eine lokal installierte Windows-Anwendung für Berichte, Verwaltung, Auditing und Überwachung von Microsoft 365. Lizenzberichte und Massenänderungen an Lizenzen gehören dazu.",
  },
  strengths: [
    {
      en: "Published yearly prices by number of users or mailboxes.",
      de: "Veröffentlichte Jahrespreise nach Anzahl der Nutzer oder Postfächer.",
    },
    {
      en: "A Stale Microsoft 365 Licenses report based on last activity, and bulk license changes for users and groups.",
      de: "Ein Bericht Stale Microsoft 365 Licenses auf Basis der letzten Aktivität und Massenänderungen an Lizenzen für Konten und Gruppen.",
    },
    {
      en: "Manages several Microsoft 365 tenants from one interface.",
      de: "Verwaltet mehrere Microsoft-365-Tenants in einer Oberfläche.",
    },
  ],
  pickThemIf: [],
  pickUsIf: [],
  pricing: {
    en: "Yearly license with one help desk technician. For 500 users or mailboxes: $945 for Standard or $1,545 for Professional, which adds auditing, monitoring, alerting and automation. The smallest listed size is 100 users ($345 or $595). Free for up to 25 users or mailboxes.",
    de: "Jahreslizenz mit einem Helpdesk-Techniker. Für 500 Nutzer oder Postfächer: 945 $ für Standard oder 1.545 $ für Professional, das Auditing, Überwachung, Alarme und Automatisierung ergänzt. Die kleinste gelistete Größe sind 100 Nutzer (345 $ oder 595 $). Kostenlos für bis zu 25 Nutzer oder Postfächer.",
  },
  features: {
    m365InactiveUsers: {
      value: "yes",
      note: {
        en: "The Stale Microsoft 365 Licenses report lists unused licenses based on last activity.",
        de: "Der Bericht Stale Microsoft 365 Licenses listet ungenutzte Lizenzen nach letzter Aktivität.",
      },
      source: LICENSES,
    },
    m365UnassignedSeats: {
      value: "partial",
      note: {
        en: "The License Details report shows valid, expired and assigned license counts; a separate report of unassigned seats is not described.",
        de: "Der Bericht License Details zeigt die Anzahl gültiger, abgelaufener und zugewiesener Lizenzen; ein eigener Bericht zu nicht zugewiesenen Lizenzen ist nicht beschrieben.",
      },
      source: LICENSES,
    },
    copilotUsage: {
      value: "unknown",
      note: {
        en: "No report of unused Copilot licenses found on the pages we read.",
        de: "Kein Bericht zu ungenutzten Copilot-Lizenzen auf den gelesenen Seiten gefunden.",
      },
      source: LICENSES,
    },
    costPerFinding: {
      value: "unknown",
      note: {
        en: "Cost figures on license reports are not described on the pages we read.",
        de: "Kostenangaben in Lizenzberichten sind auf den gelesenen Seiten nicht beschrieben.",
      },
      source: LICENSES,
    },
    customPrices: {
      value: "unknown",
      note: {
        en: "Not described on the pages we read.",
        de: "Auf den gelesenen Seiten nicht beschrieben.",
      },
      source: LICENSES,
    },
    nonMicrosoftSaas: {
      value: "unknown",
      note: {
        en: "Describes Microsoft 365 services; no other SaaS license sources found on the pages we read.",
        de: "Beschrieben sind Microsoft-365-Dienste; andere SaaS-Lizenzquellen haben wir auf den gelesenen Seiten nicht gefunden.",
      },
      source: SITE,
    },
    shadowItDiscovery: {
      value: "unknown",
      note: {
        en: "Not described on the pages we read.",
        de: "Auf den gelesenen Seiten nicht beschrieben.",
      },
      source: SITE,
    },
    aiApiSpend: {
      value: "unknown",
      note: {
        en: "Not described on the pages we read.",
        de: "Auf den gelesenen Seiten nicht beschrieben.",
      },
      source: SITE,
    },
    endpointMetering: {
      value: "unknown",
      note: {
        en: "Not described on the pages we read.",
        de: "Auf den gelesenen Seiten nicht beschrieben.",
      },
      source: SITE,
    },
    renewals: {
      value: "partial",
      note: {
        en: "Reports license purchase and expiration dates for Microsoft 365; contracts with other vendors are not described.",
        de: "Zeigt Kauf- und Ablaufdaten von Microsoft-365-Lizenzen; Verträge anderer Anbieter sind nicht beschrieben.",
      },
      source: LICENSES,
    },
    automatedRemediation: {
      value: "yes",
      note: {
        en: "Bulk license changes for users and groups.",
        de: "Massenänderungen an Lizenzen für Konten und Gruppen.",
      },
      source: LICENSES,
    },
    selfHost: {
      value: "yes",
      note: {
        en: "An on-premises product, installed on Windows or Windows Server.",
        de: "Ein lokal betriebenes Produkt, installiert auf Windows oder Windows Server.",
      },
      source: `${SITE}system-requirements.html`,
    },
    openSource: {
      value: "no",
      note: { en: "Proprietary.", de: "Proprietär." },
      source: EDITIONS,
    },
    freeTier: {
      value: "yes",
      note: {
        en: "Free edition without expiry, limited to 25 users or mailboxes.",
        de: "Kostenlose Edition ohne Ablauf, begrenzt auf 25 Nutzer oder Postfächer.",
      },
      source: EDITIONS,
    },
    publicPricing: {
      value: "yes",
      note: {
        en: "Yearly prices listed from 100 to 5,000 users or mailboxes.",
        de: "Jahrespreise sind für 100 bis 5.000 Nutzer oder Postfächer gelistet.",
      },
      source: PRICING,
    },
    mspMultiTenant: {
      value: "yes",
      note: {
        en: "Several Microsoft 365 tenants in one interface.",
        de: "Mehrere Microsoft-365-Tenants in einer Oberfläche.",
      },
      source: SITE,
    },
    euHosting: {
      value: "yes",
      note: {
        en: "Data stays in your own environment, wherever you install it.",
        de: "Die Daten bleiben in Ihrer eigenen Umgebung, dort, wo Sie installieren.",
      },
      source: SITE,
    },
  },
};
