import { TRIAL_DAYS } from "~/lib/pricing";

/**
 * Public copy for the reverse trial (14 days of Pro without a card, once per
 * Microsoft Entra tenant). Shown only while REVERSE_TRIAL_ENABLED is on; the
 * pages that use it check reverseTrialEnabled() and render nothing of it
 * otherwise. Every fact here matches what shipped in src/server/trial.ts,
 * trialStore.ts and trialEmails.ts: change them together.
 */

export type ReverseTrialLang = "en" | "de";

export type ReverseTrialCopy = {
  band: { title: string; body: string };
  /**
   * Replaces the card-trial tag on the Pro plan card. It sits above the card
   * checkout button, so it says how the free trial starts (the first sync or
   * the next owner or admin visit), not that the button skips the card.
   */
  proTag: string;
  faq: { q: string; a: string }[];
};

export const REVERSE_TRIAL_COPY: Record<ReverseTrialLang, ReverseTrialCopy> = {
  en: {
    band: {
      title: "Try Pro free for 14 days. No card.",
      body: "Every workspace that never had a paid plan gets Pro once per Microsoft Entra tenant. It starts at your first successful sync, or the next time an owner or admin signs in or opens LicenseMeter. An owner can extend it once by 14 days. Afterwards you are back on Free: nothing is deleted, and your realized savings total stays visible.",
    },
    proTag: "Free for 14 days from your first sync",
    faq: [
      {
        q: "How does the free Pro trial work?",
        a: "Every workspace that never had a paid plan gets Pro for 14 days, once per Microsoft Entra tenant, with no card. It starts at the workspace's first successful sync, or the next time an owner or admin signs in or opens LicenseMeter. An owner can extend it once by 14 days, from five days before the end until 14 days after it. The trial covers Pro only, not MSP.",
      },
      {
        q: "What happens when the free trial ends?",
        a: "The workspace goes back to Free and nothing is deleted. Pro features such as one-click reclaim, the savings ledger, renewal reminders and the executive report pause, and the realized savings total stays visible as a read-only figure. Reclaim requests that were already approved can still finish, and every removal stays undoable for 14 days.",
      },
      {
        q: "Is there a card trial after the free trial?",
        a: `No. Once a tenant had the free Pro trial, buying Pro by card starts the paid plan right away. The MSP plan keeps its ${TRIAL_DAYS}-day card trial.`,
      },
      {
        q: "Which emails does the trial send?",
        a: "Owners and admins get at most five emails per trial, at least 23 hours apart: when it starts, five days before the end, on the last day and after it ends. Each has an unsubscribe link, and you can switch them off under Settings.",
      },
    ],
  },
  de: {
    band: {
      title: "Pro 14 Tage kostenlos testen. Ohne Karte.",
      body: "Jeder Workspace ohne bisherigen bezahlten Tarif erhält Pro einmal pro Microsoft-Entra-Tenant. Die Testphase beginnt mit der ersten erfolgreichen Synchronisierung oder wenn sich ein Owner oder Admin das nächste Mal anmeldet oder LicenseMeter öffnet. Ein Owner kann sie einmal um 14 Tage verlängern. Danach gilt wieder Free: Nichts wird gelöscht, und die Summe Ihrer realisierten Einsparungen bleibt sichtbar.",
    },
    proTag: "14 Tage kostenlos ab der ersten Synchronisierung",
    faq: [
      {
        q: "Wie funktioniert die kostenlose Pro-Testphase?",
        a: "Jeder Workspace ohne bisherigen bezahlten Tarif erhält Pro für 14 Tage, einmal pro Microsoft-Entra-Tenant und ohne Karte. Die Testphase beginnt mit der ersten erfolgreichen Synchronisierung oder wenn sich ein Owner oder Admin das nächste Mal anmeldet oder LicenseMeter öffnet. Ein Owner kann sie einmal um 14 Tage verlängern, ab fünf Tagen vor dem Ende bis 14 Tage danach. Die Testphase gilt nur für Pro, nicht für MSP.",
      },
      {
        q: "Was passiert, wenn die Testphase endet?",
        a: "Der Workspace wechselt zurück zu Free, und nichts wird gelöscht. Pro-Funktionen wie One-Click-Reclaim, der Einsparungsnachweis, die Verlängerungserinnerungen und der Executive Report pausieren; die Summe der realisierten Einsparungen bleibt als schreibgeschützter Wert sichtbar. Bereits genehmigte Reclaim-Anfragen laufen zu Ende, und jede Entfernung lässt sich 14 Tage lang rückgängig machen.",
      },
      {
        q: "Gibt es nach der kostenlosen Testphase noch eine Testphase mit Karte?",
        a: `Nein. Hatte ein Tenant die kostenlose Pro-Testphase, beginnt der Kauf von Pro per Karte direkt mit dem bezahlten Tarif. Der MSP-Tarif behält seine ${TRIAL_DAYS}-tägige Testphase mit Karte.`,
      },
      {
        q: "Welche E-Mails verschickt die Testphase?",
        a: "Owner und Admins erhalten höchstens fünf E-Mails pro Testphase, mindestens 23 Stunden auseinander: zum Start, fünf Tage vor dem Ende, am letzten Tag und nach dem Ende. Jede enthält einen Abmeldelink, und Sie können sie unter Einstellungen abschalten.",
      },
    ],
  },
};
