/**
 * Built-in entry in a reclaim policy's excluded groups: every account synced
 * from on-premises Active Directory. Entra group IDs are GUIDs, so it can
 * never collide with a real group. It is resolved from the synced directory
 * and never sent to Microsoft Graph.
 */
export const AD_SYNCED_GROUP = "ad-synced";
