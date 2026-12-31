import type { GroupKind } from "~/lib/licenseGroups";

/** Raw shapes returned by Microsoft Graph plus the client interface the sync pipeline uses. */

export type GraphSubscribedSku = {
  skuId: string;
  skuPartNumber: string;
  servicePlans?: { servicePlanId: string; servicePlanName?: string }[] | null;
  capabilityStatus: string;
  consumedUnits: number;
  prepaidUnits: {
    enabled: number;
    suspended: number;
    warning: number;
  };
};

/** One commerce subscription from /directory/subscriptions (several per SKU are common). */
export type GraphSubscription = {
  skuId: string;
  skuPartNumber: string;
  status: "Enabled" | "Warning" | "Suspended" | "Deleted" | "LockedOut";
  isTrial: boolean;
  totalLicenses: number;
  /** Renewal or expiry of the current term; null for free/viral SKUs. */
  nextLifecycleDateTime: string | null;
};

export type GraphLicenseAssignmentState = {
  skuId: string;
  assignedByGroup: string | null;
  disabledPlans: string[] | null;
  state: string;
  lastUpdatedDateTime?: string | null;
};

export type GraphUser = {
  id: string;
  displayName: string | null;
  userPrincipalName: string;
  /** Primary SMTP address; may differ from the UPN or be null. */
  mail?: string | null;
  /** "smtp:alias@..." entries (uppercase SMTP marks the primary). */
  proxyAddresses?: string[] | null;
  accountEnabled: boolean;
  userType: string | null;
  createdDateTime: string | null;
  /** True while synced from on-premises AD; null when never synced. */
  onPremisesSyncEnabled?: boolean | null;
  assignedLicenses: { skuId: string; disabledPlans: string[] }[];
  licenseAssignmentStates: GraphLicenseAssignmentState[] | null;
  signInActivity?: {
    lastSignInDateTime: string | null;
    lastNonInteractiveSignInDateTime: string | null;
  } | null;
};

/** One row of the Office 365 active user detail report (period D90). */
export type UsageReportRow = {
  userPrincipalName: string;
  exchangeLastActivityDate: string | null;
  oneDriveLastActivityDate: string | null;
  sharePointLastActivityDate: string | null;
  teamsLastActivityDate: string | null;
};

export type ActiveUserDetailReport = {
  rows: UsageReportRow[];
  hasHeader: boolean;
  dataRowCount: number;
  reportRefreshDate: string | null;
  bodyBytes?: number;
};

/** One row of the Microsoft 365 Copilot usage user detail report. */
export type CopilotUsageRow = {
  userPrincipalName: string;
  lastActivityDate: string | null;
  inAppLastActivityDate?: string | null;
  chatLastActivityDate?: string | null;
  hasPerAppSignal?: boolean;
};

/** One row of the Office 365 activations user detail report. */
export type ActivationReportRow = {
  reportRefreshDate?: string | null;
  userPrincipalName: string;
  productType: string;
  windows: number | null;
  mac: number | null;
  activatedOnSharedComputer: boolean;
};

export type ActivationsReport = {
  rows: ActivationReportRow[];
  hasHeader: boolean;
  dataRowCount: number;
  reportRefreshDate: string | null;
};

/** One row of the Microsoft 365 apps usage user detail report (period D90). */
export type M365AppUsageRow = {
  reportRefreshDate?: string | null;
  userPrincipalName: string;
  desktopAppUse: boolean | null;
  lastActivityDate: string | null;
};

export type M365AppUsageReport = {
  rows: M365AppUsageRow[];
  hasHeader: boolean;
  dataRowCount: number;
  reportRefreshDate: string | null;
};

/** One row of the Exchange mailbox usage detail report (period D7). */
export type MailboxUsageRow = {
  reportRefreshDate?: string | null;
  userPrincipalName: string;
  storageUsedBytes: number | null;
  hasArchive: boolean | null;
  recipientType: string | null;
};

export type MailboxUsageReport = {
  rows: MailboxUsageRow[];
  hasHeader: boolean;
  dataRowCount: number;
  reportRefreshDate: string | null;
};

/**
 * Thrown when the customer tenant lacks Entra ID P1/P2, which Graph requires
 * for the signInActivity property. The sync retries without sign-in data.
 */
export class PremiumLicenseRequiredError extends Error {
  constructor(message = "Tenant does not have Entra ID P1/P2") {
    super(message);
    this.name = "PremiumLicenseRequiredError";
  }
}

export class GraphHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string | null,
    message: string,
  ) {
    super(message);
    this.name = "GraphHttpError";
  }
}

/**
 * Everything the sync pipeline needs from a tenant. Implemented by the real
 * MSAL-backed client and by the deterministic demo client.
 */
export interface GraphClient {
  /** Organization display name from /organization; null when unreadable. */
  getOrganizationName(): Promise<string | null>;
  getSubscribedSkus(): Promise<GraphSubscribedSku[]>;
  /**
   * Commerce subscriptions (trial flags, renewal dates). Optional: clients
   * that cannot read them omit it and the sync records the step as skipped.
   * `deadline` bounds this call (every retry and wait) below the client's
   * own request deadline.
   */
  getSubscriptions?(deadline: number): Promise<GraphSubscription[]>;
  /** displayConcealedNames from /admin/reportSettings; null when unreadable. */
  getReportConcealment(): Promise<boolean | null>;
  /** Throws PremiumLicenseRequiredError when includeSignInActivity is true on a non-P1 tenant. */
  listUsers(opts: { includeSignInActivity: boolean }): Promise<GraphUser[]>;
  getLicenseGroupKinds?(
    ids: readonly string[],
    deadline: number,
  ): Promise<{
    granted: boolean;
    kinds: Map<string, GroupKind>;
  }>;
  getExcludedGroupMembers?(
    ids: readonly string[],
    deadline: number,
  ): Promise<
    | { users: Set<string> }
    | { reason: "group_scope_missing" | "group_member_limit" }
  >;
  getActiveUserDetail(period: "D90"): Promise<ActiveUserDetailReport>;
  getCopilotUsage(period: "D90"): Promise<CopilotUsageRow[]>;
  /** Per-user Microsoft 365 Apps activation counts; optional on test mocks. */
  getOffice365ActivationsUserDetail?(
    deadline?: number,
  ): Promise<ActivationsReport>;
  /** Per-user desktop/web/mobile app usage over D90; optional on test mocks. */
  getM365AppUserDetail?(
    period: "D90",
    deadline?: number,
  ): Promise<M365AppUsageReport>;
  /** Per-user mailbox storage, archive flag and recipient type; optional on test mocks. */
  getMailboxUsageDetail?(
    period: "D7",
    deadline?: number,
  ): Promise<MailboxUsageReport>;
}

/** Concealed report rows carry a 32-hex MD5 hash instead of a UPN. */
export const isConcealedUpn = (upn: string): boolean =>
  /^[0-9a-f]{32}$/i.test(upn);
