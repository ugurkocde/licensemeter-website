const SYNC_STEP_LABELS: Record<string, string> = {
  subscribedSkus: "Microsoft subscriptions",
  subscriptions: "Trials and renewal dates",
  reportSettings: "Report privacy settings",
  signInActivity: "Sign-in activity",
  groupClassification: "License-assigning groups",
  users: "Directory users",
  usageReports: "Microsoft usage reports",
  copilotUsage: "Copilot usage",
  activationsReport: "Microsoft 365 activations",
  m365AppUsage: "Microsoft 365 app usage",
  mailboxUsage: "Mailbox usage",
  adobeUsers: "Adobe users",
  githubSeats: "GitHub Copilot seats",
  slackSeats: "Slack seats",
  wasteAnalysis: "Waste analysis",
};

const ACTION_LABELS: Record<string, string> = {
  export_metering_csv: "Metering CSV exported",
  metering_apps_changed: "Metering app list changed",
  metering_collector_downloaded: "Metering collector downloaded",
  metering_collector_created: "Metering collector created in Intune",
  metering_collector_updated: "Metering collector updated in Intune",
  finding_status_changed: "Finding status changed",
  usage_outage_backfilled: "Usage activity restored",
  finding_workflow_updated: "Finding workflow updated",
  findings_bulk_updated: "Findings updated in bulk",
  sync_triggered: "Sync started",
  price_updated: "Product price updated",
  prices_imported: "Product prices imported",
  seats_imported: "Connector seats imported",
  seats_import_cleared: "Imported connector seats cleared",
  microsoft_connected: "Microsoft 365 connected",
  microsoft_approval_link_created: "Microsoft approval link created",
  microsoft_approval_link_revoked: "Microsoft approval link revoked",
  microsoft_connected_by_approval: "Microsoft 365 connected by approval link",
  microsoft_disconnected: "Microsoft 365 disconnected",
  microsoft_auto_disconnected: "Microsoft 365 disconnected automatically",
  connector_connected: "Connector connected",
  connector_disconnected: "Connector disconnected",
  reclaim_connected: "Reclaim write access connected",
  reclaim_disconnected: "Reclaim write access disconnected",
  reclaim_approval_mode_changed: "Reclaim approval rule changed",
  reclaim_requested: "License reclaim requested",
  reclaim_policy_created: "Reclaim policy created",
  reclaim_policy_updated: "Reclaim policy updated",
  reclaim_policy_deleted: "Reclaim policy deleted",
  reclaim_policy_dry_run: "Reclaim policy dry-run",
  reclaim_approved: "License reclaim approved",
  reclaim_rejected: "License reclaim rejected",
  reclaim_cancelled: "License reclaim cancelled",
  reclaim_executed: "License reclaim ran",
  reclaim_undone: "Reclaimed license restored",
  adobe_connected: "Adobe connected",
  adobe_disconnected: "Adobe disconnected",
  member_added: "Member invited",
  member_removed: "Member removed",
  member_role_changed: "Member role changed",
  invite_resent: "Invitation resent",
  msp_team_member_added: "Shared team member invited",
  msp_team_member_removed: "Shared team member removed",
  msp_team_member_role_changed: "Shared team role changed",
  msp_team_invite_resent: "Shared team invitation resent",
  msp_team_access_changed: "Shared team access changed",
  member_join_requested: "Access requested",
  member_join_approved: "Access request approved",
  member_join_declined: "Access request declined",
  member_join_notice_acknowledged: "Access decision acknowledged",
  member_domain_joined: "Colleague joined by company email",
  member_identity_linked: "Member confirmed with Microsoft",
  domain_join_mode_changed: "Who can join changed",
  threshold_changed: "Inactivity threshold changed",
  on_premises_logons_imported: "On-premises sign-in dates imported",
  finding_exclusions_changed: "Finding exclusions changed",
  right_size_statement_changed:
    "Unused Microsoft 365 features statement changed",
  currency_changed: "Reporting currency changed",
  renewal_created: "Renewal created",
  renewal_updated: "Renewal updated",
  renewal_deleted: "Renewal deleted",
  leak_alerts_changed: "Leak alerts changed",
  renewal_alerts_changed: "Renewal reminders changed",
  monthly_report_changed: "Monthly report changed",
  email_preference_changed: "Personal email preference changed",
  notification_address_requested: "Shared notification address requested",
  notification_address_verified: "Shared notification address confirmed",
  notification_address_removed: "Shared notification address removed",
  notification_address_preference_changed:
    "Shared notification address email changed",
  current_findings_sent: "Current findings emailed on request",
  email_block_removed: "Blocked address cleared",
  mcp_token_created: "MCP token created",
  mcp_token_revoked: "MCP token revoked",
  dpa_accepted: "Data processing agreement accepted",
  dpa_signed: "Data processing agreement signed",
  branding_updated: "Report branding updated",
  branding_cleared: "Report branding reset",
  trial_reminders_changed: "Trial reminders changed",
  reverse_trial_extended: "Pro trial extended",
  reverse_trial_ended_early: "Pro trial ended early",
  report_share_link_created: "Executive report share link created",
  report_share_link_revoked: "Executive report share link revoked",
  report_recipient_requested: "Finance recipient requested",
  report_recipient_verified: "Finance recipient confirmed",
  report_recipient_removed: "Finance recipient removed",
};

const DETAIL_LABELS: Record<string, string> = {
  findingId: "Finding",
  membershipId: "Member",
  ownerMembershipId: "Owner",
  skuId: "Product",
  monthlyPriceCents: "Monthly price",
  orgRef: "Organization reference",
  inactiveDays: "Inactivity threshold",
  renewalDate: "Renewal date",
  credType: "Credential type",
  grantedTid: "Microsoft tenant ID",
  to: "Workspace",
  appClientId: "Application ID",
  noRoleAssignmentsConfirmed: "No Entra roles confirmed by the Owner",
};

const words = (value: string) =>
  value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());

export const syncStepLabel = (step: string) => {
  const providerMatch = /^(.+)Seats$/.exec(step);
  return (
    SYNC_STEP_LABELS[step] ??
    (providerMatch?.[1] ? `${words(providerMatch[1])} seats` : words(step))
  );
};

export const auditActionLabel = (action: string) =>
  ACTION_LABELS[action] ?? words(action);

export const auditDetailLabel = (key: string) =>
  DETAIL_LABELS[key] ?? words(key);
