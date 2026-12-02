"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import {
  germanLinks,
  msp,
  pricing,
  productLinks,
  resourceLinks,
} from "~/components/marketingNavItems";
import { DEMO_BOOKING_URL } from "~/lib/support";

const groups = [
  { title: "Product", items: productLinks },
  {
    title: "Resources",
    items: [
      ...resourceLinks,
      {
        href: DEMO_BOOKING_URL,
        label: "Book a demo",
        detail: "Walk through a scan with us",
      },
    ],
  },
] as const;

export function MarketingNav() {
  const pathname = usePathname();
  return pathname.startsWith("/de/") ? (
    <nav
      aria-label="Hauptnavigation"
      className="hidden items-center gap-2 lg:flex xl:gap-3"
    >
      {germanLinks.map(({ href, label }) => (
        <Link key={href} href={href} className="marketing-nav-link">
          {label}
        </Link>
      ))}
    </nav>
  ) : (
    <DropdownNav key={pathname} />
  );
}

function DropdownNav() {
  const [shown, setShown] = useState<number | null>(null);
  const [pinned, setPinned] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const triggers = useRef<(HTMLButtonElement | null)[]>([]);

  const clearClose = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };

  useEffect(() => clearClose, []);

  useEffect(() => {
    if (shown === null) return;
    const trigger = triggers.current[shown];
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || document.querySelector("dialog[open]"))
        return;
      clearClose();
      setShown(null);
      setPinned(false);
      trigger?.focus();
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [shown]);

  return (
    <nav
      className="marketing-desktop-nav hidden items-center gap-5 lg:flex"
      aria-label="Main"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          clearClose();
          setShown(null);
          setPinned(false);
        }
      }}
    >
      {groups.map(({ title, items }, index) => {
        const expanded = shown === index;
        const id = `marketing-dropdown-${title.toLowerCase()}`;
        return (
          <div
            key={title}
            onMouseEnter={() => {
              clearClose();
              if (pinned || expanded) return;
              setShown(index);
            }}
            onMouseLeave={(event) => {
              if (
                !expanded ||
                pinned ||
                event.currentTarget.querySelector(
                  ".marketing-dropdown:focus-within",
                )
              )
                return;
              timer.current = setTimeout(() => setShown(null), 150);
            }}
          >
            <button
              type="button"
              className="marketing-nav-link"
              ref={(node) => {
                triggers.current[index] = node;
              }}
              aria-expanded={expanded}
              aria-controls={id}
              onClick={() => {
                clearClose();
                const close = expanded && pinned;
                setShown(close ? null : index);
                setPinned(!close);
              }}
            >
              {title} <ChevronDown size={14} aria-hidden="true" />
            </button>
            <div id={id} hidden={!expanded} className="marketing-dropdown">
              <div className="grid grid-cols-2 gap-2">
                {items.map(({ href, label, detail }) => (
                  <Link
                    key={href}
                    href={href}
                    className="marketing-dropdown-link"
                    onClick={() => {
                      clearClose();
                      setShown(null);
                      setPinned(false);
                    }}
                  >
                    <span>{label}</span>
                    <small>{detail}</small>
                  </Link>
                ))}
              </div>
            </div>
          </div>
        );
      })}
      {[pricing, msp].map(({ href, label }) => (
        <Link key={href} href={href} className="marketing-nav-link">
          {label}
        </Link>
      ))}
    </nav>
  );
}
