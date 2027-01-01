"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";

import {
  addTeamMemberAction,
  changeTeamRoleAction,
  removeTeamMemberAction,
  resendTeamInviteAction,
  setTeamAccessAction,
  type TeamActionResult,
} from "~/app/app/(dash)/billing/teamActions";
import { Button } from "~/components/ui";
import { ROLE_LABEL } from "~/lib/roles";
import type { TeamRole } from "~/server/types";

const TEAM_ROLES: TeamRole[] = ["viewer", "admin"];
const FIELD =
  "border-line-strong bg-card min-h-11 rounded-lg border px-3 text-sm disabled:opacity-50";

/** Runs a server action and keeps its outcome for a live region. */
const useTeamAction = () => {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<TeamActionResult | null>(null);
  const router = useRouter();
  const run = (
    action: () => Promise<TeamActionResult>,
    onSuccess?: () => void,
  ) => {
    if (pending) return;
    setResult(null);
    startTransition(async () => {
      try {
        const res = await action();
        setResult(res);
        if (res.ok) {
          onSuccess?.();
          router.refresh();
        }
      } catch {
        setResult({
          ok: false,
          error: "No connection. Check your network and try again.",
        });
      }
    });
  };
  return { pending, result, run };
};

const Status = ({
  result,
  success,
}: {
  result: TeamActionResult | null;
  success: string;
}) => {
  const message =
    result === null
      ? null
      : result.ok
        ? (result.note ?? success)
        : (result.error ?? "That did not work. Try again.");
  return (
    <p
      role="status"
      aria-live="polite"
      className={
        message
          ? `text-xs ${result?.ok ? "text-ink-soft" : "text-danger-text"}`
          : "sr-only"
      }
    >
      {message}
    </p>
  );
};

export const TeamInviteForm = () => {
  const { pending, result, run } = useTeamAction();
  const form = useRef<HTMLFormElement>(null);
  const emailId = useId();
  const roleId = useId();
  return (
    <form
      ref={form}
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        run(
          () => addTeamMemberAction(data),
          () => form.current?.reset(),
        );
      }}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <label htmlFor={emailId} className="text-ink-soft text-xs">
            Work email
          </label>
          <input
            id={emailId}
            name="email"
            type="email"
            required
            autoComplete="off"
            placeholder="name@company.com"
            className={FIELD}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={roleId} className="text-ink-soft text-xs">
            Role
          </label>
          <select
            id={roleId}
            name="role"
            defaultValue="viewer"
            className={FIELD}
          >
            {TEAM_ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABEL[role]}
              </option>
            ))}
          </select>
        </div>
        <Button
          type="submit"
          variant="primary"
          disabled={pending}
          aria-busy={pending || undefined}
        >
          {pending ? "Inviting…" : "Invite to team"}
        </Button>
      </div>
      <Status result={result} success="Invitation sent." />
    </form>
  );
};

export const TeamMemberControls = ({
  memberId,
  email,
  role,
  joined,
}: {
  memberId: string;
  email: string;
  role: TeamRole;
  joined: boolean;
}) => {
  const { pending, result, run } = useTeamAction();
  const [armed, setArmed] = useState(false);

  /* Disarm when the confirm click does not come within about 5 seconds. */
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 5000);
    return () => clearTimeout(t);
  }, [armed]);

  return (
    <div className="flex flex-col gap-1 sm:items-end">
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label={`Role of ${email}`}
          value={role}
          disabled={pending}
          className={FIELD}
          onChange={(e) => {
            const next = e.target.value;
            run(() => changeTeamRoleAction(memberId, next));
          }}
        >
          {TEAM_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </select>
        {!joined && (
          <Button
            type="button"
            disabled={pending}
            onClick={() => run(() => resendTeamInviteAction(memberId))}
          >
            Resend<span className="sr-only"> invitation to {email}</span>
          </Button>
        )}
        <Button
          type="button"
          disabled={pending}
          onBlur={() => setArmed(false)}
          onClick={() => {
            if (!armed) {
              setArmed(true);
              return;
            }
            setArmed(false);
            run(() => removeTeamMemberAction(memberId));
          }}
        >
          {armed ? "Confirm remove" : "Remove"}
          <span className="sr-only"> {email}</span>
        </Button>
      </div>
      <Status result={result} success="Saved." />
    </div>
  );
};

/** The workspace owner's switch in Settings. */
export const TeamAccessToggle = ({ enabled }: { enabled: boolean }) => {
  const { pending, result, run } = useTeamAction();
  return (
    <div className="flex flex-col gap-1 sm:items-end">
      <Button
        type="button"
        disabled={pending}
        aria-busy={pending || undefined}
        onClick={() => run(() => setTeamAccessAction(!enabled))}
      >
        {pending
          ? "Saving…"
          : enabled
            ? "Turn off team access"
            : "Turn on team access"}
      </Button>
      <Status result={result} success="Saved." />
    </div>
  );
};
