"use client";

import Link from "next/link";
import {
  Building2,
  Cable,
  ChevronDown,
  Menu,
  ScanLine,
  ShieldCheck,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { BrandMark } from "~/components/BrandMark";
import { ChangelogBell } from "~/components/changelog/ChangelogBell";
import { HeaderAuthCta } from "~/components/HeaderAuthCta";
import {
  blog,
  book,
  connectors,
  docs,
  github,
  msp,
  pricing,
  productLinks,
  resourceLinks,
  sample,
  signIn,
  support,
  tour,
  trust,
} from "./navItems";

type NavItem = { href: string; label: string; detail?: string };
type Dropdown = "Product" | "Resources";

function NavLink({
  item,
  className = "",
}: {
  item: NavItem;
  className?: string;
}) {
  const props = { href: item.href, className: `hp-nav-link ${className}` };
  return item === signIn ? (
    <a {...props}>{item.label}</a>
  ) : (
    <Link {...props}>{item.label}</Link>
  );
}

function Brand({
  tone = "light",
  hideWordmarkOnMobile = false,
}: {
  tone?: "light" | "dark";
  hideWordmarkOnMobile?: boolean;
}) {
  return (
    <Link href="/" aria-label="LicenseMeter home" className="hp-brand">
      <BrandMark size={23} tone={tone} />
      <span className={hideWordmarkOnMobile ? "hidden sm:inline" : undefined}>
        LicenseMeter
      </span>
    </Link>
  );
}

const sheetGroups = [
  { title: "Product", items: [...productLinks, pricing] },
  { title: "Resources", items: resourceLinks },
];

function MenuSheet({
  dark = false,
  extra,
}: {
  dark?: boolean;
  extra?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="hp-nav-link"
        aria-haspopup="dialog"
        aria-controls="hero-menu-sheet"
        aria-expanded={open}
        onClick={() => {
          dialog.current?.showModal();
          setOpen(true);
        }}
      >
        Menu <Menu size={17} aria-hidden="true" />
      </button>
      <dialog
        ref={dialog}
        id="hero-menu-sheet"
        aria-labelledby="hero-menu-heading"
        className={`hp-sheet ${dark ? "hp-dark" : ""}`}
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
        <div className="hp-shell">
          <div className="flex items-center justify-between border-b border-current/15 pb-3">
            <h2 id="hero-menu-heading" className="hp-sheet-title">
              Menu
            </h2>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              className="hp-nav-link"
            >
              Close <X size={17} aria-hidden="true" />
            </button>
          </div>
          <nav
            aria-label="Main"
            onClick={(event) => {
              if ((event.target as HTMLElement).closest("a[href]"))
                dialog.current?.close();
            }}
          >
            <div className="grid grid-cols-2 gap-3 py-5 sm:gap-10">
              {sheetGroups.map(({ title, items }) => (
                <div key={title} className="grid content-start">
                  <h3 className="hp-nav-caption mb-2">{title}</h3>
                  {items.map((item) => (
                    <NavLink key={item.href} item={item} />
                  ))}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 border-t border-current/15 pt-3">
              <NavLink item={signIn} />
              <NavLink item={book} />
              <ChangelogBell />
              {extra}
            </div>
          </nav>
        </div>
      </dialog>
    </>
  );
}

function DropdownNav() {
  const [shown, setShown] = useState<Dropdown | null>(null);
  const [pinned, setPinned] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const triggers = useRef<Partial<Record<Dropdown, HTMLButtonElement | null>>>(
    {},
  );
  const clearClose = () => {
    if (timer.current) clearTimeout(timer.current);
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  useEffect(() => {
    if (!shown) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (
        event.key !== "Escape" ||
        (event.target instanceof Element &&
          event.target.closest("dialog[open]"))
      )
        return;
      if (timer.current) clearTimeout(timer.current);
      if (shown) triggers.current[shown]?.focus();
      setShown(null);
      setPinned(false);
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [shown]);

  return (
    <header className="hp-header-a">
      <div className="hp-shell hp-nav-row">
        <Brand />
        <nav
          className="hp-nav-a hidden items-center gap-5 lg:flex"
          aria-label="Main"
          onMouseEnter={clearClose}
          onMouseLeave={() => {
            if (!pinned) timer.current = setTimeout(() => setShown(null), 150);
          }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) {
              clearClose();
              setShown(null);
              setPinned(false);
            }
          }}
        >
          {(["Product", "Resources"] as const).map((group) => (
            <button
              key={group}
              type="button"
              className="hp-nav-link"
              ref={(node) => {
                triggers.current[group] = node;
              }}
              aria-expanded={shown === group}
              aria-controls="hero-dropdown"
              onMouseEnter={() => {
                clearClose();
                if (shown !== group) setPinned(false);
                setShown(group);
              }}
              onClick={() => {
                clearClose();
                if (shown === group && pinned) {
                  setShown(null);
                  setPinned(false);
                } else {
                  setShown(group);
                  setPinned(true);
                }
              }}
            >
              {group} <ChevronDown size={14} aria-hidden="true" />
            </button>
          ))}
          <NavLink item={pricing} />
          <NavLink item={msp} />
          <div id="hero-dropdown" hidden={!shown} className="hp-dropdown">
            <div className="grid grid-cols-2 gap-2">
              {(shown === "Product" ? productLinks : resourceLinks).map(
                (item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="hp-menu-card"
                  >
                    <span>{item.label}</span>
                    <small>{item.detail}</small>
                  </Link>
                ),
              )}
              {shown === "Resources" && (
                <Link href={book.href} className="hp-menu-card">
                  <span>{book.label}</span>
                  <small>Walk through a scan with us</small>
                </Link>
              )}
            </div>
          </div>
        </nav>
        <div className="flex shrink-0 items-center gap-2 sm:gap-4">
          <div className="hidden items-center gap-4 lg:flex">
            <ChangelogBell />
            <NavLink item={signIn} />
          </div>
          <HeaderAuthCta preview="standard" />
          <div className="lg:hidden">
            <MenuSheet />
          </div>
        </div>
      </div>
    </header>
  );
}

const pillCards = [
  { item: tour, label: "Find unused M365 licenses", Icon: ScanLine },
  { item: connectors, label: connectors.label, Icon: Cable },
  { item: msp, label: "MSP portfolios", Icon: Building2 },
  { item: trust, label: trust.label, Icon: ShieldCheck },
];

function PillNav() {
  const [open, setOpen] = useState(false);
  const lastTrigger = useRef<HTMLButtonElement>(null);
  const toggle = (target: HTMLButtonElement) => {
    lastTrigger.current = target;
    setOpen((value) => !value);
  };

  return (
    <header className="hp-pill-wrap">
      <nav
        aria-label="Main"
        className="hp-dark hp-pill"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget))
            setOpen(false);
        }}
        onKeyDown={(event) => {
          if (
            open &&
            event.key === "Escape" &&
            !(event.target as HTMLElement).closest("dialog[open]")
          ) {
            setOpen(false);
            lastTrigger.current?.focus();
          }
        }}
      >
        <div className="hp-nav-row hp-pill-row">
          <Brand tone="dark" hideWordmarkOnMobile />
          <div className="hidden items-center gap-5 sm:flex">
            <button
              type="button"
              className="hp-nav-link"
              aria-controls="hero-pill-panel"
              aria-expanded={open}
              onClick={(event) => toggle(event.currentTarget)}
            >
              Product <ChevronDown size={14} aria-hidden="true" />
            </button>
            <NavLink item={pricing} />
            <NavLink item={docs} />
            <NavLink item={signIn} />
          </div>
          <div className="ml-auto flex items-center gap-2">
            <HeaderAuthCta preview="pill" />
            <button
              type="button"
              className="hp-nav-link hp-mobile-trigger"
              aria-label="Menu"
              aria-controls="hero-pill-panel"
              aria-expanded={open}
              onClick={(event) => toggle(event.currentTarget)}
            >
              <Menu size={19} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div
          id="hero-pill-panel"
          className="hp-pill-panel"
          data-open={open}
          inert={!open}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="grid grid-cols-2 gap-2 px-2.5 pt-1.5">
              {pillCards.map(({ item, label, Icon }) => (
                <Link key={item.href} href={item.href} className="hp-pill-card">
                  <Icon size={19} aria-hidden="true" />
                  <span>{label}</span>
                </Link>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-x-4 px-2.5 py-2">
              {[sample, blog, support, github, book].map((item) => (
                <NavLink key={item.href} item={item} />
              ))}
              <div className="contents sm:hidden">
                {[pricing, docs, signIn].map((item) => (
                  <NavLink key={item.href} item={item} />
                ))}
              </div>
              <ChangelogBell />
            </div>
          </div>
        </div>
      </nav>
    </header>
  );
}

export function PreviewNav({ variant }: { variant: "a" | "b" | "c" | "d" }) {
  if (variant === "a") return <DropdownNav />;
  if (variant === "b") return <PillNav />;
  return (
    <header
      className={
        variant === "d"
          ? "hp-header-sheet hp-dark hp-header-d"
          : "hp-header-sheet"
      }
    >
      <div className="hp-shell hp-nav-row">
        <Brand tone={variant === "d" ? "dark" : "light"} />
        <div className="flex shrink-0 items-center gap-3 sm:gap-7">
          {variant === "c" ? (
            <nav
              aria-label="Main"
              className="hidden items-center gap-6 md:flex"
            >
              {[pricing, trust, docs, signIn].map((item) => (
                <NavLink key={item.href} item={item} />
              ))}
            </nav>
          ) : (
            <HeaderAuthCta preview="standard" />
          )}
          <MenuSheet
            dark={variant === "d"}
            extra={
              variant === "c" ? <HeaderAuthCta preview="standard" /> : undefined
            }
          />
        </div>
      </div>
    </header>
  );
}
