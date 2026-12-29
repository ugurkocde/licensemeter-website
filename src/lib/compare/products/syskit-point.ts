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
      en: "Removes licenses from the report, including those assigned through security groups, by taking the person out of the group. Dynamic groups are excluded, and local Active Directory groups need its On-Prem Agent.",
      de: "Entzieht Lizenzen direkt aus dem Bericht, auch über Sicherheitsgruppen zugewiesene, indem die Person aus der Gruppe entfernt wird. Dynamische Gruppen sind ausgenommen, und lokale Active-Directory-Gruppen brauchen den On-Prem Agent.",
    },
    {
      en: "Splits license costs and possible savings by department, location or company.",
      de: "Teilt Lizenzkosten und mögliche Einsparungen nach Abteilung, Standort oder Firma auf.",
    },
  ],
  pickThemIf: [],
  pickUsIf: [],
  pricing: {
    en: "Per year and unique Microsoft 365 account with a paid license (licensed guests and resource accounts can count), minimum 100 accounts: Management from EUR 10, Security from EUR 20, Governance from EUR 30. For 500 such accounts, those starting rates work out to EUR 5,000, EUR 10,000 or EUR 15,000 a year before volume discounts. The license reports need the License Optimization add-on, priced on request. The pricing page offers it for every plan, but the settings documentation names Security & Compliance and higher, so confirm that for Management with Syskit.",
    de: "Pro Jahr und eindeutigem Microsoft-365-Konto mit bezahlter Lizenz (lizenzierte Gäste und Ressourcenkonten können mitzählen), mindestens 100 Konten: Management ab 10 EUR, Security ab 20 EUR, Governance ab 30 EUR. Für 500 solcher Konten ergeben diese Einstiegspreise rechnerisch 5.000, 10.000 oder 15.000 EUR pro Jahr vor Mengenrabatt. Die Lizenzberichte brauchen das Zusatzmodul License Optimization, Preis auf Anfrage. Die Preisseite bietet es für jeden Tarif an, die Dokumentation der Einstellungen nennt aber Security & Compliance und höher; klären Sie das für Management mit Syskit.",
  },
  features: {
    m365InactiveUsers: {
      value: "yes",
      note: {
        en: "The Licenses Assigned to Inactive Users report covers inactive users and blocked sign-ins. Part of the License Optimization add-on.",
        de: "Der Bericht Licenses Assigned to Inactive Users zeigt inaktive Konten und Konten mit gesperrter Anmeldung. Teil des Zusatzmoduls License Optimization.",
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
        en: "Shows annual savings totals, savings by add-on license and optional price columns on each redundant license. An amount is not documented for every type of finding.",
        de: "Zeigt jährliche Einsparungen als Summen, Einsparungen je Zusatzlizenz und optionale Preisspalten je überlappender Lizenz. Ein Betrag ist nicht für jede Art von Fund dokumentiert.",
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
      value: "partial",
      note: {
        en: "Inventories apps registered in Entra ID; discovery of SaaS apps outside Entra is not described on the pages we read.",
        de: "Inventarisiert in Entra ID registrierte Anwendungen; das Aufspüren von SaaS-Anwendungen außerhalb von Entra ist auf den gelesenen Seiten nicht beschrieben.",
      },
      source: `${DOCS}/ai-agents-and-apps/reports/entra-apps-reports/`,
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
      value: "partial",
      note: {
        en: "Helps estimate Microsoft 365 license quantity and cost at renewal; tracking of contract dates is not described on the pages we read.",
        de: "Hilft, Menge und Kosten der Microsoft-365-Lizenzen zur Verlängerung abzuschätzen; eine Verwaltung von Vertragsdaten ist auf den gelesenen Seiten nicht beschrieben.",
      },
      source: REPORTS,
    },
    automatedRemediation: {
      value: "yes",
      note: {
        en: "An admin removes licenses from the report, one by one or in bulk. For a license assigned through a security group, Syskit Point takes the person out of the group. Dynamic groups are excluded, and local Active Directory groups need its On-Prem Agent.",
        de: "Admins entziehen Lizenzen direkt aus dem Bericht, einzeln oder gesammelt. Bei einer über eine Sicherheitsgruppe zugewiesenen Lizenz entfernt Syskit Point die Person aus der Gruppe. Dynamische Gruppen sind ausgenommen, und lokale Active-Directory-Gruppen brauchen den On-Prem Agent.",
      },
      source: REPORTS,
    },
    selfHost: {
      value: "yes",
      note: {
        en: "Enterprise plan only, in your own Azure tenant, minimum 1,000 users.",
        de: "Nur im Enterprise-Tarif, im eigenen Azure-Tenant, mindestens 1.000 Nutzer.",
      },
      source: PRICING,
    },
    openSource: {
      value: "no",
      note: { en: "Proprietary.", de: "Proprietär." },
      source: "https://www.syskit.com/eula",
    },
    freeTier: {
      value: "no",
      note: {
        en: "A 21-day free trial; after that you choose a paid plan to keep using it.",
        de: "Eine kostenlose Testphase von 21 Tagen; danach wählen Sie für die weitere Nutzung einen Bezahltarif.",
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
        en: "You choose where customer data is hosted: US, EU or Australia.",
        de: "Sie wählen, wo Kundendaten gehostet werden: USA, EU oder Australien.",
      },
      source: "https://www.syskit.com/legal/data-processing-addendum",
    },
  },
};
