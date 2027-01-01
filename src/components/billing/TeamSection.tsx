import {
  TeamInviteForm,
  TeamMemberControls,
} from "~/components/billing/TeamControls";
import { Card, Pill } from "~/components/ui";
import { fmtDate } from "~/lib/format";
import type { TeamMember } from "~/server/billing/mspTeam";

/**
 * The shared team of an MSP or Enterprise account. One invitation opens every
 * covered workspace; server/billing/mspTeam.ts holds the rules.
 */
export const TeamSection = ({
  members,
  planRunning,
  inviteTtlDays,
}: {
  members: TeamMember[];
  /** Without a running plan people can be removed, but not invited. */
  planRunning: boolean;
  inviteTtlDays: number;
}) => (
  <Card title="Shared team">
    <div className="flex flex-col gap-4">
      <p className="text-ink-soft text-sm text-pretty">
        Invite someone once and they can open every workspace your plan covers,
        including the ones you attach later. Viewers read dashboards and
        findings. Admins also change settings, connectors and members. Only
        workspace owners can delete a workspace.
      </p>
      {planRunning ? (
        <TeamInviteForm />
      ) : (
        <p role="status" className="text-ink-soft text-sm">
          New invitations need a running MSP or Enterprise plan. People already
          on the team keep their access until you remove them.
        </p>
      )}
      {members.length > 0 && (
        <ul className="divide-line border-line divide-y border-t">
          {members.map((m) => {
            const expires = new Date(
              m.invitedAt.getTime() + inviteTtlDays * 86_400_000,
            );
            return (
              <li
                key={m.id}
                className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium break-words">
                    {m.name ?? m.email}
                  </div>
                  <div className="text-ink-faint mt-1 flex flex-wrap items-center gap-2 text-xs break-all">
                    {m.name && <span>{m.email}</span>}
                    {m.joined ? (
                      <Pill tone="good">Joined</Pill>
                    ) : expires < new Date() ? (
                      <Pill tone="gold">Invitation expired</Pill>
                    ) : (
                      <Pill tone="outline">
                        Invited, expires {fmtDate(expires)}
                      </Pill>
                    )}
                  </div>
                </div>
                <TeamMemberControls
                  memberId={m.id}
                  email={m.email}
                  role={m.role}
                  joined={m.joined}
                />
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-ink-faint text-xs">
        Scheduled emails start switched off for team members. Each person can
        turn them on per workspace under Settings. Owners of a workspace can
        switch team access off there.
      </p>
    </div>
  </Card>
);
