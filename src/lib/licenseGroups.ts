export const GROUP_KINDS = [
  "security",
  "microsoft365",
  "dynamic",
  "on_premises",
  "role_assignable",
  "mail_enabled",
  "unknown",
] as const;

export type GroupKind = (typeof GROUP_KINDS)[number];
export const GROUP_READ_SCOPE = "GroupMember.Read.All";
export const GROUP_READ_MISSING = "GroupMember.Read.All is missing";
