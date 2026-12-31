"use client";

import { Bell } from "lucide-react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { unreadCount } from "~/lib/changelog";
import { isGermanPath } from "~/lib/routeLocale";
import {
  getServerSnapshot,
  getSnapshot,
  loadFeed,
  subscribe,
} from "./changelogStore";

/* The panel (dialog, list, states) only ships once a visitor opens it. */
const ChangelogPanel = dynamic(
  () => import("./ChangelogPanel").then((m) => m.ChangelogPanel),
  { ssr: false },
);

/** Delay the first feed request so it never competes with first paint. */
const FEED_DELAY_MS = 1_500;

/**
 * Product-updates bell for persistent navigation. Reads the public Ugurlabs
 * changelog feed (no credentials), shows an unread dot, and opens the
 * panel. Read state is shared with every other bell on the page and across
 * tabs through the store.
 */
export const ChangelogBell = ({
  showLabel = false,
}: {
  showLabel?: boolean;
}) => {
  const german = isGermanPath(usePathname());
  const { status, entries, seen } = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadFeed(), FEED_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const unread = status === "ready" ? unreadCount(entries, seen) : 0;
  const label = german ? "Neuigkeiten" : "Changelog";
  const unreadLabel =
    unread === 0 ? "" : german ? `, ${unread} ungelesen` : `, ${unread} unread`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          void loadFeed();
          setOpen(true);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}${unreadLabel}`}
        title={`${label}${unreadLabel}`}
        className="text-ink-soft hover:bg-canvas hover:text-ink -my-1 flex h-11 min-w-11 shrink-0 cursor-pointer touch-manipulation items-center justify-center gap-2 rounded-xl transition-colors"
      >
        <span className="relative" aria-hidden="true">
          <Bell className="size-5" strokeWidth={1.75} />
          {unread > 0 && (
            <span className="ring-card absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-orange-600 ring-2 forced-colors:bg-[Highlight] forced-colors:forced-color-adjust-none" />
          )}
        </span>
        {showLabel && (
          <span className="hidden text-sm font-medium xl:inline">{label}</span>
        )}
      </button>
      {open ? (
        <ChangelogPanel
          locale={german ? "de" : "en"}
          triggerRef={triggerRef}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
};
