"use client";

// eslint-disable-next-line no-restricted-syntax -- Checking the pathname for home would misclassify / on the status subdomain, which rewrites it to /status.
import { usePathname, useSelectedLayoutSegment } from "next/navigation";

import { isGermanPath } from "~/lib/routeLocale";

export function useMarketingRoute() {
  const german = isGermanPath(usePathname());
  const segment = useSelectedLayoutSegment();
  return { german, home: segment === null };
}
