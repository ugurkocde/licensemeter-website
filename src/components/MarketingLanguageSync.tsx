"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { isGermanPath } from "~/lib/routeLocale";

/** Keep the document language accurate for localized static route groups. */
export const MarketingLanguageSync = () => {
  const language = isGermanPath(usePathname()) ? "de" : "en";
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  return null;
};
