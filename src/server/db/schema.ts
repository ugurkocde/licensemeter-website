import { sql } from "drizzle-orm";
import { GROUP_KINDS } from "~/lib/licenseGroups";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import type {
  AggregateUsage,
  AuditAction,
  BillingProvider,
  DeliveryStatus,
  DomainJoinMode,
  EmailBlockReason,
  EntitlementSource,
  EntitlementStatus,
  FindingStatus,
  ResolutionReason,
  RightSizeCapabilityGroup,
  SavingsReason,
  JoinRequestStatus,
  MembershipRole,
  ReclaimActionStatus,
  ReclaimBatchStatus,
  ReclaimLicense,
  RemovedLicense,
  RemediationStatus,
  RenewalTerm,
  ReportRecipientKind,
  ShareLinkMode,
  PaidPlan,
  TeamRole,
  PlanInterval,
  SaasProvider,
  SubscriptionStatus,
  SyncRunStatus,
  SyncStep,
  UsageProfile,
  UserLicense,
  WasteRuleId,
  WorkloadActivity,
  ActivitySignal,
} from "~/server/types";

/** Historical MSP billing records retained for database compatibility. Unused by the free service. */
export const mspAccounts = pgTable(
  "msp_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name"),
    /** Entra object id of the creator who owns and manages this MSP account. */
    ownerOid: text("owner_oid"),
    /** Cached subscription status, mirrored from the webhook (same shape as tenants'). */
    subscriptionStatus: text("subscription_status").$type<SubscriptionStatus>(),
    /** Cached current_period_end; the paid-access horizon. Null on trial. */
    paidUntil: timestamp("paid_until", { withTimezone: true }),
    /** Comp / grandfather flag, NEVER written by the webhook. Set => always entitled. */
    compedAt: timestamp("comped_at", { withTimezone: true }),
    /** Billing interval of the quantity subscription; nullable so an unmapped price is never coerced. */
    interval: text("interval").$type<PlanInterval>(),
    /** Cached current_period_end of the quantity subscription, mirrored from the webhook. */
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    /** Connected client tenants billed = subscription quantity, mirrored from the webhook. */
    quantity: integer("quantity").notNull().default(0),
    /** event.created of the last applied webhook; gates stale out-of-order writes. */
    lastEventAt: timestamp("last_event_at", { withTimezone: true }),
    /**
     * White-label report branding of the MSP account. Applied to the PDF report
     * of every client workspace attached to this account. Logo is a PNG or JPEG
     * data URL. A workspace outside an MSP account carries its own marks on the
     * tenants row instead.
     */
    brandName: text("brand_name"),
    brandColor: text("brand_color"),
    brandLogo: text("brand_logo"),
    brandFooter: text("brand_footer"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check(
      "msp_accounts_brand_color_hex",
      sql`${t.brandColor} is null or ${t.brandColor} ~ '^#[0-9a-fA-F]{6}$'`,
    ),
    // Keeps an uploaded logo small enough to inline into every PDF render.
    check(
      "msp_accounts_brand_footer_size",
      sql`${t.brandFooter} is null or length(${t.brandFooter}) <= 280`,
    ),
    check(
      "msp_accounts_brand_logo_size",
      sql`${t.brandLogo} is null or length(${t.brandLogo}) <= 400000`,
    ),
    // One MSP account per owner (by either identity): the application enforces
    // "one account per owner" via onConflictDoNothing + re-read, but a unique
    // index is the DB backstop so a concurrent double-create can't slip two
    // accounts past the read-then-insert race. Unassigned owners cannot authenticate.
    uniqueIndex("msp_accounts_owner_oid_idx")
      .on(t.ownerOid)
      .where(sql`${t.ownerOid} is not null`),
    check("msp_accounts_quantity_nonneg", sql`${t.quantity} >= 0`),
  ],
);

/** A full MSP account row, passed around by value. */
export type MspAccountRow = typeof mspAccounts.$inferSelect;

/**
 * The shared team of an MSP or Enterprise account: one invitation that opens
 * every workspace the plan covers. Each person is mirrored into `memberships`
 * (msp_team_member_id) by server/billing/mspTeam.ts, so access checks, emails
 * and approvals keep reading one table. Never an owner role: a team member
 * must not be able to delete a client's workspace.
 */
export const mspTeamMembers = pgTable(
  "msp_team_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    mspAccountId: uuid("msp_account_id")
      .notNull()
      .references(() => mspAccounts.id, { onDelete: "cascade" }),
    /** Always stored lower-case. */
    email: text("email").notNull(),
    name: text("name"),
    role: text("role").$type<TeamRole>().notNull().default("viewer"),
    /** Entra object id; null until the invited person signs in. */
    oid: text("oid"),
    /**
     * Entra tenant of the account owner who sent the invitation. A colleague
     * from the same tenant may claim it by UPN; anyone else needs an email
     * Microsoft vouches for. Null when the owner uses a personal account.
     */
    homeTid: text("home_tid"),
    /** Restarted by a resend; an unclaimed invitation expires. */
    invitedAt: timestamp("invited_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("msp_team_members_account_email_idx").on(
      t.mspAccountId,
      t.email,
    ),
    check("msp_team_members_role_check", sql`${t.role} in ('viewer', 'admin')`),
    check("msp_team_members_email_lower", sql`${t.email} = lower(${t.email})`),
  ],
).enableRLS();

/** One row per connected Microsoft 365 tenant (the unit of isolation everywhere). */
export const tenants = pgTable(
  "tenants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /**
     * Entra tenant id (tid claim). A workspace can exist before a Microsoft
     * tenant is connected. Set when an msConnections row is added
     * (managed callback or BYO save); the Graph auth key, not the workspace key.
     */
    tid: text("tid"),
    name: text("name"),
    currency: text("currency").notNull().default("EUR"),
    /** EUR catalog-price multiplier for this reporting currency, in parts per million. */
    currencyRatePpm: integer("currency_rate_ppm").notNull().default(1_000_000),
    /**
     * Verified corporate email domain that may auto-join this workspace
     * (app-level domain JIT). Null for consumer/personal workspaces, so no one
     * auto-joins them. Set when the first corporate-domain user provisions it.
     */
    domain: text("domain"),
    /**
     * Legacy flag, superseded by domainJoinMode. Kept so historical rows and
     * older deployments stay readable; no code reads or writes it anymore.
     */
    allowDomainJoin: boolean("allow_domain_join").notNull().default(false),
    /**
     * How verified colleagues on this workspace's domain get in: 'approval'
     * (they request access and an owner or admin approves), 'auto' (they join
     * as viewer on sign-in) or 'off' (invite only). Replaces allowDomainJoin,
     * which is kept for history and no longer read. Only the oldest workspace
     * holding a domain is ever consulted; see server/domainJoin.ts.
     */
    domainJoinMode: text("domain_join_mode")
      .$type<DomainJoinMode>()
      .notNull()
      .default("approval"),
    /**
     * Whether the shared team of the attached MSP or Enterprise account may
     * open this workspace. Any owner of the workspace can switch it off.
     */
    mspTeamAccess: boolean("msp_team_access").notNull().default(true),
    /** Capabilities discovered during sync; null until first sync. */
    concealedNames: boolean("concealed_names"),
    hasP1: boolean("has_p1"),
    /** Per-workspace inactivity threshold for the inactive-users rule. */
    inactiveDays: integer("inactive_days").notNull().default(90),
    /**
     * Admin globs (`*` wildcard, matched against UPN or display name) for
     * accounts kept out of per-user findings, such as service or room accounts.
     */
    findingExclusions: text("finding_exclusions")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /**
     * E5 capability groups an admin stated the organization does not use
     * (teams_phone, power_bi_pro, advanced_security, advanced_compliance,
     * e5_productivity).
     */
    rightSizeUnusedFeatures: text("right_size_unused_features")
      .array()
      .$type<RightSizeCapabilityGroup[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    /**
     * Deprecated compatibility field. New code reads vendorRenewals. Keep for
     * one deploy after the multi-vendor cutover, then drop in a contract
     * migration once no running application version selects it.
     */
    renewalDate: date("renewal_date"),
    /** Immediate email when a sync inserts new offboarding-leak findings. */
    leakAlerts: boolean("leak_alerts").notNull().default(true),
    /** Monthly PDF waste report to owners/admins (QBR deliverable). */
    monthlyReport: boolean("monthly_report").notNull().default(false),
    /**
     * Workspace switch for renewal reminders. Which SKUs a reminder may cover
     * is decided per SKU by renewalSkuTerms (see renewalAlertsApply).
     */
    renewalAlerts: boolean("renewal_alerts").notNull().default(true),
    /**
     * When the weekly digest announced the reverse trial to this workspace.
     * The announcement goes out once; null until then.
     */
    trialAnnouncedAt: timestamp("trial_announced_at", { withTimezone: true }),
    /**
     * Headroom kept on top of active seats when the renewal savings plan
     * recommends a seat count, in percent.
     */
    renewalBufferPct: integer("renewal_buffer_pct").notNull().default(5),
    /** Signal quality from the last sync; lets price edits re-run analysis offline. */
    activitySignal: text("activity_signal").$type<ActivitySignal>(),
    copilotSignal: text("copilot_signal").$type<
      "per-user" | "aggregate" | "none"
    >(),
    /** A fetch failed or a previously populated report had no usable rows. */
    usageReportUnavailable: boolean("usage_report_unavailable"),
    copilotReportUnavailable: boolean("copilot_report_unavailable"),
    usageAggregate: jsonb("usage_aggregate").$type<AggregateUsage>(),
    copilotAggregate: jsonb("copilot_aggregate").$type<AggregateUsage>(),
    isDemo: boolean("is_demo").notNull().default(false),
    consentedAt: timestamp("consented_at", { withTimezone: true }),
    /**
     * Historical billing fields retained for database compatibility.
     * No new trial timestamps are written and none of these fields restrict access.
     */
    trialStartedAt: timestamp("trial_started_at", { withTimezone: true }),
    /** Cached subscription status, mirrored from the webhook. */
    subscriptionStatus: text("subscription_status").$type<SubscriptionStatus>(),
    /** Cached current_period_end; the paid-access horizon. Null on trial. */
    paidUntil: timestamp("paid_until", { withTimezone: true }),
    /** Comp / grandfather flag, NEVER written by the webhook. Set => always entitled. */
    compedAt: timestamp("comped_at", { withTimezone: true }),
    /** Suppressible trial-reminder nudges to owners/admins (one-click unsubscribe). */
    trialReminders: boolean("trial_reminders").notNull().default(true),
    /**
     * Owning MSP account, when this workspace is billed under an MSP's single
     * quantity subscription instead of its own per-workspace subscription. Null
     * for every self-serve workspace (the default), so the existing single-tenant
     * billing/entitlement path is unchanged. onDelete "set null" so deleting an
     * MSP account drops its client tenants back to the standalone path rather
     * than cascading them away. TODO(phase-2): stamped when a tenant is attached
     * to an MSP portfolio.
     */
    mspAccountId: uuid("msp_account_id").references(() => mspAccounts.id, {
      onDelete: "set null",
    }),
    /**
     * White-label report branding of a standalone workspace (Pro plan, or a
     * self-hosted install). Applied to this workspace's PDF reports while it is
     * not attached to an MSP account; attached workspaces take the account's
     * marks instead. Logo is a PNG or JPEG data URL.
     */
    brandName: text("brand_name"),
    brandColor: text("brand_color"),
    brandLogo: text("brand_logo"),
    brandFooter: text("brand_footer"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // Partial-unique: one workspace per connected Entra tenant, but many
    // workspaces may have a null tid (not yet connected to Microsoft).
    uniqueIndex("tenants_tid_idx")
      .on(t.tid)
      .where(sql`${t.tid} is not null`),
    // Domain-JIT lookup: find the joinable workspace for a verified email domain.
    index("tenants_domain_idx")
      .on(t.domain)
      .where(sql`${t.domain} is not null`),
    // Portfolio lookup: find every client workspace owned by an MSP account.
    index("tenants_msp_account_idx")
      .on(t.mspAccountId)
      .where(sql`${t.mspAccountId} is not null`),
    check(
      "tenants_currency_supported",
      sql`${t.currency} in ('EUR', 'USD', 'GBP', 'CHF', 'CAD', 'AUD', 'DKK', 'NOK', 'SEK', 'PLN', 'CZK')`,
    ),
    check("tenants_currency_rate_positive", sql`${t.currencyRatePpm} > 0`),
    check(
      "tenants_renewal_buffer_pct_range",
      sql`${t.renewalBufferPct} between 0 and 50`,
    ),
    check(
      "tenants_domain_join_mode_check",
      sql`${t.domainJoinMode} in ('off', 'approval', 'auto')`,
    ),
    check(
      "tenants_brand_color_hex",
      sql`${t.brandColor} is null or ${t.brandColor} ~ '^#[0-9a-fA-F]{6}$'`,
    ),
    // Keeps an uploaded logo small enough to inline into every PDF render.
    check(
      "tenants_brand_footer_size",
      sql`${t.brandFooter} is null or length(${t.brandFooter}) <= 280`,
    ),
    check(
      "tenants_brand_logo_size",
      sql`${t.brandLogo} is null or length(${t.brandLogo}) <= 400000`,
    ),
  ],
);

/** A full tenant row, for code that passes tenants around by value. */
export type TenantRow = typeof tenants.$inferSelect;

export const chatIntegrations = pgTable(
  "chat_integrations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    provider: text("provider", {
      enum: ["teams", "slack", "webhook"],
    }).notNull(),
    signingSecretEnc: text("signing_secret_enc"),
    version: uuid("version").defaultRandom().notNull(),
    webhookUrlEnc: text("webhook_url_enc").notNull(),
    urlHint: text("url_hint").notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    wasteAlerts: boolean("waste_alerts").default(true).notNull(),
    reclaimApprovals: boolean("reclaim_approvals").default(true).notNull(),
    wasteMinMonthlyCents: integer("waste_min_monthly_cents"),
    lastDeliveryAt: timestamp("last_delivery_at", { withTimezone: true }),
    lastDeliveryOk: boolean("last_delivery_ok"),
    lastDeliveryError: text("last_delivery_error"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("chat_integrations_tenant_provider_unique").on(
      t.tenantId,
      t.provider,
    ),
    check(
      "chat_integrations_provider_check",
      sql`${t.provider} in ('teams', 'slack', 'webhook')`,
    ),
    check(
      "chat_integrations_signing_secret_check",
      sql`${t.provider} <> 'webhook' or ${t.signingSecretEnc} is not null`,
    ),
    check(
      "chat_integrations_waste_min_nonneg",
      sql`${t.wasteMinMonthlyCents} >= 0`,
    ),
  ],
).enableRLS();

/** Durable outbound delivery ledger. Payloads contain aggregates, never user identities. */
export const chatDeliveries = pgTable(
  "chat_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    integrationId: uuid("integration_id")
      .notNull()
      .references(() => chatIntegrations.id, { onDelete: "cascade" }),
    destinationVersion: uuid("destination_version").notNull(),
    eventKey: text("event_key").notNull(),
    eventType: text("event_type", {
      enum: ["waste", "reclaim", "test"],
    }).notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: text("status", {
      enum: ["pending", "sending", "delivered", "failed", "cancelled"],
    })
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    leaseToken: uuid("lease_token"),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("chat_deliveries_event_unique").on(t.integrationId, t.eventKey),
    index("chat_deliveries_due_idx").on(t.status, t.nextAttemptAt),
    index("chat_deliveries_tenant_created_idx").on(t.tenantId, t.createdAt),
    check(
      "chat_deliveries_status_check",
      sql`${t.status} in ('pending', 'sending', 'delivered', 'failed', 'cancelled')`,
    ),
    check(
      "chat_deliveries_event_check",
      sql`${t.eventType} in ('waste', 'reclaim', 'test')`,
    ),
    check("chat_deliveries_attempts_check", sql`${t.attempts} >= 0`),
  ],
).enableRLS();

/**
 * One row per workspace that has a Microsoft 365 connection. Decouples the
 * Microsoft tenant (the Graph data connector) from the workspace identity:
 *
 *  - mode='managed': admin-consent to LicenseMeter's central multi-tenant app;
 *    authenticates with the env CONNECTOR_CLIENT_ID/SECRET keyed by tid. No
 *    per-workspace credentials are stored.
 *  - mode='byo': the customer's own Entra app registration. The client secret
 *    OR the certificate private key (PEM) is stored AES-256-GCM encrypted at
 *    rest (same AUTH_SECRET-derived helper as adobe/saas connections).
 *
 * Both modes feed the same sync pipeline; appClientForTenant branches on mode.
 */
export const msConnections = pgTable(
  "ms_connections",
  {
    tenantId: uuid("tenant_id")
      .primaryKey()
      .references(() => tenants.id, { onDelete: "cascade" }),
    mode: text("mode").$type<"managed" | "byo">().notNull(),
    /** Entra tenant id (tid) this connection authenticates against. */
    tid: text("tid").notNull(),
    /** BYO only: the customer's app (client) id. Null for managed (uses env). */
    appClientId: text("app_client_id"),
    /** BYO only: 'secret' or 'cert'. Null for managed. */
    credType: text("cred_type").$type<"secret" | "cert">(),
    /** BYO only: AES-256-GCM of the client secret OR certificate private key. */
    secretEnc: text("secret_enc"),
    /** BYO/cert only: certificate thumbprint (hex), needed by MSAL clientCertificate. */
    certThumbprint: text("cert_thumbprint"),
    /** BYO/secret only: client-secret expiry, for the pre-expiry warning. */
    secretExpiresAt: timestamp("secret_expires_at", { withTimezone: true }),
    /** Last successful test-connection (roles-claim check). */
    lastVerifiedAt: timestamp("last_verified_at", { withTimezone: true }),
    /** Last test-connection / app-only auth failure, redacted; null when healthy. */
    lastVerifyError: text("last_verify_error"),
    /**
     * Regenerated on every connect and credential replacement. A sync only
     * writes data read under the generation that is still current (see
     * connectorPurge), so a disconnect and reconnect is always a change.
     */
    generation: uuid("generation").notNull().defaultRandom(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check("ms_connections_mode_check", sql`${t.mode} in ('managed', 'byo')`),
    // Dual-mode column invariant, mirrored from the write paths: byo stores its
    // own credential triplet; managed authenticates via the env app and stores
    // none of it.
    check(
      "ms_connections_mode_columns_check",
      sql`(${t.mode} = 'byo' and ${t.appClientId} is not null and ${t.credType} is not null and ${t.secretEnc} is not null) or (${t.mode} = 'managed' and ${t.appClientId} is null and ${t.credType} is null and ${t.secretEnc} is null)`,
    ),
    // One Microsoft tenant belongs to at most one workspace: the atomic
    // backstop behind the application-level steal guard in connectMicrosoftByo.
    uniqueIndex("ms_connections_tid_idx").on(t.tid),
  ],
);

/** A full Microsoft connection row, passed around by value. */
export type MsConnectionRow = typeof msConnections.$inferSelect;

/**
 * Separate opt-in and consent: the base Microsoft connector never gains Intune
 * scopes. Only settings are stored; device results are read live from Graph.
 */
export const meteringConnections = pgTable(
  "metering_connections",
  {
    tenantId: uuid("tenant_id")
      .primaryKey()
      .references(() => tenants.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom().unique(),
    tid: text("tid").notNull(),
    consentedAt: timestamp("consented_at", { withTimezone: true }),
    scriptId: text("script_id"),
    scriptName: text("script_name"),
    inactivityDays: integer("inactivity_days").notNull().default(60),
    revision: integer("revision").notNull().default(0),
    /** Catalog entry ids the admin chose not to meter. */
    excludedApps: jsonb("excluded_apps")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** Program files an admin entered for an app, by catalog entry id. */
    programOverrides: jsonb("program_overrides")
      .$type<Record<string, string[]>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    /** Program lists of the latest generated collector versions, newest first. */
    collectors: jsonb("collectors")
      .$type<{ id: string; programs: string[]; at: string }[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check("metering_inactivity_days", sql`${t.inactivityDays} in (30, 60, 90)`),
  ],
).enableRLS();

export const meteringConsentStates = pgTable(
  "metering_consent_states",
  {
    state: uuid("state").primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => meteringConnections.id, { onDelete: "cascade" }),
    oid: text("oid").notNull(),
    tid: text("tid").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("metering_consent_states_tenant_idx").on(t.tenantId),
    index("metering_consent_states_connection_idx").on(t.connectionId),
  ],
).enableRLS();

/**
 * Separate opt-in write access for one-click reclaim (Pro). The base Microsoft
 * connector stays read-only; only this app holds the license write permission.
 *
 *  - mode='managed': admin consent to LicenseMeter's reclaim app
 *    (RECLAIM_CLIENT_ID). No credential is stored.
 *  - mode='byo': the customer's own Entra app with only the license write
 *    permission. The client secret or certificate private key is stored
 *    AES-256-GCM encrypted, like the BYO connector credential.
 *
 * consentedAt is set only after a token for this tenant proved the permission.
 */
export const reclaimConnections = pgTable(
  "reclaim_connections",
  {
    tenantId: uuid("tenant_id")
      .primaryKey()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** Changes on every reconnect, so an old consent callback cannot bind. */
    id: uuid("id").notNull().defaultRandom().unique(),
    mode: text("mode").$type<"managed" | "byo">().notNull(),
    tid: text("tid").notNull(),
    appClientId: text("app_client_id"),
    credType: text("cred_type").$type<"secret" | "cert">(),
    secretEnc: text("secret_enc"),
    certThumbprint: text("cert_thumbprint"),
    secretExpiresAt: timestamp("secret_expires_at", { withTimezone: true }),
    /** Who must sign off a reclaim request before it runs. */
    approvalMode: text("approval_mode")
      .$type<"two_person" | "single_admin">()
      .notNull()
      .default("two_person"),
    consentedAt: timestamp("consented_at", { withTimezone: true }),
    lastVerifiedAt: timestamp("last_verified_at", { withTimezone: true }),
    lastVerifyError: text("last_verify_error"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check(
      "reclaim_connections_mode_check",
      sql`${t.mode} in ('managed', 'byo')`,
    ),
    check(
      "reclaim_connections_approval_mode_check",
      sql`${t.approvalMode} in ('two_person', 'single_admin')`,
    ),
    check(
      "reclaim_connections_mode_columns_check",
      sql`(${t.mode} = 'byo' and ${t.appClientId} is not null and ${t.credType} is not null and ${t.secretEnc} is not null) or (${t.mode} = 'managed' and ${t.appClientId} is null and ${t.credType} is null and ${t.secretEnc} is null and ${t.certThumbprint} is null)`,
    ),
  ],
).enableRLS();

export const reclaimConsentStates = pgTable(
  "reclaim_consent_states",
  {
    state: uuid("state").primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => reclaimConnections.id, { onDelete: "cascade" }),
    oid: text("oid").notNull(),
    tid: text("tid").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("reclaim_consent_states_tenant_idx").on(t.tenantId),
    index("reclaim_consent_states_connection_idx").on(t.connectionId),
  ],
).enableRLS();

/**
 * One reclaim request: a set of users whose directly assigned licenses an
 * admin asked to remove. It stores no names or free text. Under 'two_person' a different admin or owner must
 * approve it; the check below makes that a database rule, not only an app
 * rule. The execution and undo columns of reclaim_actions are filled by the
 * removal and undo steps.
 */
export const reclaimPolicies = pgTable(
  "reclaim_policies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(true),
    rule: text("rule").$type<WasteRuleId>().notNull(),
    skuIds: text("sku_ids")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    excludedUserIds: text("excluded_user_ids")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    excludedGroupIds: text("excluded_group_ids")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    mode: text("mode", { enum: ["dry_run", "request"] })
      .notNull()
      .default("dry_run"),
    maxUsers: integer("max_users").notNull(),
    createdByOid: text("created_by_oid").notNull(),
    updatedByOid: text("updated_by_oid").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastDryRunAt: timestamp("last_dry_run_at", { withTimezone: true }),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  },
  (t) => [
    index("reclaim_policies_tenant_idx").on(t.tenantId),
    check(
      "reclaim_policies_rule_check",
      sql`${t.rule} in ('disabled_account_with_license', 'never_active', 'inactive_90d', 'copilot_unused', 'licensed_guest', 'overlapping_licenses')`,
    ),
    check(
      "reclaim_policies_mode_check",
      sql`${t.mode} in ('dry_run', 'request')`,
    ),
    check(
      "reclaim_policies_max_users_check",
      sql`${t.maxUsers} between 1 and 50`,
    ),
  ],
).enableRLS();

export const reclaimBatches = pgTable(
  "reclaim_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    policyId: uuid("policy_id").references(() => reclaimPolicies.id, {
      onDelete: "set null",
    }),
    status: text("status")
      .$type<ReclaimBatchStatus>()
      .notNull()
      .default("pending_approval"),
    /** The rule in force when the request was made; later changes do not apply. */
    approvalMode: text("approval_mode")
      .$type<"two_person" | "single_admin">()
      .notNull(),
    /**
     * Entra object ids of the members who asked and decided; names are
     * looked up from the member list when shown, never stored here.
     * A cancellation by the system (expiry, disconnect) has no decider.
     */
    requestedByOid: text("requested_by_oid").notNull(),
    decidedByOid: text("decided_by_oid"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    seats: integer("seats").notNull(),
    monthlyCents: integer("monthly_cents").notNull(),
    currency: text("currency").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    index("reclaim_batches_tenant_idx").on(t.tenantId, t.createdAt),
    index("reclaim_batches_policy_idx").on(t.policyId),
    check(
      "reclaim_batches_status_check",
      sql`${t.status} in ('pending_approval', 'approved', 'rejected', 'cancelled', 'running', 'done')`,
    ),
    check(
      "reclaim_batches_approval_mode_check",
      sql`${t.approvalMode} in ('two_person', 'single_admin')`,
    ),
    check("reclaim_batches_seats_positive", sql`${t.seats} > 0`),
    check("reclaim_batches_monthly_nonneg", sql`${t.monthlyCents} >= 0`),
    // Anything past approval names who approved it; under two_person that is
    // never the requester.
    check(
      "reclaim_batches_approver_check",
      sql`${t.status} in ('pending_approval', 'rejected', 'cancelled') or (${t.decidedByOid} is not null and (${t.approvalMode} = 'single_admin' or ${t.decidedByOid} <> ${t.requestedByOid}))`,
    ),
  ],
).enableRLS();

export const reclaimPolicyRuns = pgTable(
  "reclaim_policy_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    policyId: uuid("policy_id")
      .notNull()
      .references(() => reclaimPolicies.id, { onDelete: "cascade" }),
    syncRunId: uuid("sync_run_id"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }).notNull(),
    outcome: text("outcome", {
      enum: ["dry_run", "requested", "nothing_to_do", "skipped", "failed"],
    }).notNull(),
    reasonCode: text("reason_code"),
    matchedUsers: integer("matched_users").notNull().default(0),
    readyUsers: integer("ready_users").notNull().default(0),
    seats: integer("seats").notNull().default(0),
    monthlyCents: integer("monthly_cents").notNull().default(0),
    batchId: uuid("batch_id").references(() => reclaimBatches.id, {
      onDelete: "set null",
    }),
    preview: jsonb("preview")
      .$type<
        { graphUserId: string; skuIds: string[]; findingIds: string[] }[]
      >()
      .notNull()
      .default(sql`'[]'::jsonb`),
  },
  (t) => [
    index("reclaim_policy_runs_tenant_idx").on(t.tenantId),
    index("reclaim_policy_runs_policy_started_idx").on(t.policyId, t.startedAt),
    index("reclaim_policy_runs_batch_idx").on(t.batchId),
    index("reclaim_policy_runs_finished_idx").on(t.finishedAt),
    uniqueIndex("reclaim_policy_runs_sync_idx").on(t.policyId, t.syncRunId),
    check(
      "reclaim_policy_runs_outcome_check",
      sql`${t.outcome} in ('dry_run', 'requested', 'nothing_to_do', 'skipped', 'failed')`,
    ),
  ],
).enableRLS();

export const licenseAssigningGroups = pgTable(
  "license_assigning_groups",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    groupId: text("group_id").notNull(),
    kind: text("kind", { enum: GROUP_KINDS }).notNull(),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.groupId] }),
    check(
      "license_assigning_groups_kind_check",
      sql`${t.kind} in ('security', 'microsoft365', 'dynamic', 'on_premises', 'role_assignable', 'mail_enabled', 'unknown')`,
    ),
  ],
).enableRLS();

/** One user in a reclaim request, and what happened to their licenses. */
export const reclaimActions = pgTable(
  "reclaim_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => reclaimBatches.id, { onDelete: "cascade" }),
    findingId: uuid("finding_id").references(() => findings.id, {
      onDelete: "set null",
    }),
    /**
     * The user's Entra object id, the only identity stored: the name is
     * looked up from the synced directory when shown. Retention replaces it
     * with a one-way hash once the action is settled and its undo window
     * has closed.
     */
    graphUserId: text("graph_user_id").notNull(),
    /** The directly assigned licenses to remove, priced when requested. */
    licenses: jsonb("licenses").$type<ReclaimLicense[]>().notNull(),
    monthlyCents: integer("monthly_cents").notNull(),
    status: text("status")
      .$type<ReclaimActionStatus>()
      .notNull()
      .default("queued"),
    /** Short, redacted reason for a skip or failure; never a raw Graph body. */
    error: text("error"),
    /** What Microsoft had right before removal, so undo restores it exactly. */
    removed: jsonb("removed").$type<RemovedLicense[]>(),
    ledgerEntryIds: uuid("ledger_entry_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    executedAt: timestamp("executed_at", { withTimezone: true }),
    undoUntil: timestamp("undo_until", { withTimezone: true }),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
    undoneByOid: text("undone_by_oid"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("reclaim_actions_batch_idx").on(t.batchId),
    index("reclaim_actions_finding_idx").on(t.findingId),
    index("reclaim_actions_tenant_status_idx").on(t.tenantId, t.status),
    // A user is in at most one open request at a time.
    uniqueIndex("reclaim_actions_open_user_idx")
      .on(t.tenantId, t.graphUserId)
      .where(sql`${t.status} in ('queued', 'removing', 'restoring')`),
    check(
      "reclaim_actions_status_check",
      sql`${t.status} in ('queued', 'removing', 'removed', 'failed', 'skipped', 'cancelled', 'restoring', 'restored', 'restore_failed')`,
    ),
    check("reclaim_actions_monthly_nonneg", sql`${t.monthlyCents} >= 0`),
  ],
).enableRLS();

/** Who may sign in to which tenant workspace, and as what. */
export const memberships = pgTable(
  "memberships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** Entra object id; null until an invited email signs in for the first time. */
    oid: text("oid"),
    email: text("email").notNull(),
    name: text("name"),
    role: text("role").$type<MembershipRole>().notNull().default("viewer"),
    /**
     * Set when the shared team of the MSP or Enterprise account put this
     * person here. Leaving the team removes the row through the cascade.
     */
    mspTeamMemberId: uuid("msp_team_member_id").references(
      () => mspTeamMembers.id,
      { onDelete: "cascade" },
    ),
    welcomeTourAt: timestamp("welcome_tour_at", { withTimezone: true }),
    dataTourAt: timestamp("data_tour_at", { withTimezone: true }),
    /**
     * Personal opt-outs for the scheduled emails. The tenant-level switches
     * decide whether the workspace sends an email at all; these only take
     * this one person off the recipient list.
     */
    digestOptOut: boolean("digest_opt_out").notNull().default(false),
    reportOptOut: boolean("report_opt_out").notNull().default(false),
    /** Personal opt-out for the 90, 60 and 30 day renewal reminders. */
    renewalOptOut: boolean("renewal_opt_out").notNull().default(false),
    /** Personal opt-out for the reverse trial emails (start, ending, ended). */
    trialOptOut: boolean("trial_opt_out").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("memberships_tenant_email_idx").on(t.tenantId, t.email),
    index("memberships_oid_idx").on(t.oid),
    index("memberships_msp_team_member_idx").on(t.mspTeamMemberId),
    check(
      "memberships_role_check",
      sql`${t.role} in ('viewer', 'admin', 'owner')`,
    ),
  ],
);

/**
 * A colleague from the workspace's Microsoft tenant or verified email domain
 * asking to get in (approval mode), or the record of one who joined
 * automatically (auto mode, stored as approved). One row per workspace and
 * person (Entra object id), so a repeated sign-in never files a second request
 * or notifies admins again, and a declined or removed person does not come
 * back without an invite.
 */
export const joinRequests = pgTable(
  "join_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** Sign-in email, lowercased. Proven, or the UPN of a same-tenant signer. */
    email: text("email").notNull(),
    /** Entra object id and home tenant of the requester; null on historical requests. */
    oid: text("oid"),
    tid: text("tid"),
    name: text("name"),
    status: text("status")
      .$type<JoinRequestStatus>()
      .notNull()
      .default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    /** Deciding owner/admin; null for automatic joins or once they leave. */
    decidedByMembershipId: uuid("decided_by_membership_id").references(
      () => memberships.id,
      { onDelete: "set null" },
    ),
  },
  (t) => [
    uniqueIndex("join_requests_tenant_oid_idx")
      .on(t.tenantId, t.oid)
      .where(sql`${t.oid} is not null`),
    index("join_requests_tenant_status_idx").on(t.tenantId, t.status),
    index("join_requests_oid_idx").on(t.oid),
    index("join_requests_decided_by_idx").on(t.decidedByMembershipId),
    check(
      "join_requests_status_check",
      sql`${t.status} in ('pending', 'approved', 'declined')`,
    ),
  ],
);

/**
 * Short-lived nonces for the admin-consent redirect, bound to the initiating
 * user (Entra object id) and the workspace the consent was started from. The
 * callback only accepts the browser session of that same user.
 */
export const consentStates = pgTable(
  "consent_states",
  {
    kind: text("kind").$type<"self" | "handoff">().notNull().default("self"),
    state: text("state").primaryKey(),
    /** Entra object id of the initiator. */
    oid: text("oid"),
    /** Initiator's Entra home tenant; required for approval handoffs. */
    tid: text("tid"),
    /** Workspace the consent was started from; checked on callback. */
    tenantId: uuid("tenant_id").references(() => tenants.id, {
      onDelete: "cascade",
    }),
    email: text("email").notNull(),
    name: text("name"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    usedAt: timestamp("used_at", { withTimezone: true }),
  },
  (t) => [
    check("consent_states_kind_check", sql`${t.kind} in ('self', 'handoff')`),
    index("consent_states_tenant_idx").on(t.tenantId),
  ],
);

/** Latest subscribedSkus snapshot per tenant. */
export const tenantSkus = pgTable(
  "tenant_skus",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    skuId: text("sku_id").notNull(),
    skuPartNumber: text("sku_part_number").notNull(),
    displayName: text("display_name"),
    prepaidEnabled: integer("prepaid_enabled").notNull().default(0),
    prepaidSuspended: integer("prepaid_suspended").notNull().default(0),
    prepaidWarning: integer("prepaid_warning").notNull().default(0),
    consumedUnits: integer("consumed_units").notNull().default(0),
    /** Enabled trial seats (from /directory/subscriptions) inside prepaidEnabled. */
    trialUnits: integer("trial_units").notNull().default(0),
    /** Renewal of the paid seats, or the trial end for a SKU only on trial. */
    nextLifecycleAt: timestamp("next_lifecycle_at", { withTimezone: true }),
    /** Paid seats renewing on that UTC date, null until subscription data is available. */
    renewingSeats: integer("renewing_seats"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.skuId] })],
);

/** Latest directory + activity snapshot per user per tenant. */
export const tenantUsers = pgTable(
  "tenant_users",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    graphId: text("graph_id").notNull(),
    upn: text("upn").notNull(),
    /**
     * Primary mail and smtp proxy addresses besides the UPN, lowercased, so
     * connector seats on an alias correlate in every analysis, not only in
     * the sync that pulled them. Empty for CSV-imported directories.
     */
    mailAliases: text("mail_aliases")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    displayName: text("display_name"),
    accountEnabled: boolean("account_enabled").notNull().default(true),
    userType: text("user_type"),
    createdDateTime: timestamp("created_date_time", { withTimezone: true }),
    lastInteractiveSignIn: timestamp("last_interactive_sign_in", {
      withTimezone: true,
    }),
    lastNonInteractiveSignIn: timestamp("last_non_interactive_sign_in", {
      withTimezone: true,
    }),
    /** Max across sign-ins and workload activity; the signal waste rules use. */
    lastActivity: timestamp("last_activity", { withTimezone: true }),
    workloadActivity: jsonb("workload_activity").$type<WorkloadActivity>(),
    usageProfile: jsonb("usage_profile").$type<UsageProfile>(),
    licenses: jsonb("licenses").$type<UserLicense[]>().notNull().default([]),
    syncedAt: timestamp("synced_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.graphId] }),
    index("tenant_users_upn_idx").on(t.tenantId, t.upn),
  ],
);

/** Editable monthly price per SKU per tenant; prefilled from the static catalog. */
export const priceBook = pgTable(
  "price_book",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    skuId: text("sku_id").notNull(),
    monthlyPriceCents: integer("monthly_price_cents").notNull().default(0),
    /** "default" = catalog estimate, "custom" = entered by the customer. */
    source: text("source")
      .$type<"default" | "custom">()
      .notNull()
      .default("default"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.skuId] }),
    check("price_book_monthly_price_nonneg", sql`${t.monthlyPriceCents} >= 0`),
  ],
);

export const findings = pgTable(
  "findings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** Stable identity of a finding across syncs: rule|userId|skuId. */
    dedupeKey: text("dedupe_key").notNull(),
    rule: text("rule").$type<WasteRuleId>().notNull(),
    graphUserId: text("graph_user_id"),
    skuId: text("sku_id"),
    title: text("title").notNull(),
    detail: jsonb("detail")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    monthlyImpactCents: integer("monthly_impact_cents").notNull().default(0),
    status: text("status").$type<FindingStatus>().notNull().default("open"),
    remediationStatus: text("remediation_status")
      .$type<RemediationStatus>()
      .notNull()
      .default("unassigned"),
    assigneeMembershipId: uuid("assignee_membership_id").references(
      () => memberships.id,
      { onDelete: "set null" },
    ),
    dueDate: date("due_date"),
    workflowNote: text("workflow_note"),
    ticketUrl: text("ticket_url"),
    remediationRequestedAt: timestamp("remediation_requested_at", {
      withTimezone: true,
    }),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolutionReason: text("resolution_reason").$type<ResolutionReason>(),
  },
  (t) => [
    uniqueIndex("findings_tenant_dedupe_idx").on(t.tenantId, t.dedupeKey),
    index("findings_tenant_status_idx").on(t.tenantId, t.status),
    index("findings_tenant_remediation_idx").on(
      t.tenantId,
      t.remediationStatus,
    ),
    index("findings_assignee_idx").on(t.assigneeMembershipId),
    // Backs the user-detail page, which lists findings for one user.
    index("findings_tenant_user_idx").on(t.tenantId, t.graphUserId),
    index("findings_tenant_resolved_at_idx").on(t.tenantId, t.resolvedAt),
    check(
      "findings_resolution_reason_check",
      sql`${t.resolutionReason} in ('license_removed', 'seats_reduced', 'license_right_sized', 'excluded', 'threshold_changed', 'activity_resumed', 'seats_assigned', 'source_removed', 'price_changed', 'other')`,
    ),
    check("findings_monthly_impact_nonneg", sql`${t.monthlyImpactCents} >= 0`),
    check(
      "findings_remediation_status_check",
      sql`${t.remediationStatus} in ('unassigned', 'planned', 'requested', 'in_progress')`,
    ),
  ],
);

/** Financial history without raw person identifiers, retained for the workspace lifetime. */
export const savingsLedger = pgTable(
  "savings_ledger",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    findingId: uuid("finding_id").references(() => findings.id, {
      onDelete: "set null",
    }),
    rule: text("rule").$type<WasteRuleId>().notNull(),
    vendor: text("vendor").notNull(),
    skuId: text("sku_id"),
    product: text("product"),
    seats: integer("seats").notNull(),
    subjectKey: text("subject_key"),
    replacesEntryId: uuid("replaces_entry_id"),
    reason: text("reason").$type<SavingsReason>().notNull(),
    monthlyCents: integer("monthly_cents").notNull(),
    currency: text("currency").notNull(),
    realizedAt: timestamp("realized_at", { withTimezone: true }).notNull(),
    reversedAt: timestamp("reversed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    foreignKey({
      columns: [t.replacesEntryId],
      foreignColumns: [t.id],
      name: "savings_ledger_replaces_entry_id_savings_ledger_id_fk",
    }).onDelete("set null"),
    index("savings_ledger_tenant_realized_idx").on(t.tenantId, t.realizedAt),
    index("savings_ledger_finding_idx").on(t.findingId),
    index("savings_ledger_replaces_entry_idx").on(t.replacesEntryId),
    check("savings_ledger_seats_positive", sql`${t.seats} > 0`),
    check("savings_ledger_monthly_nonneg", sql`${t.monthlyCents} >= 0`),
    check(
      "savings_ledger_reason_check",
      sql`${t.reason} in ('license_removed', 'seats_reduced', 'license_right_sized')`,
    ),
    check(
      "savings_ledger_reversal_check",
      sql`${t.reversedAt} >= ${t.realizedAt}`,
    ),
  ],
).enableRLS();

/** Contract and notice-period calendar across Microsoft and SaaS vendors. */
export const vendorRenewals = pgTable(
  "vendor_renewals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    vendor: text("vendor").notNull(),
    contractName: text("contract_name").notNull(),
    renewalDate: date("renewal_date").notNull(),
    noticeDays: integer("notice_days").notNull().default(30),
    annualValueCents: integer("annual_value_cents").notNull().default(0),
    ownerMembershipId: uuid("owner_membership_id").references(
      () => memberships.id,
      { onDelete: "set null" },
    ),
    notes: text("notes"),
    /**
     * Microsoft SKUs this contract covers. The renewal savings plan shows them
     * under the contract instead of as separate subscription rows.
     */
    skuIds: text("sku_ids")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Seat count the admin plans to renew at; overrides the recommendation. */
    targetSeats: integer("target_seats"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("vendor_renewals_tenant_date_idx").on(t.tenantId, t.renewalDate),
    index("vendor_renewals_owner_idx").on(t.ownerMembershipId),
    check(
      "vendor_renewals_notice_days_range",
      sql`${t.noticeDays} between 0 and 365`,
    ),
    check(
      "vendor_renewals_annual_value_nonneg",
      sql`${t.annualValueCents} >= 0`,
    ),
    check(
      "vendor_renewals_target_seats_nonneg",
      sql`${t.targetSeats} is null or ${t.targetSeats} >= 0`,
    ),
  ],
);

/**
 * Billing term per Microsoft SKU, as the admin set it. No row means an annual
 * or multi-year term, which renewal reminders cover by default. A monthly
 * (NCE) term renews every month, so reminders cover it only when
 * monthlyAlerts is on. renewalAlertsApply in src/lib/renewalTerm.ts is the
 * one rule every reader uses.
 */
export const renewalSkuTerms = pgTable(
  "renewal_sku_terms",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    skuId: text("sku_id").notNull(),
    term: text("term").$type<RenewalTerm>().notNull(),
    monthlyAlerts: boolean("monthly_alerts").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.skuId] }),
    check(
      "renewal_sku_terms_term_check",
      sql`${t.term} in ('annual', 'monthly')`,
    ),
  ],
).enableRLS();

export const syncRuns = pgTable(
  "sync_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    status: text("status").$type<SyncRunStatus>().notNull().default("running"),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    steps: jsonb("steps").$type<SyncStep[]>().notNull().default([]),
    error: text("error"),
  },
  (t) => [
    index("sync_runs_tenant_idx").on(t.tenantId, t.startedAt),
    // Concurrency lock: at most one running sync per tenant.
    uniqueIndex("sync_runs_one_running_idx")
      .on(t.tenantId)
      .where(sql`${t.status} = 'running'`),
  ],
);

/** Adobe Admin Console connection (UMAPI OAuth server-to-server credentials). */
export const adobeConnections = pgTable("adobe_connections", {
  tenantId: uuid("tenant_id")
    .primaryKey()
    .references(() => tenants.id, { onDelete: "cascade" }),
  orgId: text("org_id").notNull(),
  clientId: text("client_id").notNull(),
  /** AES-256-GCM encrypted with a key derived from AUTH_SECRET. */
  clientSecretEnc: text("client_secret_enc").notNull(),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  lastSyncStatus: text("last_sync_status"),
  /**
   * Regenerated on every connect and credential replacement. A sync only
   * writes data read under the generation that is still current (see
   * connectorPurge), so a disconnect and reconnect is always a change.
   */
  generation: uuid("generation").notNull().defaultRandom(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** Latest Adobe user snapshot per tenant (entitlements only: Adobe has no usage API). */
export const adobeUsers = pgTable(
  "adobe_users",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    status: text("status").notNull().default("active"),
    products: jsonb("products").$type<string[]>().notNull().default([]),
    syncedAt: timestamp("synced_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.email] })],
);

/**
 * One row per connected SaaS provider (zoom/atlassian/salesforce). orgRef is
 * the provider-side account reference (Zoom account ID, Atlassian org ID,
 * Salesforce My Domain URL); clientId is null where the provider uses a
 * bare API key. The secret is AES-256-GCM encrypted like the Adobe one.
 */
export const saasConnections = pgTable(
  "saas_connections",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    provider: text("provider").$type<SaasProvider>().notNull(),
    orgRef: text("org_ref").notNull(),
    clientId: text("client_id"),
    secretEnc: text("secret_enc").notNull(),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    lastSyncStatus: text("last_sync_status"),
    /**
     * Regenerated on every connect and credential replacement. A sync only
     * writes data read under the generation that is still current (see
     * connectorPurge), so a disconnect and reconnect is always a change.
     */
    generation: uuid("generation").notNull().defaultRandom(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.provider] })],
);

/** Latest seat snapshot per tenant and provider, normalized across providers. */
export const saasSeats = pgTable(
  "saas_seats",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    provider: text("provider").$type<SaasProvider>().notNull(),
    email: text("email").notNull(),
    displayName: text("display_name"),
    status: text("status").notNull().default("active"),
    products: jsonb("products").$type<string[]>().notNull().default([]),
    lastActiveAt: timestamp("last_active_at", { withTimezone: true }),
    assignedAt: timestamp("assigned_at", { withTimezone: true }),
    syncedAt: timestamp("synced_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.provider, t.email] })],
);

/**
 * Daily API spend per AI connector (openai/anthropic), one row per provider,
 * UTC bucket day and cost category (model / line item). Amounts are USD cents
 * exactly as billed by the provider, never converted into the workspace
 * currency or mixed into the seat-spend snapshots.
 */
export const aiSpendDaily = pgTable(
  "ai_spend_daily",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    provider: text("provider").$type<SaasProvider>().notNull(),
    day: date("day").notNull(),
    category: text("category").notNull(),
    amountCents: integer("amount_cents").notNull().default(0),
    syncedAt: timestamp("synced_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.provider, t.day, t.category] }),
    check("ai_spend_daily_amount_nonneg", sql`${t.amountCents} >= 0`),
  ],
);

/** Who did what, per workspace. Cascade-deleted with the tenant (GDPR-clean). */
export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    actorOid: text("actor_oid").notNull(),
    actorEmail: text("actor_email"),
    action: text("action").$type<AuditAction>().notNull(),
    detail: jsonb("detail")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("audit_log_tenant_idx").on(t.tenantId, t.createdAt)],
);

/** Alert dedup: one row per alert key, cooldown window + suppression counter. */
export const opsAlerts = pgTable("ops_alerts", {
  key: text("key").primaryKey(),
  lastSentAt: timestamp("last_sent_at", { withTimezone: true }).notNull(),
  suppressedCount: integer("suppressed_count").notNull().default(0),
});

/**
 * Durable fixed-window rate-limit counters (see rateLimitDurable). One row per
 * limiter key (e.g. "capture:<ip>", "invite:<tenant>"); count is the hits in the
 * current window, resetAt when it rolls over. Backs the abuse-prone paths that
 * must hold across serverless instances/cold starts, unlike the in-memory limiter.
 */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
});

/** Every Microsoft identity that ever signed in. Powers first-sign-in alerts. */
export const seenSignins = pgTable("seen_signins", {
  oid: text("oid").primaryKey(),
  tid: text("tid").notNull(),
  upn: text("upn"),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  signinCount: integer("signin_count").notNull().default(1),
  /** Public page the first sign-in started from (validateSignupSource). */
  signupSource: text("signup_source"),
});

/** Launch-update / security-one-pager requests from the landing page. */
export const emailSignups = pgTable(
  "email_signups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    /** When the automated welcome email went out; null for pre-feature rows. */
    welcomeSentAt: timestamp("welcome_sent_at", { withTimezone: true }),
    unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
    source: text("source").notNull().default("landing"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // One signup per address. Emails are normalized to lowercase on the only
    // insert path (captureEmail), so a plain column index is equivalent to a
    // lower(email) index while staying compatible with onConflict upserts; the
    // unsubscribe route still matches on lower() to cover any legacy row.
    uniqueIndex("email_signups_email_idx").on(t.email),
  ],
);

/** One row per tenant per day for trend lines. */
export const snapshots = pgTable(
  "snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    totalMonthlySpendCents: integer("total_monthly_spend_cents")
      .notNull()
      .default(0),
    totalMonthlyWasteCents: integer("total_monthly_waste_cents")
      .notNull()
      .default(0),
    /** Open/acknowledged right_size impact included in totalMonthlyWasteCents; null before right-sizing existed. */
    rightSizeMonthlyCents: integer("right_size_monthly_cents"),
    purchasedSeats: integer("purchased_seats").notNull().default(0),
    assignedSeats: integer("assigned_seats").notNull().default(0),
    bySku: jsonb("by_sku")
      .$type<Record<string, { purchased: number; assigned: number }>>()
      .notNull()
      .default({}),
  },
  (t) => [
    uniqueIndex("snapshots_tenant_day_idx").on(t.tenantId, t.day),
    check(
      "snapshots_total_monthly_spend_nonneg",
      sql`${t.totalMonthlySpendCents} >= 0`,
    ),
    check(
      "snapshots_total_monthly_waste_nonneg",
      sql`${t.totalMonthlyWasteCents} >= 0`,
    ),
    check(
      "snapshots_right_size_monthly_nonneg",
      sql`${t.rightSizeMonthlyCents} is null or ${t.rightSizeMonthlyCents} >= 0`,
    ),
  ],
);

/**
 * A paid hosted plan. No row means Free. Provider-neutral: Microsoft
 * Marketplace, Polar and hand-set comps all write the same shape. loadEntitlement
 * reads it and entitlementOf decides, so feature checks never know who was paid.
 *
 * Owned by exactly one of a workspace (Pro) or an MSP account (MSP). Client
 * workspaces inherit an MSP row through tenants.mspAccountId, up to quantity.
 */
export const entitlements = pgTable(
  "entitlements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").references(() => tenants.id, {
      onDelete: "cascade",
    }),
    mspAccountId: uuid("msp_account_id").references(() => mspAccounts.id, {
      onDelete: "cascade",
    }),
    plan: text("plan").$type<PaidPlan>().notNull(),
    source: text("source").$type<EntitlementSource>().notNull(),
    status: text("status").$type<EntitlementStatus>().notNull(),
    /** Workspaces covered. Always 1 for Pro; included plus add-on tenants for MSP. */
    quantity: integer("quantity").notNull().default(1),
    trialEnd: timestamp("trial_end", { withTimezone: true }),
    /** Paid-access horizon. A canceled row stays entitled until this passes. */
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    providerSubscriptionId: text("provider_subscription_id"),
    providerCustomerId: text("provider_customer_id"),
    /** Timestamp of the last applied provider event; gates stale out-of-order writes. */
    lastEventAt: timestamp("last_event_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("entitlements_tenant_idx")
      .on(t.tenantId)
      .where(sql`${t.tenantId} is not null`),
    uniqueIndex("entitlements_msp_account_idx")
      .on(t.mspAccountId)
      .where(sql`${t.mspAccountId} is not null`),
    // One row per provider subscription: a second owner pointing at the same
    // subscription is a webhook routing bug, not a silent duplicate.
    uniqueIndex("entitlements_provider_subscription_idx")
      .on(t.source, t.providerSubscriptionId)
      .where(sql`${t.providerSubscriptionId} is not null`),
    check(
      "entitlements_single_owner",
      sql`(${t.tenantId} is null) <> (${t.mspAccountId} is null)`,
    ),
    check(
      "entitlements_plan_valid",
      sql`${t.plan} in ('pro', 'msp', 'enterprise')`,
    ),
    check(
      "entitlements_source_valid",
      sql`${t.source} in ('marketplace', 'polar', 'comped')`,
    ),
    check(
      "entitlements_status_valid",
      sql`${t.status} in ('trialing', 'active', 'past_due', 'canceled', 'suspended')`,
    ),
    check("entitlements_quantity_positive", sql`${t.quantity} > 0`),
    // A Pro plan belongs to one workspace and covers exactly it; MSP and
    // Enterprise belong to an MSP account. The database refuses the other combinations
    // so no writer can grant MSP features to a single workspace by mistake.
    check(
      "entitlements_plan_owner",
      sql`(${t.plan} = 'pro' and ${t.tenantId} is not null and ${t.quantity} = 1) or (${t.plan} in ('msp', 'enterprise') and ${t.mspAccountId} is not null)`,
    ),
  ],
).enableRLS();

/** Hosted Polar checkout sessions reusable by the same billing owner. */
export const pendingCheckouts = pgTable(
  "pending_checkouts",
  {
    ownerRef: text("owner_ref").notNull(),
    plan: text("plan").$type<PaidPlan>().notNull(),
    interval: text("interval").$type<PlanInterval>().notNull(),
    allowTrial: boolean("allow_trial"),
    providerCheckoutId: text("provider_checkout_id").notNull(),
    url: text("url").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.ownerRef, t.plan, t.interval] })],
).enableRLS();

export type EntitlementRow = typeof entitlements.$inferSelect;

/**
 * The reverse trial: 14 days of Pro without a card, one per Microsoft Entra
 * tenant (src/server/trial.ts). Keyed by an HMAC of the tenant ID, with no
 * link to a workspace row, so deleting and recreating a workspace does not
 * start a second trial. Read by loadEntitlement after any paid plan, which
 * always wins; billing reconciliation never touches it.
 */
export const workspaceTrials = pgTable(
  "workspace_trials",
  {
    tenantHash: text("tenant_hash").primaryKey(),
    /** first_sync: a new workspace's first successful sync; sign_in: an existing one's next owner or admin sign-in. */
    source: text("source").$type<"first_sync" | "sign_in">().notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    /** Set by the one self-service extension. */
    extendedAt: timestamp("extended_at", { withTimezone: true }),
    /** Set by "Use Free instead"; the trial then counts as used. */
    endedEarlyAt: timestamp("ended_early_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check(
      "workspace_trials_source_valid",
      sql`${t.source} in ('first_sync', 'sign_in')`,
    ),
    check(
      "workspace_trials_ends_after_start",
      sql`${t.endsAt} > ${t.startedAt}`,
    ),
  ],
).enableRLS();

export type WorkspaceTrialRow = typeof workspaceTrials.$inferSelect;

/**
 * Idempotency ledger for payment-provider webhooks. Insert-on-receipt inside
 * the same transaction as the handler: a duplicate event is a no-op, and a
 * handler failure rolls the row back so the provider retry re-processes exactly
 * once. No FK, so it survives workspace deletion.
 */
export const billingEvents = pgTable(
  "billing_events",
  {
    provider: text("provider").$type<BillingProvider>().notNull(),
    eventId: text("event_id").notNull(),
    type: text("type").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.provider, t.eventId] })],
).enableRLS();

/**
 * Online acceptance of the standard data processing agreement (AVV), one row
 * per accepted document version. Every hosted workspace can record one, Free
 * included, because the hosted service is a processor under GDPR Art. 28 for
 * all of them. An acceptance carries over to later versions.
 */
export const dpaAcceptances = pgTable(
  "dpa_acceptances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** Document version from src/lib/dpa.ts at the time of acceptance. */
    version: text("version").notNull(),
    language: text("language").$type<"en" | "de">().notNull(),
    /** Identity recorded for the accepting owner or admin. */
    acceptedByKey: text("accepted_by_key").notNull(),
    acceptedByEmail: text("accepted_by_email").notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("dpa_acceptances_tenant_version_idx").on(t.tenantId, t.version),
    check("dpa_acceptances_language_valid", sql`${t.language} in ('en', 'de')`),
  ],
).enableRLS();

/**
 * A data processing agreement signed with a named customer company (Pro and
 * MSP). kind "subprocessor" is the MSP variant, where the MSP is the processor
 * for its clients and LicenseMeter is its sub-processor.
 */
export const dpaAgreements = pgTable(
  "dpa_agreements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"controller" | "subprocessor">().notNull(),
    version: text("version").notNull(),
    language: text("language").$type<"en" | "de">().notNull(),
    companyName: text("company_name").notNull(),
    companyAddress: text("company_address").notNull(),
    signerName: text("signer_name").notNull(),
    signerTitle: text("signer_title").notNull(),
    signerEmail: text("signer_email").notNull(),
    /** Identity recorded for the owner who signed in the portal. */
    signedByKey: text("signed_by_key").notNull(),
    signedAt: timestamp("signed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("dpa_agreements_tenant_kind_version_idx").on(
      t.tenantId,
      t.kind,
      t.version,
    ),
    check(
      "dpa_agreements_kind_valid",
      sql`${t.kind} in ('controller', 'subprocessor')`,
    ),
    check("dpa_agreements_language_valid", sql`${t.language} in ('en', 'de')`),
  ],
).enableRLS();

/**
 * Bearer tokens for the read-only MCP server (Pro and MSP). Only the SHA-256
 * hash is stored; the plain token is shown once at creation.
 */
export const apiTokens = pgTable(
  "api_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull(),
    /** First characters of the token, so owners can tell tokens apart. */
    tokenPrefix: text("token_prefix").notNull(),
    createdByKey: text("created_by_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /**
     * After this moment the token no longer verifies. The app sets it at
     * creation (TOKEN_TTL_DAYS); the default gives rows that existed when the
     * column was added the same lifetime from that moment, not an immediate
     * expiry.
     */
    expiresAt: timestamp("expires_at", { withTimezone: true })
      .notNull()
      .default(sql`now() + interval '90 days'`),
  },
  (t) => [
    uniqueIndex("api_tokens_hash_idx").on(t.tokenHash),
    index("api_tokens_tenant_idx").on(t.tenantId),
  ],
).enableRLS();

/**
 * Delivery ledger for the scheduled emails (weekly digest, monthly report,
 * renewal reminders, executive report to finance) and the immediate leak alerts. One row per (tenant, job, period, recipient): the
 * row is claimed before the send and marked sent afterwards, so a repeated
 * cron run, a scheduler restart or a run cut off by the function time limit
 * never sends the same email twice. Claim rules live in ~/server/emailLedger.
 */
export const emailDeliveries = pgTable(
  "email_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    job: text("job")
      .$type<
        | "digest"
        | "report"
        | "leak"
        | "renewal"
        | "exec_report"
        | "trial"
        | "savings_report"
      >()
      .notNull(),
    /**
     * Digest: ISO week in UTC ("2026-W38"). Report: reported month ("2026-08").
     * Leak: ISO timestamp of the alert, so every alert is its own delivery.
     * Renewal: "<plan item key>:<renewal date>:<threshold days>", so each
     * renewal gets each of its 90, 60 and 30 day reminders once.
     * Exec report: reported month ("2026-08"), like the report.
     */
    periodKey: text("period_key").notNull(),
    /** Lowercased email address. */
    recipient: text("recipient").notNull(),
    /** Our own send attempt. What the provider reports later is deliveryStatus. */
    status: text("status").$type<"claimed" | "sent" | "failed">().notNull(),
    attempts: integer("attempts").notNull().default(0),
    /** Short failure reason, never a secret or a response body. */
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** Start of the current claim; a claim older than 15 minutes is stale. */
    claimedAt: timestamp("claimed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    /** Message id the provider returned; delivery webhooks refer to it. */
    providerId: text("provider_id"),
    /** Latest state reported by a delivery webhook; null until one arrives. */
    deliveryStatus: text("delivery_status").$type<DeliveryStatus>(),
    /** Provider timestamp of the event behind deliveryStatus. */
    deliveryEventAt: timestamp("delivery_event_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("email_deliveries_key_idx").on(
      t.tenantId,
      t.job,
      t.periodKey,
      t.recipient,
    ),
    index("email_deliveries_created_idx").on(t.createdAt),
    // Postgres treats NULLs as distinct, so unsent rows never collide here.
    uniqueIndex("email_deliveries_provider_id_idx").on(t.providerId),
    check(
      "email_deliveries_job_check",
      sql`${t.job} in ('digest', 'report', 'leak', 'renewal', 'exec_report', 'trial', 'savings_report')`,
    ),
    check(
      "email_deliveries_status_check",
      sql`${t.status} in ('claimed', 'sent', 'failed')`,
    ),
    check(
      "email_deliveries_delivery_status_check",
      sql`${t.deliveryStatus} in ('accepted', 'delivered', 'delayed', 'failed', 'bounced', 'suppressed', 'complained')`,
    ),
  ],
);

/**
 * Addresses a workspace no longer mails because the provider reported a
 * permanent failure (hard bounce, suppression, spam complaint). Written by the
 * delivery webhook, read before every ledger send. Scoped per workspace: a
 * block in one workspace says nothing about the same address in another.
 */
export const emailBlocks = pgTable(
  "email_blocks",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** Lowercased email address. */
    email: text("email").notNull(),
    reason: text("reason").$type<EmailBlockReason>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.email] }),
    check(
      "email_blocks_reason_check",
      sql`${t.reason} in ('bounced', 'suppressed', 'complained')`,
    ),
  ],
).enableRLS();

/**
 * The one shared address a workspace can add on top of its owners and admins,
 * for a team mailbox like it-licenses@example.com. Additive: the people who
 * already get the mail keep getting it. The address has no membership to hang
 * a personal opt-out on, so the three switches below are its own opt-out. The
 * pending columns hold one verification request at a time: only the sha256 of
 * the token is stored, and a pending change never interrupts the address that
 * is already verified.
 */
export const notificationAddresses = pgTable("notification_addresses", {
  tenantId: uuid("tenant_id")
    .primaryKey()
    .references(() => tenants.id, { onDelete: "cascade" }),
  /** The verified address. Null until the first confirmation. */
  email: text("email"),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  /** Address waiting for its confirmation; replacing it voids the older link. */
  pendingEmail: text("pending_email"),
  tokenHash: text("token_hash"),
  tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
  digest: boolean("digest").notNull().default(true),
  report: boolean("report").notNull().default(true),
  leakAlerts: boolean("leak_alerts").notNull().default(true),
  /** The 90, 60 and 30 day renewal reminders. */
  renewalAlerts: boolean("renewal_alerts").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}).enableRLS();

export type NotificationAddressRow = typeof notificationAddresses.$inferSelect;

/**
 * Server-side session revocation. Sessions are stateless signed cookies, so a
 * stolen cookie would otherwise stay valid until it expires (or AUTH_SECRET is
 * rotated). Signing out records the token's jti here, and auth() refuses a
 * session whose jti is present. Rows carry the token expiry and are pruned
 * lazily. Tokens minted before this table existed have no jti and are treated
 * as not revocable, so deploying it does not sign anyone out.
 */
export const sessionRevocations = pgTable("session_revocations", {
  jti: text("jti").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type SessionRevocationRow = typeof sessionRevocations.$inferSelect;

/**
 * Read-only links to a workspace's executive savings report, for finance and
 * leadership who have no LicenseMeter account. Only the sha256 of the 256-bit
 * token is stored; the link is shown once at creation. A live link renders
 * current data and needs the execReport feature at view time. A snapshot link
 * carries the report as it was at creation in snapshotPayload, so it keeps
 * working after a downgrade until it expires or is revoked. The payload is
 * the executive summary, which holds no user identifiers by construction.
 */
export const reportShareLinks = pgTable(
  "report_share_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    /** First characters of the token, so admins can tell links apart. */
    tokenPrefix: text("token_prefix").notNull(),
    label: text("label").notNull(),
    mode: text("mode").$type<ShareLinkMode>().notNull(),
    /** Month the link was created in (yyyy-mm); a snapshot's report month. */
    periodKey: text("period_key").notNull(),
    snapshotPayload: jsonb("snapshot_payload"),
    createdByKey: text("created_by_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastViewedAt: timestamp("last_viewed_at", { withTimezone: true }),
    viewCount: integer("view_count").notNull().default(0),
  },
  (t) => [
    uniqueIndex("report_share_links_token_hash_idx").on(t.tokenHash),
    index("report_share_links_tenant_idx").on(t.tenantId, t.createdAt),
    check(
      "report_share_links_mode_check",
      sql`${t.mode} in ('live', 'snapshot')`,
    ),
    // A live link never carries a payload; a snapshot carries one until it
    // is revoked, when the copy is dropped.
    check(
      "report_share_links_payload_check",
      sql`(${t.mode} = 'live' and ${t.snapshotPayload} is null) or (${t.mode} = 'snapshot' and (${t.snapshotPayload} is not null or ${t.revokedAt} is not null))`,
    ),
    check(
      "report_share_links_expiry_check",
      sql`${t.expiresAt} > ${t.createdAt}`,
    ),
    check("report_share_links_view_count_nonneg", sql`${t.viewCount} >= 0`),
  ],
).enableRLS();

export type ReportShareLinkRow = typeof reportShareLinks.$inferSelect;

/**
 * People outside the workspace who receive a scheduled report by email, at
 * most five per workspace and kind. An address receives nothing until
 * somebody reading it confirms the emailed link (only the sha256 of that
 * token is stored), and its own one-click unsubscribe sets unsubscribedAt.
 * "finance" gets the monthly executive report; "client" gets the monthly savings report.
 */
export const reportRecipients = pgTable(
  "report_recipients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    kind: text("kind").$type<ReportRecipientKind>().notNull(),
    /** Lowercased email address. */
    email: text("email").notNull(),
    name: text("name"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verifyTokenHash: text("verify_token_hash"),
    verifyExpiresAt: timestamp("verify_expires_at", { withTimezone: true }),
    unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("report_recipients_tenant_kind_email_idx").on(
      t.tenantId,
      t.kind,
      t.email,
    ),
    check(
      "report_recipients_kind_check",
      sql`${t.kind} in ('finance', 'client')`,
    ),
  ],
).enableRLS();

export type ReportRecipientRow = typeof reportRecipients.$inferSelect;
