import type { Product } from "../types";

const SITE = "https://www.manageengine.com/microsoft-365-management-reporting/";
const PRICING = `${SITE}pricing-details.html`;
const LICENSES = `${SITE}microsoft-365-license-management.html`;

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
    en: "Yearly license with one help desk technician. For 500 users or mailboxes: $945 for Standard or $1,545 for Professional. Of the two paid editions, the pricing matrix lists auditing, monitoring and alerting only for Professional. It does the same for automation, but the product homepage also lists automation under Standard, so confirm that with ManageEngine. The smallest listed size is 100 users ($345 or $595). The free edition has the Professional features for up to 25 users or mailboxes; shared mailboxes, guests, and room and equipment mailboxes do not count.",
    de: "Jahreslizenz mit einem Helpdesk-Techniker. Für 500 Nutzer oder Postfächer: 945 $ für Standard oder 1.545 $ für Professional. Von den beiden Bezahleditionen führt die Preisübersicht Auditing, Überwachung und Alarme nur für Professional auf. Das gilt dort auch für Automatisierung, die Produktseite nennt sie aber auch bei Standard; klären Sie das mit ManageEngine. Die kleinste gelistete Größe sind 100 Nutzer (345 $ oder 595 $). Die kostenlose Edition hat die Professional-Funktionen für bis zu 25 Nutzer oder Postfächer; freigegebene Postfächer, Gäste sowie Raum- und Gerätepostfächer zählen nicht.",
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
      value: "yes",
      note: {
        en: "The License Details report includes the number of unassigned licenses.",
        de: "Der Bericht License Details enthält die Anzahl nicht zugewiesener Lizenzen.",
      },
      source: `${SITE}kb/microsoft-365-license-usage-tips-and-tricks.html`,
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
      value: "partial",
      note: {
        en: "Reports apps registered in Entra ID; discovery outside Entra is not described on the pages we read.",
        de: "Berichte zu in Entra ID registrierten Anwendungen; das Aufspüren außerhalb von Entra ist auf den gelesenen Seiten nicht beschrieben.",
      },
      source: `${SITE}microsoft-entra-id-reporting-tool.html`,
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
        en: "Changes licenses in bulk, and the vendor documents an automation that unassigns stale licenses.",
        de: "Ändert Lizenzen gesammelt, und der Anbieter dokumentiert eine Automatisierung, die ungenutzte Lizenzen entzieht.",
      },
      source: `${SITE}kb/how-to-automate-inactive-license-management-for-entra-id-users.html`,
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
      source: `${SITE}license.html`,
    },
    freeTier: {
      value: "yes",
      note: {
        en: "Free edition without expiry, with the Professional features for up to 25 users or mailboxes.",
        de: "Kostenlose Edition ohne Ablauf, mit den Professional-Funktionen für bis zu 25 Nutzer oder Postfächer.",
      },
      source:
        "https://store.manageengine.com/microsoft-365-management-reporting/",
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
        en: "You install it on your own Windows machine, which can be in the EU.",
        de: "Sie installieren es auf einem eigenen Windows-Rechner, der in der EU stehen kann.",
      },
      source: `${SITE}system-requirements.html`,
    },
  },
};
