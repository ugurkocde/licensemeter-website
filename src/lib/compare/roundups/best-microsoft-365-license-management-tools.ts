import type { Roundup } from "../types";
import {
  formatPrice,
  MSP_EXTRA_TENANT_PRICE,
  MSP_INCLUDED_TENANTS,
  planPriceLabel,
} from "~/lib/pricing";

import { CURRENT, LICENSEMETER_GAPS, SOURCED } from "./shared";

export const bestM365Tools: Roundup = {
  slug: "best-microsoft-365-license-management-tools",
  seoTitle: "Microsoft 365 license management: tools, prices",
  seoDescription:
    "Office 365 and Microsoft 365 license management tools with prices: admin center, CIPP, AdminDroid, CoreView, Syskit, ManageEngine and LicenseMeter (free).",
  title: {
    en: "Microsoft 365 license management tools, compared with prices",
    de: "Die besten Tools für Microsoft-365-Lizenzmanagement",
  },
  description: {
    en: "Microsoft 365 (Office 365) license management tools compared with sourced prices: LicenseMeter, the admin center, CIPP, CoreView, AdminDroid, Syskit Point, ManageEngine M365 Manager Plus, AvePoint Elements and ENow, with features and who each one suits.",
    de: "Tools für Microsoft-365-Lizenzmanagement (Office 365) im Vergleich, mit belegten Preisen: LicenseMeter, Admin Center, CIPP, CoreView, AdminDroid, Syskit Point, ManageEngine M365 Manager Plus, AvePoint Elements und ENow, mit Funktionen und für wen sich welches eignet.",
  },
  answer: {
    en: `Microsoft 365 license management (Office 365 license management) means finding paid seats nobody uses and taking them back. The admin center does that by hand. LicenseMeter's Free plan finds and prices the waste with no seat or tenant limit and includes the client portfolio view; Pro is ${planPriceLabel("pro", "month")} and MSP is ${planPriceLabel("msp", "month")}. CIPP is free to self-host apart from your Azure costs, or EUR 99 per month hosted. AdminDroid has a free edition. For 500 users, ManageEngine M365 Manager Plus lists $945 (Standard) or $1,545 (Professional) per year. For 500 paid accounts, Syskit Point's Management base plan works out to EUR 5,000 per year before volume discounts, without license reports: those need the License Optimization add-on, which is priced on request and may require a higher plan. LicenseMeter does not charge per user; Pro covers one tenant and MSP includes ${MSP_INCLUDED_TENANTS} client tenants, then ${formatPrice(MSP_EXTRA_TENANT_PRICE.month)} per month for each extra one. CoreView's paid plans and AvePoint Elements are quote-based, with no public price.`,
    de: `Microsoft-365-Lizenzmanagement (Office-365-Lizenzmanagement) heißt: bezahlte Lizenzen finden, die niemand nutzt, und sie zurückholen. Das Admin Center macht das von Hand. Der Free-Tarif von LicenseMeter findet und beziffert die Verschwendung ohne Nutzer- oder Tenant-Limit und enthält die Portfolio-Ansicht über Kunden-Tenants; Pro kostet ${planPriceLabel("pro", "month").replace("per month", "pro Monat")}, MSP ${planPriceLabel("msp", "month").replace("per month", "pro Monat")}. CIPP ist im Eigenbetrieb bis auf Ihre Azure-Kosten kostenlos oder kostet gehostet EUR 99 pro Monat. AdminDroid hat eine kostenlose Edition. Für 500 Nutzer nennt ManageEngine M365 Manager Plus 945 $ (Standard) oder 1.545 $ (Professional) pro Jahr. Für 500 bezahlte Konten ergibt der Basistarif Management von Syskit Point rechnerisch 5.000 EUR pro Jahr vor Mengenrabatt, ohne Lizenzberichte: Diese brauchen das Zusatzmodul License Optimization, dessen Preis es auf Anfrage gibt und das einen höheren Tarif voraussetzen kann. LicenseMeter rechnet nicht pro Nutzer ab; Pro gilt für einen Tenant, MSP enthält ${MSP_INCLUDED_TENANTS} Kunden-Tenants, jeder weitere kostet ${formatPrice(MSP_EXTRA_TENANT_PRICE.month)} pro Monat. Die Bezahltarife von CoreView und AvePoint Elements gibt es auf Anfrage, ohne öffentlichen Preis.`,
  },
  pricingTable: {
    title: {
      en: "What each tool costs",
      de: "Was jedes Tool kostet",
    },
    note: {
      en: "Prices are as each vendor publishes them, in the vendor's own currency, and each row links its source. Quote-based means the vendor does not publish a price. The section for each tool below says when we last checked it.",
      de: "Die Preise stehen so da, wie jeder Anbieter sie veröffentlicht, in der Währung des Anbieters, und jede Zeile verlinkt ihre Quelle. Auf Anfrage heißt: Der Anbieter veröffentlicht keinen Preis. Im Abschnitt zu jedem Tool steht, wann wir es zuletzt geprüft haben.",
    },
  },
  intro: [
    {
      en: "Every tool on this list reads the same Microsoft Graph data. What separates them is what they do with it: whether they join activity per person, put a cost on each wasted seat, remove the seat themselves, and what they cost to run.",
      de: "Jedes Tool in dieser Liste liest dieselben Daten aus Microsoft Graph. Der Unterschied liegt darin, was es daraus macht: ob es die Aktivität je Person zusammenführt, jede verschwendete Lizenz beziffert, die Lizenz selbst entzieht, und was der Betrieb kostet.",
    },
  ],
  criteria: [
    {
      en: "It finds Microsoft 365 license waste itself (inactive, disabled or unassigned seats), not just license counts.",
      de: "Es findet Microsoft-365-Lizenzverschwendung selbst (inaktive, deaktivierte oder nicht zugewiesene Lizenzen), nicht nur Lizenzzahlen.",
    },
    CURRENT,
    SOURCED,
  ],
  entries: [
    {
      product: "licensemeter",
      bestFor: {
        en: "Admins and MSPs who want the waste priced and watched every night, for free, with read-only access.",
        de: "Admins und MSPs, die die Verschwendung jede Nacht beziffert und überwacht sehen wollen, kostenlos und nur lesend.",
      },
      verdict: LICENSEMETER_GAPS,
    },
    {
      product: "m365-admin-center",
      bestFor: {
        en: "Small tenants and spot checks.",
        de: "Kleine Tenants und Stichproben.",
      },
      verdict: {
        en: "The baseline every other tool reads from, and free. Joining activity per person and attaching costs is manual work.",
        de: "Die Grundlage, aus der alle anderen Tools lesen, und kostenlos. Aktivität je Person zusammenführen und Kosten zuordnen ist Handarbeit.",
      },
    },
    {
      product: "cipp",
      bestFor: {
        en: "MSPs who want a free, open-source portal that also acts on its findings.",
        de: "MSPs, die ein kostenloses quelloffenes Portal wollen, das auch selbst handelt.",
      },
      verdict: {
        en: "The strongest free option for MSPs. Its optimization tab suggests removals, downgrades and term changes with savings and can remove licenses itself. Microsoft 365 only, and self-hosting needs an Azure subscription.",
        de: "Die stärkste kostenlose Option für MSPs. Der Optimierungsreiter schlägt Entzug, Verkleinerung und Laufzeitwechsel mit Einsparungen vor und kann Lizenzen selbst entziehen. Nur Microsoft 365, und der Eigenbetrieb braucht ein Azure-Abonnement.",
      },
    },
    {
      product: "coreview",
      bestFor: {
        en: "Enterprises that want administration, automation and configuration resilience in one platform.",
        de: "Konzerne, die Administration, Automatisierung und Konfigurationssicherheit in einer Plattform wollen.",
      },
      verdict: {
        en: "License optimization with license pools and chargeback is one part of a much broader Microsoft 365 platform. Quote-based.",
        de: "Lizenzoptimierung mit Lizenzpools und Kostenverrechnung ist ein Teil einer viel breiteren Microsoft-365-Plattform. Preise auf Anfrage.",
      },
    },
    {
      product: "admindroid",
      bestFor: {
        en: "Admins who want broad Microsoft 365 reporting on their own Windows server.",
        de: "Admins, die breite Microsoft-365-Berichte auf dem eigenen Windows-Server wollen.",
      },
      verdict: {
        en: "A generous free edition and 1,500+ reports. Cost estimates come from a separate free PowerShell script rather than the product.",
        de: "Eine großzügige kostenlose Edition und über 1.500 Berichte. Kostenschätzungen kommen aus einem separaten kostenlosen PowerShell-Skript statt aus dem Produkt.",
      },
    },
    {
      product: "m365-manager-plus",
      bestFor: {
        en: "Admins who want published prices, reports and bulk license changes on their own Windows machine.",
        de: "Admins, die veröffentlichte Preise, Berichte und Massenänderungen an Lizenzen auf dem eigenen Windows-Rechner wollen.",
      },
      verdict: {
        en: "A stale license report and bulk changes inside a wider Microsoft 365 admin tool. We found no cost figures on its license reports.",
        de: "Ein Bericht zu ungenutzten Lizenzen und Massenänderungen in einem breiteren Admin-Werkzeug für Microsoft 365. Kostenangaben in den Lizenzberichten haben wir nicht gefunden.",
      },
    },
    {
      product: "syskit-point",
      bestFor: {
        en: "Teams that need Microsoft 365 permissions and workspace governance, with license reports as an add-on.",
        de: "Teams, die Governance für Berechtigungen und Arbeitsbereiche in Microsoft 365 brauchen, mit Lizenzberichten als Zusatzmodul.",
      },
      verdict: {
        en: "Detailed license reports with potential savings, overlap detection and removal from the report. They need a paid plan plus the License Optimization add-on, which has no published price.",
        de: "Detaillierte Lizenzberichte mit möglichen Einsparungen, Erkennung von Überlappungen und Entzug direkt aus dem Bericht. Dafür braucht es einen Bezahltarif plus das Zusatzmodul License Optimization ohne veröffentlichten Preis.",
      },
    },
    {
      product: "avepoint-elements",
      bestFor: {
        en: "MSPs standardizing client tenants on the Elements platform.",
        de: "MSPs, die Kunden-Tenants auf der Elements-Plattform standardisieren.",
      },
      verdict: {
        en: "License optimization across client tenants, at no extra cost with other Elements modules, and EU data centers including Germany.",
        de: "Lizenzoptimierung über alle Kunden-Tenants, ohne Aufpreis zu anderen Elements-Modulen, und Rechenzentren in der EU einschließlich Deutschland.",
      },
    },
    {
      product: "enow",
      bestFor: {
        en: "Enterprises preparing a Microsoft Enterprise Agreement renewal.",
        de: "Konzerne, die die Verlängerung eines Microsoft Enterprise Agreements vorbereiten.",
      },
      verdict: {
        en: "Looks for overlapping and duplicate licenses and downgrade candidates, priced with your agreement, with optional negotiation consulting.",
        de: "Sucht überlappende und doppelte Lizenzen sowie Kandidaten zum Verkleinern, beziffert mit Ihrem Vertrag, mit optionaler Verhandlungsberatung.",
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
    "automatedRemediation",
    "selfHost",
    "freeTier",
    "publicPricing",
    "mspMultiTenant",
    "euHosting",
  ],
  related: [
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
      href: "/compare/excel-license-tracking",
      label: {
        en: "Excel license tracking",
        de: "Lizenzverwaltung in Excel",
      },
      body: {
        en: "What a spreadsheet can and cannot do for license tracking.",
        de: "Was eine Tabelle bei der Lizenzverwaltung leisten kann und was nicht.",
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
        en: "Options if CoreView is more platform than you need.",
        de: "Optionen, wenn CoreView mehr Plattform ist, als Sie brauchen.",
      },
    },
    {
      href: "/compare/zylo-alternatives",
      deHref: "/de/compare/zylo-alternatives",
      label: {
        en: "Zylo alternatives",
        de: "Zylo-Alternativen",
      },
      body: {
        en: "For teams comparing Zylo with Microsoft 365 license tools and other SaaS platforms.",
        de: "Für Teams, die Zylo mit Microsoft-365-Lizenztools und anderen SaaS-Plattformen vergleichen.",
      },
    },
    {
      href: "/compare/zylo",
      deHref: "/de/compare/zylo",
      label: {
        en: "LicenseMeter vs Zylo",
        de: "LicenseMeter vs. Zylo",
      },
      body: {
        en: "A SaaS management platform compared with a Microsoft 365 license tool.",
        de: "Eine SaaS-Management-Plattform im Vergleich mit einem Tool für Microsoft-365-Lizenzen.",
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
        en: "SaaS operations and offboarding compared with seat waste.",
        de: "SaaS-Betrieb und Offboarding im Vergleich mit Lizenzverschwendung.",
      },
    },
    {
      href: "/blog/track-microsoft-365-license-changes",
      label: {
        en: "Track license changes month over month",
        de: "Lizenzänderungen von Monat zu Monat verfolgen",
      },
      body: {
        en: "Two PowerShell scripts that save enabled and assigned seats for one or more tenants and compare two months.",
        de: "Zwei PowerShell-Skripte, die aktivierte und zugewiesene Lizenzen für einen oder mehrere Tenants speichern und zwei Monate vergleichen.",
      },
    },
    {
      href: "/blog/microsoft-365-license-pools",
      label: {
        en: "Microsoft 365 license pools",
        de: "Lizenzpools in Microsoft 365",
      },
      body: {
        en: "Track seats per department, delegate assignments and check budgets, and what it takes to enforce a limit.",
        de: "Lizenzen je Abteilung verfolgen, Zuweisungen delegieren und Budgets prüfen, und was eine feste Grenze braucht.",
      },
    },
    {
      href: "/blog/software-metering",
      label: {
        en: "Software metering",
        de: "Software Metering",
      },
      body: {
        en: "Counting app launches on Windows devices is a different job from Microsoft 365 license management.",
        de: "App-Starts auf Windows-Geräten zu zählen ist eine andere Aufgabe als Microsoft-365-Lizenzmanagement.",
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
      href: "/blog/remove-license-from-disabled-user",
      label: {
        en: "Disabled users that still hold licenses",
        de: "Deaktivierte Benutzer mit Lizenz",
      },
      body: {
        en: "A Graph PowerShell script that lists blocked accounts with licenses, and how to remove the licenses.",
        de: "Ein Graph-PowerShell-Skript, das gesperrte Konten mit Lizenz auflistet, und wie man die Lizenzen entfernt.",
      },
    },
    {
      href: "/blog/check-microsoft-365-copilot-usage",
      label: {
        en: "Find unused Copilot licenses with PowerShell",
        de: "Ungenutzte Copilot-Lizenzen mit PowerShell finden",
      },
      body: {
        en: "Join Copilot license holders with the Graph usage report to list idle seats.",
        de: "Copilot-Lizenzinhaber mit dem Graph-Nutzungsbericht verknüpfen, um ungenutzte Plätze aufzulisten.",
      },
    },
    {
      href: "/blog/check-microsoft-365-e5-assignments",
      label: {
        en: "Check E5 assignments before an E3 downgrade",
        de: "E5-Zuweisungen vor einem Wechsel zu E3 prüfen",
      },
      body: {
        en: "A script for E5 holders, their E5-only plans and last sign-in, and what it cannot show.",
        de: "Ein Skript für E5-Inhaber, ihre E5-spezifischen Pläne und die letzte Anmeldung, und was es nicht zeigen kann.",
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
    {
      href: "/blog/shared-mailbox-license",
      label: {
        en: "Find licensed shared mailboxes with PowerShell",
        de: "Lizenzierte Shared Mailboxes mit PowerShell finden",
      },
      body: {
        en: "Match Exchange Online shared mailboxes to paid licenses and check size, holds and archive first.",
        de: "Shared Mailboxes in Exchange Online mit bezahlten Lizenzen abgleichen und vorher Größe, Aufbewahrung und Archiv prüfen.",
      },
    },
    {
      href: "/blog/find-licensed-guest-users-microsoft-365",
      label: {
        en: "Find licensed guest users with PowerShell",
        de: "Lizenzierte Gastbenutzer mit PowerShell finden",
      },
      body: {
        en: "A Graph PowerShell script for guests and external accounts that hold paid licenses.",
        de: "Ein Graph-PowerShell-Skript für Gäste und externe Konten mit bezahlter Lizenz.",
      },
    },
  ],
  updated: "2026-12-29",
};
