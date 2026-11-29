"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import {
  endTrialAction,
  extendTrialAction,
} from "~/app/app/(dash)/billing/actions";
import { Button } from "~/components/ui";

/**
 * The owner's two choices on a reverse trial, side by side in one row that
 * wraps on narrow screens: extend it once, or end it and use Free. Ending
 * asks once more, because Pro features pause right away.
 */
export const TrialActions = ({
  canExtend,
  canEnd,
}: {
  canExtend: boolean;
  canEnd: boolean;
}) => {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = (action: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      setError(null);
      try {
        const result = await action();
        if (!result.ok) setError(result.error ?? "That did not work.");
        else router.refresh();
      } catch {
        setError("That did not work. Try again in a moment.");
      } finally {
        setConfirming(false);
      }
    });

  if (!canExtend && !canEnd) return null;
  return (
    <div className="flex flex-col gap-2">
      {confirming ? (
        <div className="flex flex-col gap-2">
          <p className="text-ink-soft text-sm text-pretty">
            End the free trial now? Pro features pause right away, nothing is
            deleted, and the trial cannot be started again.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              disabled={pending}
              onClick={() => setConfirming(false)}
            >
              Keep the trial
            </Button>
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => run(endTrialAction)}
            >
              Yes, use Free
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {canExtend && (
            <Button
              variant="primary"
              disabled={pending}
              onClick={() => run(extendTrialAction)}
            >
              Extend trial by 14 days
            </Button>
          )}
          {canEnd && (
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => setConfirming(true)}
            >
              Use Free instead
            </Button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-danger-text text-sm">
          {error}
        </p>
      )}
    </div>
  );
};
