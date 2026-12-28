"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ChangelogBell } from "~/components/changelog/ChangelogBell";
import { DemoButton } from "~/components/demo/DemoBooking";
import {
  germanLinks,
  pricing,
  productLinks,
  resourceLinks,
} from "~/components/marketingNavItems";
import { isGermanPath } from "~/lib/routeLocale";
import { SIGN_IN_PAGE } from "~/lib/signIn";

const sheetGroups = [
  { title: "Product", items: [...productLinks, pricing] },
  { title: "Resources", items: resourceLinks },
];

export function MarketingMobileNav() {
  const german = isGermanPath(usePathname());
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const sheet = dialog.current;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => {
      if (desktop.matches) sheet?.close();
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => {
      desktop.removeEventListener("change", closeOnDesktop);
    };
  }, [open]);

  const menu = german ? "Menü" : "Menu";

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="marketing-nav-link"
        aria-haspopup="dialog"
        aria-controls="marketing-menu-sheet"
        aria-expanded={open}
        onClick={() => {
          dialog.current?.showModal();
          setOpen(true);
        }}
      >
        {menu} <Menu size={17} aria-hidden="true" />
      </button>
      <dialog
        ref={dialog}
        id="marketing-menu-sheet"
        aria-labelledby="marketing-menu-heading"
        className="marketing-menu-sheet"
        onClose={() => {
          setOpen(false);
          trigger.current?.focus();
        }}
        onKeyDown={(event) => {
          if (
            event.key !== "Tab" ||
            (event.target as HTMLElement).closest("dialog") !==
              event.currentTarget
          )
            return;
          const controls = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>(
              "a[href], button:not([disabled])",
            ),
          ).filter((control) => control.getClientRects().length > 0);
          const edge = event.shiftKey ? controls.at(0) : controls.at(-1);
          if (event.target === edge) {
            event.preventDefault();
            (event.shiftKey ? controls.at(-1) : controls.at(0))?.focus();
          }
        }}
      >
        <div className="marketing-shell">
          <div className="flex items-center justify-between border-b border-current/15 pb-3">
            <h2 id="marketing-menu-heading" className="marketing-menu-title">
              {menu}
            </h2>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              className="marketing-nav-link"
            >
              {german ? "Schließen" : "Close"}{" "}
              <X size={17} aria-hidden="true" />
            </button>
          </div>
          <nav
            aria-label={german ? "Hauptnavigation" : "Main"}
            onClick={(event) => {
              const target = event.target as HTMLElement;
              if (
                target.closest("dialog") === dialog.current &&
                target.closest("a[href]")
              ) {
                dialog.current?.close();
              }
            }}
          >
            <div className="grid grid-cols-2 gap-3 py-5 sm:gap-10">
              {german
                ? germanLinks.map(({ href, label }) => (
                    <Link key={href} href={href} className="marketing-nav-link">
                      {label}
                    </Link>
                  ))
                : sheetGroups.map(({ title, items }) => (
                    <div key={title} className="grid content-start">
                      <h3 className="marketing-menu-caption mb-2">{title}</h3>
                      {items.map(({ href, label }) => (
                        <Link
                          key={href}
                          href={href}
                          className="marketing-nav-link"
                        >
                          {label}
                        </Link>
                      ))}
                    </div>
                  ))}
            </div>
          </nav>
          <DemoButton placement="menu" size="hero" className="mb-3 w-full" />
          <div className="flex flex-wrap items-center gap-x-4 border-t border-current/15 pt-3">
            <a
              href={SIGN_IN_PAGE}
              className="marketing-nav-link"
              onClick={() => dialog.current?.close()}
            >
              {german ? "Anmelden" : "Sign in"}
            </a>
            <ChangelogBell />
          </div>
        </div>
      </dialog>
    </>
  );
}
