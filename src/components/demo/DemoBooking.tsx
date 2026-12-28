"use client";

import { track } from "@vercel/analytics";
import { CalendarDays, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState } from "react";

import { shouldOpenInModal } from "~/components/demo/shouldOpenInModal";
import { buttonClass } from "~/components/ui";
import { isGermanPath } from "~/lib/routeLocale";
import { DEMO_BOOKING_URL, DEMO_EMBED_URL } from "~/lib/support";

type Placement = "header" | "menu" | "hero" | "pricing" | "msp" | "landing";

function isBackdropEvent(event: React.MouseEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget) return false;

  const { left, right, top, bottom } =
    event.currentTarget.getBoundingClientRect();
  return (
    event.clientX < left ||
    event.clientX >= right ||
    event.clientY < top ||
    event.clientY >= bottom
  );
}

const DemoBookingContext = createContext<{
  german: boolean;
  open: (placement: Placement, opener: HTMLAnchorElement) => void;
} | null>(null);

export function DemoBookingProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const german = isGermanPath(usePathname());
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const restoreScroll = useRef<(() => void) | null>(null);
  const [calendarMounted, setCalendarMounted] = useState(false);
  const [calendarLoaded, setCalendarLoaded] = useState(false);

  useEffect(() => () => restoreScroll.current?.(), []);

  function open(placement: Placement, opener: HTMLAnchorElement) {
    const panel = dialog.current;
    if (!panel || panel.open) return;

    const menu =
      placement === "menu"
        ? opener.closest<HTMLDialogElement>("dialog[open]")
        : null;
    returnFocus.current = menu
      ? document.querySelector<HTMLElement>(
          'button[aria-controls="marketing-menu-sheet"]',
        )
      : opener;
    menu?.close();

    panel.showModal();
    closeButton.current?.focus();
    const root = document.documentElement;
    const previousOverflow = root.style.overflow;
    root.style.overflow = "hidden";
    restoreScroll.current = () => {
      root.style.overflow = previousOverflow;
    };
    setCalendarMounted(true);
  }

  return (
    <DemoBookingContext.Provider value={{ german, open }}>
      {children}
      <dialog
        ref={dialog}
        className="demo-booking-dialog"
        aria-labelledby="demo-booking-heading"
        aria-describedby="demo-booking-description"
        onClose={() => {
          pressedBackdrop.current = false;
          restoreScroll.current?.();
          restoreScroll.current = null;
          returnFocus.current?.focus();
          returnFocus.current = null;
        }}
        onPointerDown={(event) => {
          pressedBackdrop.current = isBackdropEvent(event);
        }}
        onPointerCancel={() => {
          pressedBackdrop.current = false;
        }}
        onClick={(event) => {
          const shouldClose = pressedBackdrop.current && isBackdropEvent(event);
          pressedBackdrop.current = false;
          if (shouldClose) {
            event.currentTarget.close();
          }
        }}
        onKeyDown={(event) => {
          if (event.key !== "Tab") return;
          const controls = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>(
              "a[href], button:not([disabled]), iframe",
            ),
          ).filter((control) => control.getClientRects().length > 0);
          const edge = event.shiftKey ? controls.at(0) : controls.at(-1);
          if (event.target === edge) {
            event.preventDefault();
            (event.shiftKey ? controls.at(-1) : controls.at(0))?.focus();
          }
        }}
      >
        <div className="flex h-full flex-col">
          <div className="border-line flex items-start justify-between gap-2 border-b p-4 sm:px-6">
            <div>
              <h2
                id="demo-booking-heading"
                className="text-ink text-xl font-semibold"
              >
                {german ? "30-minütige Demo buchen" : "Book a 30-minute demo"}
              </h2>
              <p
                id="demo-booking-description"
                className="text-ink-soft mt-1 text-sm"
              >
                {german
                  ? "Wählen Sie einen Termin für einen Microsoft-Teams-Call mit Ugur Koc. Wir gehen gemeinsam einen Scan Ihres Tenants durch."
                  : "Pick a time for a Microsoft Teams call with Ugur Koc. We walk through a scan of your tenant."}
              </p>
            </div>
            <button
              ref={closeButton}
              type="button"
              className="border-line-strong bg-card text-ink hover:border-brand hover:bg-subtle inline-flex size-11 shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-xl border transition"
              aria-label={german ? "Schließen" : "Close"}
              onClick={() => dialog.current?.close()}
            >
              <X size={20} className="shrink-0" aria-hidden="true" />
            </button>
          </div>
          <div className="relative min-h-0 flex-1">
            {calendarMounted && !calendarLoaded && (
              <div
                role="status"
                className="bg-card text-ink-soft pointer-events-none absolute inset-0 grid place-items-center text-sm"
              >
                {german ? "Kalender wird geladen…" : "Loading calendar…"}
              </div>
            )}
            {calendarMounted && (
              <iframe
                src={DEMO_EMBED_URL}
                title="Book a LicenseMeter demo on Cal.com"
                loading="eager"
                referrerPolicy="strict-origin-when-cross-origin"
                className="block h-full w-full"
                onLoad={() => setCalendarLoaded(true)}
              />
            )}
          </div>
          <div className="border-line border-t px-4 py-3 text-center text-sm sm:px-6">
            <a
              href={DEMO_BOOKING_URL}
              target="_blank"
              rel="noopener"
              className="text-brand-text underline underline-offset-2"
            >
              {german
                ? "Kalender lädt nicht? Auf Cal.com öffnen"
                : "Calendar not loading? Open it on Cal.com"}
            </a>
          </div>
        </div>
      </dialog>
    </DemoBookingContext.Provider>
  );
}

export function DemoLink({
  placement,
  className,
  children,
}: {
  placement: Placement;
  className?: string;
  children: React.ReactNode;
}) {
  const booking = useContext(DemoBookingContext);
  const trackClick = () => track("Demo click", { placement });

  return (
    <a
      href={DEMO_BOOKING_URL}
      aria-haspopup="dialog"
      data-analytics-event="Demo click"
      data-analytics-placement={placement}
      className={className}
      onClick={(event) => {
        if (booking && shouldOpenInModal(event)) {
          event.preventDefault();
          booking.open(placement, event.currentTarget);
        }
        trackClick();
      }}
      onAuxClick={(event) => {
        if (event.button === 1) trackClick();
      }}
    >
      {children}
    </a>
  );
}

export function DemoButton({
  placement,
  label,
  size = "header",
  className = "",
}: {
  placement: Placement;
  label?: string;
  size?: "header" | "hero";
  className?: string;
}) {
  const booking = useContext(DemoBookingContext);

  return (
    <DemoLink
      placement={placement}
      className={buttonClass(
        "secondary",
        `demo-booking-button demo-booking-button-${size} ${className}`,
      )}
    >
      <span className="demo-booking-button-icon">
        <CalendarDays size={16} aria-hidden="true" />
      </span>
      <span className="relative">
        {label ?? (booking?.german ? "Demo buchen" : "Book a demo")}
      </span>
    </DemoLink>
  );
}
