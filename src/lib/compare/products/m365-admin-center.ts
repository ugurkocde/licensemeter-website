import type { Product } from "../types";

const LEARN = "https://learn.microsoft.com/en-us";
const ACTIVE_USERS = `${LEARN}/microsoft-365/admin/activity-reports/active-users-ww`;
const COPILOT = `${LEARN}/microsoft-365/admin/activity-reports/microsoft-365-copilot-usage`;
const LICENSES = `${LEARN}/microsoft-365/commerce/licenses/subscriptions-and-licenses`;
const OVERVIEW = `${LEARN}/microsoft-365/admin/admin-overview/admin-center-overview`;
const COST_MANAGEMENT = `${LEARN}/copilot/plan/usage-based-billing-overview-copilot-credits`;

/*
 * The admin center belongs in an honest roundup: it is free, included and
 * authoritative. Every cell is sourced from Microsoft Learn. The detailed
 * comparison lives on the hand-written /compare/m365-admin-center page.
 */
export const m365AdminCenterProduct: Product = {
  slug: "m365-admin-center",
  name: "Microsoft 365 admin center",
  url: "https://admin.microsoft.com",
  category: "microsoft",
  checkedOn: "2026-12-10",
  headToHead: false,
  comparePath: "/compare/m365-admin-center",
  summary: {
    en: "Microsoft's own console for every Microsoft 365 tenant: buying and assigning licenses under Billing, and usage reports per workload, including a Copilot usage report, under Reports > Usage.",
    de: "Die Konsole von Microsoft für jeden Microsoft-365-Tenant: Lizenzen kaufen und zuweisen unter Abrechnung, Nutzungsberichte je Dienst einschließlich eines Copilot-Nutzungsberichts unter Berichte > Nutzung.",
  },
  strengths: [
    {
      en: "Included with every tenant and the source of truth for license counts.",
      de: "In jedem Tenant enthalten und maßgeblich für Lizenzzahlen.",
    },
    {
      en: "Where licenses are actually assigned and removed, so nothing extra needs access.",
      de: "Hier werden Lizenzen tatsächlich zugewiesen und entzogen, ohne zusätzlichen Zugriff.",
    },
  ],
  pickThemIf: [
    {
      en: "Your tenant is small enough to review by hand and you only need Microsoft 365.",
      de: "Ihr Tenant ist klein genug für eine Prüfung von Hand und Sie brauchen nur Microsoft 365.",
    },
  ],
  pickUsIf: [
    {
      en: "You want inactive seats joined across workloads per person and priced, every night, without exporting reports.",
      de: "Sie wollen inaktive Lizenzen je Person über alle Dienste zusammengeführt und beziffert, jede Nacht, ohne Berichte zu exportieren.",
    },
  ],
  pricing: {
    en: "Included with Microsoft 365 business and enterprise subscriptions.",
    de: "In Microsoft-365-Abonnements für Unternehmen enthalten.",
  },
  features: {
    m365InactiveUsers: {
      value: "partial",
      note: {
        en: "The Active users report shows, per user, last active dates and whether a license is assigned for each of five services. Its documented columns have no sign-in dates or prices. Those are up to you.",
        de: "Der Bericht „Aktive Benutzer“ zeigt je Person das Datum der letzten Aktivität und ob für jeden von fünf Diensten eine Lizenz zugewiesen ist. Die dokumentierten Spalten enthalten keine Zeitpunkte der letzten Anmeldung und keine Preise. Das bleibt Ihnen überlassen.",
      },
      source: ACTIVE_USERS,
    },
    m365UnassignedSeats: {
      value: "yes",
      note: {
        en: "Billing > Licenses shows assigned and available licenses per product.",
        de: "Abrechnung > Lizenzen zeigt zugewiesene und verfügbare Lizenzen je Produkt.",
      },
      source: LICENSES,
    },
    copilotUsage: {
      value: "yes",
      note: {
        en: "The Copilot usage report lists each licensed user's last Copilot activity over up to 180 days. Names are hidden by default.",
        de: "Der Copilot-Nutzungsbericht zeigt für jede lizenzierte Person die letzte Copilot-Aktivität über bis zu 180 Tage. Namen sind standardmäßig ausgeblendet.",
      },
      source: COPILOT,
    },
    costPerFinding: {
      value: "no",
      note: {
        en: "Usage reports show activity metrics such as counts and last activity dates. Copilot > Cost management tracks Copilot Credit spend, and Billing > Cost management shows invoiced costs by product for Microsoft Customer Agreement accounts, but neither is documented to put a cost on an idle seat.",
        de: "Nutzungsberichte zeigen Aktivitätskennzahlen wie Anzahlen und das Datum der letzten Aktivität. Copilot > Kostenverwaltung erfasst Ausgaben in Copilot Credits, und Abrechnung > Kostenverwaltung zeigt bei Konten mit Microsoft-Kundenvereinbarung fakturierte Kosten je Produkt, doch für keines von beiden ist dokumentiert, dass es die Kosten einer ungenutzten Lizenz beziffert.",
      },
      source: COST_MANAGEMENT,
    },
    customPrices: {
      value: "no",
      note: {
        en: "No place to record negotiated prices.",
        de: "Kein Ort für verhandelte Preise.",
      },
    },
    nonMicrosoftSaas: {
      value: "no",
      note: {
        en: "Microsoft subscriptions only.",
        de: "Nur Microsoft-Abonnements.",
      },
    },
    shadowItDiscovery: {
      value: "no",
      note: {
        en: "Not in the admin center. Microsoft Defender for Cloud Apps, a separate product, discovers cloud apps.",
        de: "Nicht im Admin Center. Microsoft Defender for Cloud Apps, ein separates Produkt, erkennt Cloud-Anwendungen.",
      },
      source: `${LEARN}/defender-cloud-apps/what-is-defender-for-cloud-apps`,
    },
    aiApiSpend: {
      value: "no",
      note: {
        en: "Not covered.",
        de: "Nicht abgedeckt.",
      },
    },
    endpointMetering: {
      value: "no",
      note: {
        en: "Not in the admin center.",
        de: "Nicht im Admin Center.",
      },
    },
    renewals: {
      value: "partial",
      note: {
        en: "Billing > Your products shows each Microsoft subscription's expiration date.",
        de: "Abrechnung > Ihre Produkte zeigt das Ablaufdatum jedes Microsoft-Abonnements.",
      },
      source: `${LEARN}/microsoft-365/commerce/subscriptions/renew-your-subscription`,
    },
    automatedRemediation: {
      value: "no",
      note: {
        en: "Admins unassign licenses themselves, user by user or in bulk.",
        de: "Admins entziehen Lizenzen selbst, einzeln oder gesammelt.",
      },
      source: LICENSES,
    },
    selfHost: {
      value: "no",
      note: {
        en: "Part of the Microsoft 365 service.",
        de: "Teil des Microsoft-365-Dienstes.",
      },
    },
    openSource: {
      value: "no",
      note: { en: "Proprietary.", de: "Proprietär." },
    },
    freeTier: {
      value: "yes",
      note: {
        en: "Included at no extra cost.",
        de: "Ohne Aufpreis enthalten.",
      },
      source: OVERVIEW,
    },
    publicPricing: {
      value: "yes",
      note: {
        en: "No separate price.",
        de: "Kein separater Preis.",
      },
      source: OVERVIEW,
    },
    mspMultiTenant: {
      value: "partial",
      note: {
        en: "One tenant at a time. Microsoft 365 Lighthouse gives CSP partners a free multi-tenant view focused on security and device management.",
        de: "Ein Tenant nach dem anderen. Microsoft 365 Lighthouse bietet CSP-Partnern eine kostenlose mandantenübergreifende Ansicht mit Fokus auf Sicherheit und Geräte.",
      },
      source: `${LEARN}/microsoft-365/lighthouse/m365-lighthouse-overview`,
    },
    euHosting: {
      value: "yes",
      note: {
        en: "Reports stay inside Microsoft 365, wherever your tenant's data lives.",
        de: "Berichte bleiben in Microsoft 365, wo auch immer Ihre Tenant-Daten liegen.",
      },
      source: `${LEARN}/microsoft-365/enterprise/o365-data-locations`,
    },
  },
};
