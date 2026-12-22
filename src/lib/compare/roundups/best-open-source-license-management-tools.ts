import { planPriceLabel } from "~/lib/pricing";

import { listJoin, NON_MICROSOFT_CONNECTORS } from "../licensemeter";
import type { Roundup } from "../types";
import { SOURCED } from "./shared";

export const bestOpenSourceTools: Roundup = {
  slug: "best-open-source-license-management-tools",
  seoTitle: "Open source license management software: 6 tools",
  seoDescription:
    "Open source license management software compared: Snipe-IT, GLPI, iTop, Ralph, CIPP and LicenseMeter. Which find unused Microsoft 365 seats, with prices.",
  title: {
    en: "Open source license management software: 6 tools compared with prices",
    de: "Die besten Open-Source-Tools für Lizenzmanagement",
  },
  description: {
    en: "Open source license management software compared: LicenseMeter, CIPP, Snipe-IT, GLPI, iTop and Ralph. Which ones find unused Microsoft 365 seats, which keep an asset register, hosting prices, licenses and sourced features.",
    de: "Open-Source-Tools für Software-Lizenzmanagement im Vergleich: LicenseMeter, CIPP, Snipe-IT, GLPI, iTop und Ralph. Welche ungenutzte Microsoft-365-Lizenzen finden, welche ein Asset-Verzeichnis führen, Lizenzen, Hosting und belegte Funktionen.",
  },
  answer: {
    en: `Open source license management software comes in two kinds. Snipe-IT, GLPI, iTop and Ralph are asset registers where you enter licenses by hand. CIPP and LicenseMeter read Microsoft 365 themselves and find unused seats. All six are free to self-host. Hosted, LicenseMeter's Free plan has no seat or tenant limit and includes the client portfolio view (Pro is ${planPriceLabel("pro", "month")}, MSP ${planPriceLabel("msp", "month")}), hosted CIPP is EUR 99 per month, Snipe-IT hosting starts at USD 39.99 per month and GLPI Network Cloud at EUR 19 per IT agent per month. Looking for a CIPP alternative? LicenseMeter is the other tool in this list that reads Microsoft 365 licenses directly.`,
    de: `Open-Source-Lizenzmanagement gibt es in zwei Arten. Snipe-IT, GLPI, iTop und Ralph sind Asset-Verzeichnisse, in denen Sie Lizenzen von Hand erfassen. CIPP und LicenseMeter lesen Microsoft 365 selbst und finden ungenutzte Lizenzen. Alle sechs lassen sich kostenlos selbst betreiben. Gehostet hat der Free-Tarif von LicenseMeter kein Nutzer- oder Tenant-Limit und enthält die Portfolio-Ansicht über Kunden-Tenants (Pro ${planPriceLabel("pro", "month").replace("per month", "pro Monat")}, MSP ${planPriceLabel("msp", "month").replace("per month", "pro Monat")}), gehostetes CIPP kostet EUR 99 pro Monat, das Hosting von Snipe-IT beginnt bei USD 39,99 pro Monat und GLPI Network Cloud bei EUR 19 pro IT-Agent und Monat. Sie suchen eine CIPP-Alternative? LicenseMeter ist das andere Tool in dieser Liste, das Microsoft-365-Lizenzen direkt liest.`,
  },
  pricingTable: {
    title: {
      en: "What each tool costs",
      de: "Was jedes Tool kostet",
    },
    note: {
      en: "Self-hosting is free for all six; where a hosted option exists, the table shows its published price, or says none is published. Prices are as each project or vendor publishes them, in its own currency, and each row links its source. The section for each tool below says when we last checked it.",
      de: "Das Selbst-Hosting ist bei allen sechs kostenlos; wo es eine gehostete Variante gibt, nennt die Tabelle ihren veröffentlichten Preis oder dass keiner veröffentlicht ist. Die Preise stehen so da, wie jedes Projekt oder jeder Anbieter sie veröffentlicht, in der eigenen Währung, und jede Zeile verlinkt ihre Quelle. Im Abschnitt zu jedem Tool steht, wann wir es zuletzt geprüft haben.",
    },
    showLicense: true,
  },
  intro: [
    {
      en: "Open-source license tools fall into two groups. Asset management suites (Snipe-IT, GLPI, iTop and Ralph) keep a register of what you bought: you enter licenses, and they track who has what and when it expires. Two tools read Microsoft 365 directly and find waste on their own: CIPP and LicenseMeter.",
      de: "Open-Source-Tools für Lizenzen teilen sich in zwei Gruppen. Asset-Management-Suiten (Snipe-IT, GLPI, iTop und Ralph) führen ein Verzeichnis dessen, was Sie gekauft haben: Sie erfassen Lizenzen, und die Tools verfolgen, wer was hat und wann es abläuft. Zwei Tools lesen Microsoft 365 direkt und finden Verschwendung selbst: CIPP und LicenseMeter.",
    },
    {
      en: "When we searched in November 2026 we did not find another maintained open-source project that reads seat data from SaaS vendors' APIs.",
      de: "Bei unserer Suche im November 2026 haben wir kein weiteres gepflegtes Open-Source-Projekt gefunden, das Lizenzdaten über die APIs von SaaS-Anbietern liest.",
    },
  ],
  criteria: [
    {
      en: "Released under an open-source license, with a release or commit in the last 12 months.",
      de: "Unter einer Open-Source-Lizenz veröffentlicht, mit einem Release oder Commit in den letzten 12 Monaten.",
    },
    {
      en: "It tracks software licenses, either as records you maintain or by reading them from the source.",
      de: "Es verwaltet Software-Lizenzen, entweder als gepflegte Einträge oder direkt aus der Quelle gelesen.",
    },
    SOURCED,
  ],
  entries: [
    {
      product: "licensemeter",
      bestFor: {
        en: "Finding and pricing unused Microsoft 365 and SaaS seats without keeping a register by hand.",
        de: "Ungenutzte Microsoft-365- und SaaS-Lizenzen finden und beziffern, ohne ein Verzeichnis von Hand zu pflegen.",
      },
      verdict: {
        en: `MIT-licensed. Reads Microsoft 365 plus ${listJoin(NON_MICROSOFT_CONNECTORS)}, and prices each finding. It is not an asset register: no hardware, no helpdesk, and its Microsoft 365 connector never changes a license (the optional reclaim app, available self-hosted and on the hosted Pro and MSP plans, can after approval).`,
        de: `MIT-lizenziert. Liest Microsoft 365 sowie ${listJoin(NON_MICROSOFT_CONNECTORS, "und")} und beziffert jeden Fund. Es ist kein Asset-Verzeichnis: keine Hardware, kein Helpdesk, und sein Microsoft-365-Connector ändert nie eine Lizenz (die optionale Reclaim-App, selbst betrieben und in den gehosteten Tarifen Pro und MSP verfügbar, kann es nach Freigabe).`,
      },
    },
    {
      product: "cipp",
      bestFor: {
        en: "MSPs managing many Microsoft 365 tenants.",
        de: "MSPs, die viele Microsoft-365-Tenants verwalten.",
      },
      verdict: {
        en: "The other open-source tool that reads Microsoft 365 licenses directly, with priced optimization suggestions and the ability to remove licenses. Microsoft 365 only.",
        de: "Das andere Open-Source-Tool, das Microsoft-365-Lizenzen direkt liest, mit bezifferten Optimierungsvorschlägen und der Möglichkeit, Lizenzen zu entziehen. Nur Microsoft 365.",
      },
    },
    {
      product: "snipe-it",
      bestFor: {
        en: "A register of hardware and licenses, checked out to people.",
        de: "Ein Verzeichnis von Hardware und Lizenzen, ausgegeben an Personen.",
      },
      verdict: {
        en: "The most popular open-source asset register. Licenses are entered by hand, so nothing finds idle seats for you.",
        de: "Das bekannteste quelloffene Asset-Verzeichnis. Lizenzen werden von Hand erfasst, ungenutzte Lizenzen findet niemand für Sie.",
      },
    },
    {
      product: "glpi",
      bestFor: {
        en: "A full service desk with hardware and software inventory.",
        de: "Ein vollständiger Service Desk mit Hardware- und Software-Inventar.",
      },
      verdict: {
        en: "Its agent sees installed software on every device; Microsoft 365 and SaaS seats are entered by hand.",
        de: "Sein Agent sieht installierte Software auf jedem Gerät; Microsoft-365- und SaaS-Lizenzen werden von Hand erfasst.",
      },
    },
    {
      product: "itop",
      bestFor: {
        en: "An ITIL service desk with a configurable CMDB.",
        de: "Ein ITIL-Service-Desk mit konfigurierbarer CMDB.",
      },
      verdict: {
        en: "Licenses and contracts live in the CMDB next to everything that uses them. Microsoft Graph and Intune collectors import people and devices, not licenses.",
        de: "Lizenzen und Verträge liegen in der CMDB neben allem, was sie nutzt. Kollektoren für Microsoft Graph und Intune importieren Personen und Geräte, keine Lizenzen.",
      },
    },
    {
      product: "ralph",
      bestFor: {
        en: "Data center hardware and its licenses.",
        de: "Rechenzentrums-Hardware und ihre Lizenzen.",
      },
      verdict: {
        en: "Strong on hardware life cycle and data center layouts. Published by Allegro as sources only since 2025.",
        de: "Stark bei Hardware-Lebenszyklus und Rechenzentrumslayouts. Seit 2025 von Allegro nur als Quellcode veröffentlicht.",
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
    "renewals",
    "softwareInventory",
    "hardwareAssets",
    "automatedRemediation",
    "hostedOption",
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
        en: "The wider field, including paid platforms, with prices.",
        de: "Das ganze Feld, auch bezahlte Plattformen, mit Preisen.",
      },
    },
    {
      href: "/compare/admindroid",
      deHref: "/de/compare/admindroid",
      label: {
        en: "LicenseMeter vs AdminDroid",
        de: "LicenseMeter vs. AdminDroid",
      },
      body: {
        en: "A free edition, but not open source.",
        de: "Eine kostenlose Edition, aber nicht quelloffen.",
      },
    },
    {
      href: "/compare/excel-license-tracking",
      label: {
        en: "Excel license tracking",
        de: "Lizenzverwaltung in Excel",
      },
      body: {
        en: "The hand-kept register most asset tools replace.",
        de: "Das von Hand gepflegte Verzeichnis, das die meisten Asset-Tools ersetzen.",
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
      href: "/blog/find-inactive-users-microsoft-365",
      label: {
        en: "Find inactive licensed users with PowerShell",
        de: "Inaktive lizenzierte Benutzer mit PowerShell finden",
      },
      body: {
        en: "A read-only Microsoft Graph PowerShell script for licensed users with no recent sign-in.",
        de: "Ein Microsoft-Graph-PowerShell-Skript mit reinem Lesezugriff für lizenzierte Benutzer ohne aktuelle Anmeldung.",
      },
    },
    {
      href: "/blog/find-unassigned-microsoft-365-licenses",
      label: {
        en: "Find unassigned Microsoft 365 licenses with PowerShell",
        de: "Nicht zugewiesene Microsoft-365-Lizenzen mit PowerShell finden",
      },
      body: {
        en: "A read-only v1.0 Graph PowerShell script for paid seats nobody holds, with trial seats removed.",
        de: "Ein Graph-PowerShell-Skript (v1.0) mit reinem Lesezugriff für bezahlte Plätze ohne Zuweisung, abzüglich der Testplätze.",
      },
    },
  ],
  updated: "2026-12-22",
};
