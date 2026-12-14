import type { GroupKind } from "~/lib/licenseGroups";

export function classifyGroup(group: {
  groupTypes?: string[];
  membershipRule?: string | null;
  onPremisesSyncEnabled?: boolean | null;
  isAssignableToRole?: boolean | null;
  mailEnabled?: boolean;
  securityEnabled?: boolean;
}): GroupKind {
  const types = Array.isArray(group.groupTypes) ? group.groupTypes : [];
  const microsoft365 = types.includes("Unified");
  if (group.onPremisesSyncEnabled === true) return "on_premises";
  if (types.includes("DynamicMembership") || group.membershipRule)
    return "dynamic";
  if (group.isAssignableToRole === true) return "role_assignable";
  if (!microsoft365 && group.mailEnabled === true) return "mail_enabled";
  if (microsoft365) return "microsoft365";
  return group.securityEnabled === true ? "security" : "unknown";
}
