"use client";

import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";

import { DemoButton } from "~/components/demo/DemoBooking";
import { ButtonAnchor, ButtonLink } from "~/components/ui";
import { useMarketingRoute } from "~/components/useMarketingRoute";
import { SIGN_IN_PAGE } from "~/lib/signIn";

/**
 * Session-aware header CTA, resolved client-side so the marketing pages can
 * stay statically rendered: the signed-out CTA renders immediately (the
 * common case for visitors) and swaps to "Open dashboard" once
 * /api/auth/session confirms a session.
 */
export function HeaderAuthCta() {
  const [signedIn, setSignedIn] = useState(false);
  const { german, home } = useMarketingRoute();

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
      <span className="min-[400px]:hidden">App</span>
      <span className="hidden min-[400px]:inline sm:hidden">Dashboard</span>
      <span className="hidden sm:inline">
        {german ? "Dashboard öffnen" : "Open dashboard"}
      </span>
    </ButtonLink>
  ) : (
    <>
      {!home && (
        <div className={german ? "hidden xl:block" : "hidden lg:block"}>
          <DemoButton placement="header" className="marketing-header-cta" />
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
        {german ? (
          <span className="max-[448px]:w-min max-[448px]:text-[13px] max-[448px]:leading-tight">
            Kostenlos starten
          </span>
        ) : (
          "Start free"
        )}
        {home && <ArrowRight size={16} aria-hidden="true" />}
      </ButtonAnchor>
    </>
  );
}
