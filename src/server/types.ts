/** Shared domain types stored in jsonb columns and passed through the sync pipeline. */

export type MembershipRole = "owner" | "admin" | "viewer";

/** How verified colleagues on a workspace's email domain get in. */
export type DomainJoinMode = "off" | "approval" | "auto";

export type JoinRequestStatus = "pending" | "approved" | "declined";

/** Billing term of a Microsoft SKU for renewal planning; monthly is NCE month to month. */
export type RenewalTerm = "annual" | "monthly";

export type FindingStatus = "open" | "acknowledged" | "resolved";

export type SyncRunStatus = "running" | "success" | "partial" | "failed";

/** Historical column type, read-only. Legacy subscription.status values still stored in old rows. */
export type SubscriptionStatus =
  | "active"
  | "trialing"
  | "past_due"
  | "canceled"
  | "unpaid"
  | "incomplete"
  | "incomplete_expired"
  | "paused";

/** Paid hosted plans. A workspace without an entitlement row is on Free. */
export type PaidPlan = "pro" | "msp" | "enterprise";

/** Plans that belong to an account and cover several workspaces. */
export type AccountPlan = Exclude<PaidPlan, "pro">;

/** Roles of the shared team; owner stays with each workspace. */
export type TeamRole = "viewer" | "admin";

/** Who granted a paid plan. "comped" is set by hand and never by a webhook. */
export type EntitlementSource = "marketplace" | "polar" | "comped";

/** Provider-neutral lifecycle of an entitlement row. */
export type EntitlementStatus =
  "trialing" | "active" | "past_due" | "canceled" | "suspended";

/** Payment providers that deliver webhooks into billing_events. */
export type BillingProvider = "marketplace" | "polar";

/** What the mail provider reports about a message after it accepted it. */
export type DeliveryStatus =
  | "accepted"
  | "delivered"
  | "delayed"
  | "failed"
  | "bounced"
  | "suppressed"
  | "complained";

/** The permanent failures: the address is not mailed again. */
export type EmailBlockReason = "bounced" | "suppressed" | "complained";

/** Historical column type, read-only. Legacy recurring interval still referenced by the schema. */
export type PlanInterval = "month" | "year";

export type UserLicense = {
  skuId: string;
  /** The subscribed SKU includes Microsoft 365 Copilot, possibly in a suite. */
  copilotEntitled?: true;
  /** Group object id when the license is inherited via group-based licensing, null when direct. */
  assignedByGroup: string | null;
  /** All assignment paths. Null denotes direct assignment. */
  assignedVia?: (string | null)[];
  disabledPlans: string[];
  state: string;
  /** Most recent Graph assignment-state update across paths, when available. */
  assignmentUpdatedAt?: string;
  /**
   * Graph returned no licenseAssignmentStates for the user, so whether the
   * license is direct or comes through a group is unknown. Reclaim never
   * treats such a license as direct.
   */
  pathUnknown?: true;
};

export type ReclaimBatchStatus =
  | "pending_approval"
  | "approved"
  | "rejected"
  | "cancelled"
  | "running"
  | "done";

export type ReclaimActionStatus =
  | "queued"
  | "removing"
  | "removed"
  | "failed"
  | "skipped"
  | "cancelled"
  | "restoring"
  | "restored"
  | "restore_failed";

/** A license a reclaim request asks to remove, priced when requested. */
export type ReclaimLicense = {
  skuId: string;
  name?: string;
  monthlyCents: number;
  /** The finding that priced this license, for the savings ledger. */
  findingId?: string;
  rule?: WasteRuleId;
};

/** A license as Microsoft held it right before removal. */
export type RemovedLicense = { skuId: string; disabledPlans: string[] };

export type ActivitySignal = "full" | "none" | "unknown";

/** ISO date (yyyy-mm-dd) of the last activity per workload, null when never active. */
export type WorkloadActivity = {
  exchange: string | null;
  oneDrive: string | null;
  sharePoint: string | null;
  teams: string | null;
  copilot: string | null;
  /** Undefined for reports without per-app coverage. Null means no in-app usage. */
  copilotInApp?: string | null;
  copilotChat?: string | null;
  copilotHasPerAppSignal?: boolean;
  /** No matching usage row in the CSV snapshot, distinct from a blank date. */
  csvUsageMissing?: boolean;
  /** Account is synced from on-premises AD, whose logons Microsoft 365 cannot see. */
  onPremisesSynced?: boolean;
  /** ISO date of the last on-premises AD sign-in, from an admin's import. */
  onPremisesLastLogon?: string;
};

/**
 * Per-user usage signals joined from Microsoft 365 reports for right-sizing.
 * Stores counts, flags and dates only; missing or concealed rows stay null.
 */
export type UsageProfile = {
  desktopActivations: number | null;
  desktopAppUse: boolean | null;
  appLastActivity: string | null;
  mailboxBytes: number | null;
  hasArchive: boolean | null;
  recipientType: string | null;
  /** Latest observation date across available reports (legacy fallback when per-report dates are absent). */
  observedAt: string | null;
  /** Per-report ISO observation dates (yyyy-mm-dd); retained unchanged when a report fails. */
  activationsObservedAt?: string | null;
  appUsageObservedAt?: string | null;
  mailboxObservedAt?: string | null;
};

/** Capability groups an admin may mark as unused organization-wide for E5 -> E3 right-sizing. */
export type RightSizeCapabilityGroup =
  | "teams_phone"
  | "power_bi_pro"
  | "advanced_security"
  | "advanced_compliance"
  | "e5_productivity";

export type SyncStep = {
  step:
    | "subscribedSkus"
    | "subscriptions"
    | "reportSettings"
    | "users"
    | "groupClassification"
    | "signInActivity"
    | "usageReports"
    | "copilotUsage"
    | "activationsReport"
    | "m365AppUsage"
    | "mailboxUsage"
    | "adobeUsers"
    | "zoomSeats"
    | "slackSeats"
    | "atlassianSeats"
    | "githubSeats"
    | "salesforceSeats"
    | "openaiSeats"
    | "anthropicSeats"
    | "chatgptSeats"
    | "claudeSeats"
    | "openaiSpend"
    | "anthropicSpend"
    | "wasteAnalysis";
  status: "ok" | "warning" | "failed" | "skipped";
  message?: string;
  count?: number;
  /** Wall-clock time of the step; absent on runs recorded before it existed. */
  durationMs?: number;
};

export type WasteRuleId =
  | "disabled_account_with_license"
  | "never_active"
  | "inactive_90d"
  | "shelfware"
  | "copilot_unused"
  | "copilot_chat_only"
  | "licensed_guest"
  | "adobe_disabled_in_entra"
  | "adobe_orphaned"
  | "saas_disabled_in_entra"
  | "saas_orphaned"
  | "saas_inactive"
  | "overlapping_licenses"
  | "service_plans_disabled"
  | "right_size";

/**
 * Connectors built on the generic SaaS framework (Adobe predates it).
 * API connectors authenticate with stored
 * credentials; chatgpt/claude are CSV-import connectors with no API client.
 */
export type SaasProvider =
  | "zoom"
  | "slack"
  | "atlassian"
  | "github"
  | "salesforce"
  | "openai"
  | "anthropic"
  | "chatgpt"
  | "claude";

/** One seat in a connected SaaS product, normalized across providers. */
export type SaasSeat = {
  email: string;
  displayName: string | null;
  /** "active" or a provider-specific non-active state. */
  status: string;
  /** Paid products/plans held by this seat, priced via <provider>:<product>. */
  products: string[];
  /** Last sign-in/activity, null when the provider exposes no signal. */
  lastActiveAt: Date | null;
  /** When the provider assigned the seat, if available. */
  assignedAt?: Date | null;
};

/** One day of API spend for an AI connector, in USD cents as billed. */
export type AiSpendRow = {
  /** ISO date (yyyy-mm-dd), UTC bucket day. */
  day: string;
  /** Model / line item as reported by the provider. */
  category: string;
  amountCents: number;
};

/** Human workflow layered over an automatically detected finding. */
export type RemediationStatus =
  "unassigned" | "planned" | "requested" | "in_progress";

/** One Adobe Admin Console user as returned by the User Management API. */
export type AdobeUser = {
  email: string;
  status: string;
  /** Product profile group names: the billable entitlements. */
  products: string[];
};

export type AuditAction =
  | "export_metering_csv"
  | "metering_apps_changed"
  | "metering_collector_downloaded"
  | "metering_collector_created"
  | "metering_collector_updated"
  | "export_findings_csv"
  | "export_licenses_csv"
  | "export_remediation"
  | "price_updated"
  | "member_added"
  | "member_removed"
  | "member_role_changed"
  | "finding_status_changed"
  | "usage_outage_backfilled"
  | "finding_workflow_updated"
  | "sync_triggered"
  | "currency_changed"
  | "adobe_connected"
  | "adobe_disconnected"
  | "microsoft_connected"
  | "microsoft_approval_link_created"
  | "microsoft_approval_link_revoked"
  | "microsoft_connected_by_approval"
  | "microsoft_disconnected"
  | "microsoft_auto_disconnected"
  | "connector_connected"
  | "reclaim_connected"
  | "reclaim_disconnected"
  | "reclaim_approval_mode_changed"
  | "reclaim_requested"
  | "reclaim_policy_created"
  | "reclaim_policy_updated"
  | "reclaim_policy_deleted"
  | "reclaim_policy_dry_run"
  | "reclaim_approved"
  | "reclaim_rejected"
  | "reclaim_cancelled"
  | "reclaim_executed"
  | "reclaim_undone"
  | "connector_disconnected"
  | "workspace_switched"
  | "invite_resent"
  | "export_report"
  | "export_executive_report"
  | "threshold_changed"
  | "finding_exclusions_changed"
  | "right_size_statement_changed"
  | "findings_bulk_updated"
  | "export_pricebook_csv"
  | "prices_imported"
  | "seats_imported"
  | "seats_import_cleared"
  | "on_premises_logons_imported"
  | "renewal_created"
  | "renewal_updated"
  | "renewal_deleted"
  | "renewal_alerts_changed"
  | "renewal_buffer_changed"
  | "renewal_sku_term_changed"
  | "export_renewal_ics"
  | "export_audit_log_csv"
  | "leak_alerts_changed"
  | "chat_integration_changed"
  | "monthly_report_changed"
  | "email_preference_changed"
  | "tour_done"
  | "tour_reset"
  | "checkout_started"
  | "subscription_activated"
  | "subscription_updated"
  | "subscription_canceled"
  | "billing_portal_opened"
  | "trial_reminders_changed"
  | "msp_account_created"
  | "msp_workspace_attached"
  | "msp_workspace_detached"
  | "msp_checkout_started"
  | "msp_team_member_added"
  | "msp_team_member_removed"
  | "msp_team_member_role_changed"
  | "msp_team_invite_resent"
  | "msp_team_access_changed"
  | "reverse_trial_extended"
  | "reverse_trial_ended_early"
  | "mcp_token_created"
  | "mcp_token_revoked"
  | "dpa_accepted"
  | "dpa_signed"
  | "branding_updated"
  | "branding_cleared"
  | "msp_billing_portal_opened"
  | "msp_subscription_activated"
  | "msp_subscription_updated"
  | "msp_subscription_canceled"
  | "member_join_requested"
  | "member_join_approved"
  | "member_join_declined"
  | "member_join_notice_acknowledged"
  | "member_domain_joined"
  | "domain_join_mode_changed"
  | "member_identity_linked"
  | "notification_address_requested"
  | "notification_address_verified"
  | "notification_address_removed"
  | "notification_address_preference_changed"
  | "current_findings_sent"
  | "email_block_removed"
  | "report_share_link_created"
  | "report_share_link_revoked"
  | "report_recipient_requested"
  | "report_recipient_verified"
  | "report_recipient_removed";

/** A live share link renders current data; a snapshot freezes it at creation. */
export type ShareLinkMode = "live" | "snapshot";
/** Who a report recipient is. Only "finance" has a product surface today. */
export type ReportRecipientKind = "finance" | "client";

/** Aggregate counts captured when user identities are concealed in usage reports. */
export type AggregateUsage = {
  /** Rows in the usage report with no activity in the period. */
  inactiveCount: number;
  totalCount: number;
};

export type SavingsReason =
  "license_removed" | "seats_reduced" | "license_right_sized";
export type ResolutionReason =
  | SavingsReason
  | "excluded"
  | "threshold_changed"
  | "activity_resumed"
  | "seats_assigned"
  | "source_removed"
  | "price_changed"
  | "other";
