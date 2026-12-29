import type { Product } from "../types";

const PRICING = "https://www.syskit.com/pricing";
const DOCS = "https://docs.syskit.com/point";
const REPORTS = `${DOCS}/reporting/licenses-reports/`;
const SETTINGS = `${DOCS}/configuration/customize-license-reports/`;

export const syskitPoint: Product = {
  slug: "syskit-point",
  name: "Syskit Point",
  url: "https://www.syskit.com",
  category: "m365",
  checkedOn: "2026-12-29",
  headToHead: false,
  summary: {
    en: "A Microsoft 365 governance platform for inventory, permissions, external sharing, auditing and workspace lifecycle. License reports come in a separate License Optimization add-on.",
    de: "Eine Governance-Plattform für Microsoft 365: Inventar, Berechtigungen, externe Freigaben, Auditing und Lebenszyklus von Arbeitsbereichen. Lizenzberichte gibt es im separaten Zusatzmodul License Optimization.",
  },
  strengths: [
    {
      en: "Finds licenses with overlapping functions on the same person and unused Copilot, Power BI and Visio add-ons.",
      de: "Findet Lizenzen mit überlappenden Funktionen bei derselben Person und ungenutzte Zusatzlizenzen für Copilot, Power BI und Visio.",
    },
    {
      en: "Removes licenses from the report, including group-assigned ones, by taking the person out of the group (not possible for dynamic groups).",
      de: "Entzieht Lizenzen direkt aus dem Bericht, auch über Gruppen zugewiesene, indem die Person aus der Gruppe entfernt wird (bei dynamischen Gruppen nicht möglich).",
    },
    {
      en: "Splits license costs and possible savings by department, location or company.",
      de: "Teilt Lizenzkosten und mögliche Einsparungen nach Abteilung, Standort oder Firma auf.",
    },
  ],
  pickThemIf: [],
  pickUsIf: [],
  pricing: {
    en: "Per licensed Microsoft 365 user and year, minimum 100 users: Management from EUR 10, Security from EUR 20, Governance from EUR 30. At 500 users that is EUR 5,000, EUR 10,000 or EUR 15,000 a year before volume discounts. The License Optimization add-on costs extra and has no published price.",
    de: "Je lizenziertem Microsoft-365-Nutzer und Jahr, mindestens 100 Nutzer: Management ab 10 EUR, Security ab 20 EUR, Governance ab 30 EUR. Bei 500 Nutzern sind das 5.000, 10.000 oder 15.000 EUR pro Jahr vor Mengenrabatt. Das Zusatzmodul License Optimization kostet extra und hat keinen veröffentlichten Preis.",
  },
  features: {
    m365InactiveUsers: {
      value: "yes",
      note: {
        en: "The Licenses Assigned to Inactive Users report covers inactive users and blocked sign-ins, with a threshold you set (30 days by default). Part of the License Optimization add-on.",
        de: "Der Bericht Licenses Assigned to Inactive Users zeigt inaktive Konten und Konten mit gesperrter Anmeldung, mit einstellbarem Schwellenwert (standardmäßig 30 Tage). Teil des Zusatzmoduls License Optimization.",
      },
      source: REPORTS,
    },
    m365UnassignedSeats: {
      value: "yes",
      note: {
        en: "The Licenses Overview report shows unassigned licenses per product. Part of the License Optimization add-on.",
        de: "Der Bericht Licenses Overview zeigt nicht zugewiesene Lizenzen je Produkt. Teil des Zusatzmoduls License Optimization.",
      },
      source: REPORTS,
    },
    copilotUsage: {
      value: "yes",
      note: {
        en: "Copilot is one of the licenses the Unused Add-on Licenses report counts. Part of the License Optimization add-on.",
        de: "Copilot gehört zu den Lizenzen, die der Bericht Unused Add-on Licenses zählt. Teil des Zusatzmoduls License Optimization.",
      },
      source: REPORTS,
    },
    costPerFinding: {
      value: "partial",
      note: {
        en: "Shows annual potential savings for inactive users, unused add-ons and redundant licenses as totals; the docs do not show a savings figure on each finding.",
        de: "Zeigt mögliche jährliche Einsparungen für inaktive Konten, ungenutzte Zusatzlizenzen und überlappende Lizenzen als Summen; eine Einsparung je einzelnem Fund zeigt die Dokumentation nicht.",
      },
      source: REPORTS,
    },
    customPrices: {
      value: "yes",
      note: {
        en: "You enter the monthly price per user for each license in the settings.",
        de: "In den Einstellungen geben Sie je Lizenz den Monatspreis pro Nutzer ein.",
      },
      source: SETTINGS,
    },
    nonMicrosoftSaas: {
      value: "unknown",
      note: {
        en: "Describes Microsoft 365 and Power Platform; no other SaaS license sources found on the pages we read.",
        de: "Beschrieben sind Microsoft 365 und Power Platform; andere SaaS-Lizenzquellen haben wir auf den gelesenen Seiten nicht gefunden.",
      },
      source: PRICING,
    },
    shadowItDiscovery: {
      value: "unknown",
      note: {
        en: "Discovery of unsanctioned SaaS apps is not described on the pages we read.",
        de: "Das Aufspüren nicht freigegebener SaaS-Anwendungen ist auf den gelesenen Seiten nicht beschrieben.",
      },
      source: PRICING,
    },
    aiApiSpend: {
      value: "unknown",
      note: {
        en: "Reports AI agents and their permissions; API spend is not described on the pages we read.",
        de: "Berichtet über KI-Agenten und ihre Berechtigungen; API-Kosten sind auf den gelesenen Seiten nicht beschrieben.",
      },
      source: PRICING,
    },
    endpointMetering: {
      value: "unknown",
      note: {
        en: "Not described on the pages we read.",
        de: "Auf den gelesenen Seiten nicht beschrieben.",
      },
      source: PRICING,
    },
    renewals: {
      value: "unknown",
      note: {
        en: "The overview report helps estimate cost at renewal; tracking of contract dates is not described on the pages we read.",
        de: "Der Übersichtsbericht hilft, die Kosten bei der Verlängerung zu schätzen; eine Verwaltung von Vertragsdaten ist auf den gelesenen Seiten nicht beschrieben.",
      },
      source: REPORTS,
    },
    automatedRemediation: {
      value: "yes",
      note: {
        en: "An admin removes licenses from the report, one by one or in bulk. For a license assigned through a security group, Syskit Point takes the person out of the group; dynamic groups are excluded.",
        de: "Admins entziehen Lizenzen direkt aus dem Bericht, einzeln oder gesammelt. Bei einer über eine Sicherheitsgruppe zugewiesenen Lizenz entfernt Syskit Point die Person aus der Gruppe; dynamische Gruppen sind ausgenommen.",
      },
      source: REPORTS,
    },
    selfHost: {
      value: "yes",
      note: {
        en: "Enterprise plan only, in your own Azure subscription, minimum 1,000 users.",
        de: "Nur im Enterprise-Tarif, im eigenen Azure-Abonnement, mindestens 1.000 Nutzer.",
      },
      source: `${DOCS}/faq/licensing/`,
    },
    openSource: {
      value: "no",
      note: { en: "Proprietary.", de: "Proprietär." },
      source: PRICING,
    },
    freeTier: {
      value: "no",
      note: {
        en: "A 21-day free trial, then a paid plan.",
        de: "Eine kostenlose Testphase von 21 Tagen, danach ein Bezahltarif.",
      },
      source: PRICING,
    },
    publicPricing: {
      value: "partial",
      note: {
        en: "Starting prices for three plans are published; Enterprise and the License Optimization add-on are on request.",
        de: "Einstiegspreise für drei Tarife sind veröffentlicht; Enterprise und das Zusatzmodul License Optimization gibt es auf Anfrage.",
      },
      source: PRICING,
    },
    mspMultiTenant: {
      value: "unknown",
      note: {
        en: "Has a partner program for MSPs; one view across several client tenants is not described on the pages we read.",
        de: "Es gibt ein Partnerprogramm für MSPs; eine gemeinsame Ansicht über mehrere Kunden-Tenants ist auf den gelesenen Seiten nicht beschrieben.",
      },
      source: "https://www.syskit.com/company/partner-program/",
    },
    euHosting: {
      value: "yes",
      note: {
        en: "In the Azure region of your choice with the paid Managed Dedicated Deployment add-on.",
        de: "In der Azure-Region Ihrer Wahl mit dem kostenpflichtigen Zusatzmodul Managed Dedicated Deployment.",
      },
      source: PRICING,
    },
  },
};
