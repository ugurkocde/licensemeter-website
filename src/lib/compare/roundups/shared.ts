import { NON_MICROSOFT_CONNECTORS } from "../licensemeter";
import type { Localized } from "../types";

const n = NON_MICROSOFT_CONNECTORS.length;

/** Criteria every roundup applies, so the pages read as one method. */
export const SOURCED: Localized = {
  en: "Its own website, documentation or repository says what it does, and cells link to that source where one applies. Where we found nothing, the table says Not stated.",
  de: "Die eigene Website, Dokumentation oder das Repository beschreibt, was es kann, und Zellen verlinken diese Quelle, wo es eine gibt. Wo wir nichts fanden, steht Keine Angabe.",
};

export const CURRENT: Localized = {
  en: "It is sold or maintained as of November 2026.",
  de: "Es wird im November 2026 verkauft oder gepflegt.",
};

/** LicenseMeter's gaps, stated the same way on every roundup. */
export const LICENSEMETER_GAPS: Localized = {
  en: `Its gaps: by default it generates a script your admin runs, and removing licenses from the product is an opt-in reclaim feature (hosted Pro or MSP, or self-hosted) that stays off until an Owner connects it; it suggests moves to a smaller suite, with per-user details on Pro, MSP or self-hosted and only the count and combined saving on Free, but it does not suggest bundles, and it covers ${n} sources outside Microsoft 365, with ChatGPT and Claude members imported as lists, rather than hundreds.`,
  de: `Die Lücken: Standardmäßig erzeugt es ein Skript, das Ihre Admins ausführen, und das Entziehen von Lizenzen im Produkt ist eine optionale Reclaim-Funktion (gehostet in Pro oder MSP oder selbst betrieben), die aus bleibt, bis ein Owner sie verbindet; es schlägt den Wechsel zu einer kleineren Suite vor, mit Details je Person in Pro, MSP oder selbst betrieben und nur mit Anzahl und Gesamtersparnis im Free-Tarif, aber keine Bündel, und es deckt ${n} Quellen außerhalb von Microsoft 365 ab, mit importierten Mitgliederlisten für ChatGPT und Claude, statt hunderter.`,
};
