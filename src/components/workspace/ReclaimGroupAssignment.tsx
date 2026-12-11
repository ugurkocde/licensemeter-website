import { GUID } from "~/lib/metering";
import type { GroupKind } from "~/lib/licenseGroups";

const GROUP_COPY: Record<GroupKind, [string, string?]> = {
  security: ["Security group"],
  microsoft365: ["Microsoft 365 group"],
  dynamic: [
    "Dynamic group",
    "Membership is determined by the group's rule. Review the rule or the user's attributes.",
  ],
  on_premises: [
    "On-premises group",
    "Change membership in on-premises Active Directory and let it sync to Entra.",
  ],
  role_assignable: [
    "Role-assignable group",
    "Ask a Privileged Role Administrator to review the membership.",
  ],
  mail_enabled: [
    "Mail-enabled group",
    "Manage membership in the Exchange admin center.",
  ],
  unknown: [
    "Unknown group type",
    "Check the group type and how membership is managed.",
  ],
};

export function ReclaimGroupAssignment({
  groupKinds,
  directAndGroup,
}: {
  groupKinds: readonly { groupId: string; kind: GroupKind }[];
  directAndGroup: boolean;
}) {
  return (
    <div className="text-ink-soft space-y-1 text-xs">
      {directAndGroup && (
        <p>
          Removing the direct assignment would leave the seat assigned through a
          group.
        </p>
      )}
      <ul className="space-y-1">
        {groupKinds.map(({ groupId, kind }) => {
          const [label, help] = GROUP_COPY[kind];
          return (
            <li
              key={groupId}
              className="flex flex-wrap items-baseline gap-x-2 gap-y-1"
            >
              <span className="bg-brand-soft text-brand-deep rounded-full px-2 py-0.5 font-medium">
                {label}
              </span>
              {GUID.test(groupId) ? (
                <a
                  className="text-brand-deep underline"
                  target="_blank"
                  rel="noreferrer"
                  href={`https://entra.microsoft.com/#view/Microsoft_AAD_IAM/GroupDetailsMenuBlade/~/Overview/groupId/${groupId}`}
                >
                  Manual: remove in Microsoft Entra
                </a>
              ) : (
                <span>Manual: remove in Microsoft Entra</span>
              )}
              {help && <span>{help}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
