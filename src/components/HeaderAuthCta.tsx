"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import { ButtonAnchor, ButtonLink } from "~/components/ui";
import { SIGN_IN_PAGE } from "~/lib/signIn";
import { DEMO_BOOKING_URL } from "~/lib/support";

/**
 * Session-aware header CTA, resolved client-side so the marketing pages can
 * stay statically rendered: the signed-out CTA renders immediately (the
 * common case for visitors) and swaps to "Open dashboard" once
 * /api/auth/session confirms a session.
 */
export function HeaderAuthCta() {
  const [signedIn, setSignedIn] = useState(false);
  const german = usePathname().startsWith("/de/");

  useEffect(() => {
    const ctrl = new AbortController();
    const probe = async () => {
      try {
        const res = await fetch("/api/auth/session", { signal: ctrl.signal });
        if (!res.ok) return;
        const data = (await res.json()) as { signedIn?: boolean };
        if (data.signedIn) setSignedIn(true);
      } catch {
        // Network error or abort: keep the signed-out CTA.
      }
    };
    void probe();
    return () => ctrl.abort();
  }, []);

  return signedIn ? (
    <ButtonLink href="/app" variant="primary" className="marketing-header-cta">
      {german ? "Dashboard öffnen" : "Open dashboard"}
    </ButtonLink>
  ) : (
    <>
      {german && (
        <div className="hidden xl:block">
          <a href={DEMO_BOOKING_URL} className="marketing-nav-link">
            Demo buchen
          </a>
        </div>
      )}
      <div className="hidden lg:block">
        <a href={SIGN_IN_PAGE} className="marketing-nav-link">
          {german ? "Anmelden" : "Sign in"}
        </a>
      </div>
      <ButtonAnchor
        href={SIGN_IN_PAGE}
        variant="primary"
        className="marketing-header-cta"
      >
        {german ? "Kostenlos starten" : "Start free"}
      </ButtonAnchor>
    </>
  );
}
