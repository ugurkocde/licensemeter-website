"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button, buttonClass } from "~/components/ui";
import { switchWorkspace } from "~/server/actions";
import { PlanBadge } from "./FeatureLock";
import { useSelectedCount } from "./FindingsSelectionBar";
import {
  approveReclaim,
  closeReclaim,
  continueReclaim,
  undoReclaim,
  requestReclaim,
} from "~/app/app/(dash)/reclaim/actions";

const INPUT =
  "border-line-input bg-card focus-visible:border-brand focus-visible:ring-brand/30 border px-3 py-2 text-sm focus-visible:ring-2";

const ErrorText = ({ message }: { message: string }) =>
  message ? (
    <p role="alert" className="text-danger-text text-sm">
      {message}
    </p>
  ) : null;

/** Files the request; under one-admin approval it asks for the count first. */
export function ReclaimRequestForm({
  findingIds,
  seats,
  singleAdmin,
}: {
  findingIds: string[];
  seats: number;
  singleAdmin: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState("");
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        // A plain submit handler: a form action would clear the typed count
        // after a refused attempt.
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        start(async () => {
          setMessage("");
          try {
            const res = await requestReclaim(formData);
            if (!res.ok) setMessage(res.error);
            else
              router.push(
                `/app/reclaim/requests/${res.batchId}${res.runError ? "?run=stalled" : ""}`,
              );
          } catch {
            setMessage("Could not reach LicenseMeter. Try again.");
          }
        });
      }}
    >
      {findingIds.map((id) => (
        <input key={id} type="hidden" name="id" value={id} />
      ))}
      {singleAdmin && (
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-ink-soft">
            Type <strong className="text-ink">{seats}</strong> to confirm
            removing {seats} license{seats === 1 ? "" : "s"}.
          </span>
          <input
            name="confirmSeats"
            inputMode="numeric"
            autoComplete="off"
            required
            className={`${INPUT} min-h-11 w-32`}
          />
        </label>
      )}
      <div>
        <Button variant="primary" type="submit" disabled={pending}>
          {pending
            ? singleAdmin
              ? "Removing licenses…"
              : "Filing the request…"
            : singleAdmin
              ? `Approve removal of ${seats} license${seats === 1 ? "" : "s"}`
              : "Send for approval"}
        </Button>
      </div>
      <ErrorText message={message} />
    </form>
  );
}

/** Runs the users of an approved request that were not reached yet. */
export function ReclaimContinue({ batchId }: { batchId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState("");
  return (
    <div className="flex flex-col gap-2">
      <div>
        <Button
          variant="primary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setMessage("");
              const res = await continueReclaim(batchId);
              if (!res.ok) setMessage(res.error);
              router.refresh();
            })
          }
        >
          {pending ? "Removing licenses…" : "Continue"}
        </Button>
      </div>
      <ErrorText message={message} />
    </div>
  );
}

/** Approve or reject (another admin), or cancel (the requester). */
export function ReclaimDecision({
  batchId,
  isRequester,
  canApprove,
  cancelLabel,
  confirmSeats,
}: {
  batchId: string;
  isRequester: boolean;
  canApprove: boolean;
  cancelLabel?: string;
  confirmSeats?: number;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState("");
  const [typed, setTyped] = useState("");
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      setMessage("");
      const res = await fn();
      if (!res.ok) setMessage(res.error ?? "Something went wrong.");
      // An approval that ran into an error still changed the request.
      router.refresh();
    });
  return (
    <div className="flex flex-col gap-3">
      {canApprove && confirmSeats !== undefined && (
        <label className="text-ink-soft flex flex-wrap items-center gap-2 text-sm">
          Type {confirmSeats} to confirm
          <input
            className="border-line bg-surface rounded-lg border px-3 py-2"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            inputMode="numeric"
          />
        </label>
      )}
      <div className="flex flex-wrap gap-3">
        {canApprove && (
          <Button
            variant="primary"
            disabled={
              pending ||
              (confirmSeats !== undefined &&
                typed.trim() !== String(confirmSeats))
            }
            onClick={() =>
              run(() =>
                approveReclaim(
                  batchId,
                  confirmSeats === undefined ? undefined : Number(typed),
                ),
              )
            }
          >
            {pending ? "Removing licenses…" : "Approve and remove"}
          </Button>
        )}
        <Button
          disabled={pending}
          onClick={() => run(() => closeReclaim(batchId))}
        >
          {cancelLabel ?? (isRequester ? "Cancel request" : "Reject")}
        </Button>
      </div>
      <ErrorText message={message} />
    </div>
  );
}

/**
 * Opens the review page for the findings ticked in the surrounding bulk
 * form. Without the plan it opens the Reclaim page, which explains it.
 */
export function RequestReclaimButton({ locked }: { locked: boolean }) {
  const router = useRouter();
  const count = useSelectedCount();
  return (
    <button
      type="button"
      disabled={!locked && count === 0}
      className={buttonClass("micro")}
      onClick={(e) => {
        if (locked) {
          router.push("/app/reclaim");
          return;
        }
        const ids = Array.from(
          e.currentTarget.form?.querySelectorAll<HTMLInputElement>(
            'input[name="id"]:checked',
          ) ?? [],
        ).map((box) => box.value);
        const query = new URLSearchParams(ids.map((id) => ["id", id]));
        router.push(`/app/reclaim/new?${query.toString()}`);
      }}
    >
      Request reclaim
      {locked && <PlanBadge feature="reclaim" locked className="ml-1.5" />}
    </button>
  );
}

/** Restores one removal within its undo window. */
export function ReclaimUndoButton({
  actionId,
  daysLeft,
}: {
  actionId: string;
  daysLeft: number;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [armed, setArmed] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={pending}
        className={buttonClass("micro")}
        onClick={() => {
          if (!armed) {
            setArmed(true);
            return;
          }
          setArmed(false);
          start(async () => {
            setMessage("");
            const res = await undoReclaim(actionId);
            if (!res.ok) setMessage(res.error);
            router.refresh();
          });
        }}
      >
        {pending
          ? "Restoring…"
          : armed
            ? "Click again to restore"
            : `Undo (${daysLeft} day${daysLeft === 1 ? "" : "s"} left)`}
      </button>
      {message && (
        <span
          role="alert"
          className="text-danger-text max-w-64 text-right text-xs"
        >
          {message}
        </span>
      )}
    </span>
  );
}

/** Makes the request's own workspace active and stays on the request. */
export function SwitchWorkspaceButton({
  tenantId,
  name,
}: {
  tenantId: string;
  name: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState("");
  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="primary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setMessage("");
            const res = await switchWorkspace(tenantId);
            if (!res.ok) setMessage(res.error ?? "Could not switch.");
            else router.refresh();
          })
        }
      >
        {pending ? "Switching…" : `Open in ${name}`}
      </Button>
      <ErrorText message={message} />
    </div>
  );
}
