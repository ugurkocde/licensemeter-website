"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import {
  dismissTrialCardAction,
  extendTrialAction,
} from "~/app/app/(dash)/billing/actions";
import { Button, ButtonLink } from "~/components/ui";

const FEATURES = [
  {
    title: "One-click reclaim",
    text: "Remove unused licenses with a second admin's approval and a 14-day undo.",
    href: "/app/reclaim",
    link: "Set up reclaim",
  },
  {
    title: "Savings ledger",
    text: "See what you already saved, entry by entry and month by month.",
    href: "/app/savings",
    link: "Open the ledger",
  },
  {
    title: "Renewal plan",
    text: "Know the seats to cut before each Microsoft renewal locks them in.",
    href: "/app/renewals",
    link: "Open renewals",
  },
] as const;

/** Hides the card once the server remembered the choice; says so if it could not. */
const useDismiss = (cardKey: string) => {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [hidden, setHidden] = useState(false);
  const [dismissError, setDismissError] = useState<string | null>(null);
  const dismiss = () =>
    start(async () => {
      setDismissError(null);
      try {
        const result = await dismissTrialCardAction(cardKey);
        if (!result.ok) {
          setDismissError("That did not work. Try again in a moment.");
          return;
        }
        setHidden(true);
        router.refresh();
      } catch {
        setDismissError("That did not work. Try again in a moment.");
      }
    });
  return { pending, hidden, dismiss, dismissError };
};

const DismissError = ({ message }: { message: string | null }) =>
  message ? (
    <p role="alert" className="text-danger-text mt-2 text-sm">
      {message}
    </p>
  ) : null;

/**
 * Top of the overview in the first days of the reverse trial: when Pro ends
 * and three things worth trying, side by side in columns that stack on a
 * phone. "Got it" hides it for this trial.
 */
export const TrialStartCard = ({
  endsOn,
  daysLeft,
  cardKey,
}: {
  endsOn: string;
  daysLeft: number;
  cardKey: string;
}) => {
  const { pending, hidden, dismiss, dismissError } = useDismiss(cardKey);
  if (hidden) return null;
  return (
    <section
      aria-labelledby="trial-start-heading"
      className="border-line bg-card shadow-card mb-6 rounded-2xl border p-5 sm:p-6"
    >
      <h2
        id="trial-start-heading"
        className="text-ink text-lg leading-snug font-medium tracking-tight text-balance"
      >
        Pro is on until {endsOn}.{" "}
        <span className="text-ink-soft">
          {daysLeft} {daysLeft === 1 ? "day" : "days"} left, no card and nothing
          to cancel. When it ends, this workspace goes back to Free and nothing
          is deleted.
        </span>
      </h2>
      <ul className="divide-line mt-5 grid grid-cols-1 divide-y sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {FEATURES.map((f) => (
          <li
            key={f.href}
            className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:px-4 sm:py-0 sm:first:pl-0 sm:last:pr-0"
          >
            <h3 className="text-ink text-sm font-medium">{f.title}</h3>
            <p className="text-ink-soft text-sm leading-relaxed text-pretty">
              {f.text}
            </p>
            <Link
              href={f.href}
              className="text-brand-deep mt-auto pt-1 text-sm font-medium hover:underline"
            >
              {f.link}
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button variant="secondary" disabled={pending} onClick={dismiss}>
          Got it
        </Button>
      </div>
      <DismissError message={dismissError} />
    </section>
  );
};

/**
 * Top of the overview after the reverse trial ended, while it can still be
 * extended: back on Free, with Buy Pro, the one extension, and "Continue on
 * Free", which hides the card for this trial. Owners get the buttons;
 * everyone else reads where to find them.
 */
export const TrialEndedCard = ({
  endedOn,
  canExtend,
  canAct,
  cardKey,
}: {
  endedOn: string;
  canExtend: boolean;
  canAct: boolean;
  cardKey: string;
}) => {
  const router = useRouter();
  const { pending, hidden, dismiss, dismissError } = useDismiss(cardKey);
  const [extending, startExtend] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (hidden) return null;
  const extend = () =>
    startExtend(async () => {
      setError(null);
      try {
        const result = await extendTrialAction();
        if (result.ok) router.refresh();
        else setError(result.error ?? "That did not work.");
      } catch {
        setError("That did not work. Try again in a moment.");
      }
    });
  return (
    <section
      aria-labelledby="trial-ended-heading"
      className="border-line bg-card shadow-card mb-6 rounded-2xl border p-5 sm:p-6"
    >
      <h2
        id="trial-ended-heading"
        className="text-ink text-lg leading-snug font-medium tracking-tight text-balance"
      >
        Your Pro trial ended on {endedOn}.{" "}
        <span className="text-ink-soft">
          This workspace is back on Free. Nothing was deleted; reclaim, the
          savings ledger and renewal reminders are paused.
        </span>
      </h2>
      {canAct ? (
        <div className="mt-5 flex flex-wrap gap-2">
          <ButtonLink href="/app/billing" variant="primary">
            Buy Pro
          </ButtonLink>
          {canExtend && (
            <Button
              variant="secondary"
              disabled={extending || pending}
              onClick={extend}
            >
              Extend trial by 14 days
            </Button>
          )}
          <Button
            variant="secondary"
            disabled={extending || pending}
            onClick={dismiss}
          >
            Continue on Free
          </Button>
        </div>
      ) : (
        <p className="text-ink-soft mt-3 text-sm text-pretty">
          A workspace owner can buy Pro or extend the trial on Plan and billing.
        </p>
      )}
      <DismissError message={error ?? dismissError} />
    </section>
  );
};
