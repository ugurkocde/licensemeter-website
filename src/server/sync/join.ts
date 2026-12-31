import type {
  ActivationReportRow,
  CopilotUsageRow,
  GraphUser,
  M365AppUsageRow,
  MailboxUsageRow,
  UsageReportRow,
} from "~/server/graph/types";
import { isConcealedUpn } from "~/server/graph/types";
import type { EntraIdentity } from "~/server/adobe/analyze";
import {
  COPILOT_SKU_ID,
  uniqueLicenses,
  type WasteInput,
  type WasteUser,
} from "~/server/waste/engine";
import type {
  AggregateUsage,
  UsageProfile,
  WorkloadActivity,
} from "~/server/types";

const maxDate = (...dates: (Date | null)[]): Date | null =>
  dates.reduce<Date | null>(
    (max, d) => (d && (!max || d > max) ? d : max),
    null,
  );

const toDate = (value: string | null | undefined): Date | null => {
  if (!value) return null;
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
};

export const WORKLOAD_KEYS = [
  "exchange",
  "oneDrive",
  "sharePoint",
  "teams",
  "copilot",
] as const satisfies readonly (keyof WorkloadActivity)[];

export const latestActivity = (
  workload: WorkloadActivity | null,
  ...dates: (Date | null)[]
): Date | null =>
  maxDate(...dates, ...WORKLOAD_KEYS.map((key) => toDate(workload?.[key])));

export type JoinedUser = WasteUser & {
  mailAliases: string[];
  lastInteractiveSignIn: Date | null;
  lastNonInteractiveSignIn: Date | null;
  workloadActivity: WorkloadActivity;
  usageProfile: UsageProfile | null;
};

type StoredActivity = {
  workloadActivity: WorkloadActivity | null;
  lastActivity: Date | null;
};

export type JoinResult = {
  users: JoinedUser[];
  hasP1: boolean;
  concealed: boolean;
  activitySignal: WasteInput["activitySignal"];
  copilotSignal: WasteInput["copilotSignal"];
  usageAggregate?: AggregateUsage;
  copilotAggregate?: AggregateUsage;
};

const isM365AppsProduct = (productType: string): boolean => {
  const value = productType.trim();
  return (
    value === "" ||
    /microsoft 365 apps|office 365 (proplus|business|enterprise)|apps for (enterprise|business)/i.test(
      value,
    )
  );
};

export type RightSizeReportAvailability = {
  /** True when the activations report was retrieved with a valid header. */
  activations: boolean;
  /** True when the M365 app usage report was retrieved with a valid header. */
  appUsage: boolean;
  /** True when the mailbox usage report was retrieved with a valid header. */
  mailbox: boolean;
};

const maxIsoDay = (...dates: (string | null | undefined)[]): string | null => {
  let max: string | null = null;
  for (const d of dates) {
    if (d && (!max || d > max)) max = d;
  }
  return max;
};

/**
 * Merges directory users with usage/copilot report rows into the engine's
 * input shape, deciding which signals are usable:
 * - Reports join by UPN, which fails when the tenant conceals report names.
 * - Sign-in timestamps come from Entra P1 tenants only (hasP1).
 * - Concealed reports still yield aggregate counts.
 */
export const joinSignals = (args: {
  graphUsers: GraphUser[];
  usageRows: UsageReportRow[];
  copilotRows: CopilotUsageRow[];
  /** SKU IDs with a Microsoft 365 Copilot service plan, including suites. */
  copilotEntitledSkuIds?: ReadonlySet<string>;
  activationRows?: ActivationReportRow[];
  appUsageRows?: M365AppUsageRow[];
  mailboxRows?: MailboxUsageRow[];
  /** Per-report retrieval status; failed/skipped reports retain only their own stored fields. */
  rightSizeReports?: Partial<RightSizeReportAvailability>;
  reportRefreshDates?: Partial<
    Record<keyof RightSizeReportAvailability, string | null>
  >;
  /** True when /admin/reportSettings explicitly reports displayConcealedNames = true. */
  reportsConcealed?: boolean;
  hasP1: boolean;
  previousActivity?: ReadonlyMap<string, StoredActivity>;
  /** Saved activity for unavailable reports or people who lost their add-on. */
  previousCopilotActivity?: ReadonlyMap<string, StoredActivity>;
  /** Stored profiles preserved per-report when right-sizing reports failed to load. */
  previousUsageProfiles?: ReadonlyMap<string, UsageProfile | null>;
  /**
   * The usage report failed or came back without usable rows for a tenant
   * that had report coverage before. Passed explicitly: the stored directory
   * can be empty while an earlier concealed aggregate still counts.
   */
  reportUnavailable?: boolean;
}): JoinResult => {
  const {
    graphUsers,
    usageRows,
    copilotRows,
    activationRows = [],
    appUsageRows = [],
    mailboxRows = [],
    hasP1,
  } = args;

  const activationsRetrieved =
    args.rightSizeReports?.activations ?? activationRows.length > 0;
  const appUsageRetrieved =
    args.rightSizeReports?.appUsage ?? appUsageRows.length > 0;
  const mailboxRetrieved =
    args.rightSizeReports?.mailbox ?? mailboxRows.length > 0;

  const activationsConcealed =
    args.reportsConcealed === true ||
    activationRows.some((r) => isConcealedUpn(r.userPrincipalName));
  const appUsageConcealed =
    args.reportsConcealed === true ||
    appUsageRows.some((r) => isConcealedUpn(r.userPrincipalName));
  const mailboxConcealed =
    args.reportsConcealed === true ||
    mailboxRows.some((r) => isConcealedUpn(r.userPrincipalName));
  const usageConcealed = usageRows.some((r) =>
    isConcealedUpn(r.userPrincipalName),
  );
  const copilotConcealed = copilotRows.some((r) =>
    isConcealedUpn(r.userPrincipalName),
  );
  const concealed = usageConcealed || copilotConcealed;

  const usageByUpn = new Map(
    usageRows.map((r) => [r.userPrincipalName.toLowerCase(), r]),
  );
  const copilotByUpn = new Map(
    copilotRows.map((r) => [r.userPrincipalName.toLowerCase(), r]),
  );
  const activationReportDate = args.reportRefreshDates?.activations ?? null;
  const activationsByUpn = new Map<string, number | null>();
  const activationDatesByUpn = new Map<string, string | null>();
  if (!activationsConcealed) {
    for (const row of activationRows) {
      if (!isM365AppsProduct(row.productType)) continue;
      const key = row.userPrincipalName.toLowerCase();
      const prev = activationsByUpn.get(key);
      const date =
        row.reportRefreshDate === undefined
          ? activationReportDate
          : row.reportRefreshDate;
      const previousDate = activationDatesByUpn.get(key);
      activationDatesByUpn.set(
        key,
        previousDate === null || date === null
          ? null
          : previousDate && previousDate < date
            ? previousDate
            : date,
      );
      if (row.windows === null || row.mac === null) {
        const knownPositive =
          (row.windows ?? 0) > 0 ||
          (row.mac ?? 0) > 0 ||
          row.activatedOnSharedComputer;
        if (knownPositive) {
          const added =
            (row.windows ?? 0) +
            (row.mac ?? 0) +
            (row.activatedOnSharedComputer &&
            (row.windows ?? 0) === 0 &&
            (row.mac ?? 0) === 0
              ? 1
              : 0);
          activationsByUpn.set(
            key,
            typeof prev === "number" ? prev + added : added,
          );
        } else if (typeof prev !== "number" || prev === 0) {
          activationsByUpn.set(key, null);
        }
        continue;
      }
      const count =
        row.windows +
        row.mac +
        (row.activatedOnSharedComputer && row.windows === 0 && row.mac === 0
          ? 1
          : 0);
      if (prev === null) {
        activationsByUpn.set(key, count > 0 ? count : null);
      } else {
        activationsByUpn.set(key, (prev ?? 0) + count);
      }
    }
  }
  const appUsageByUpn = !appUsageConcealed
    ? new Map(appUsageRows.map((r) => [r.userPrincipalName.toLowerCase(), r]))
    : new Map<string, M365AppUsageRow>();
  const mailboxByUpn = !mailboxConcealed
    ? new Map(mailboxRows.map((r) => [r.userPrincipalName.toLowerCase(), r]))
    : new Map<string, MailboxUsageRow>();

  const users: JoinedUser[] = graphUsers.map((g) => {
    const upnKey = g.userPrincipalName.toLowerCase();
    const usage = usageConcealed ? undefined : usageByUpn.get(upnKey);
    const copilot = copilotConcealed ? undefined : copilotByUpn.get(upnKey);
    const prevProfile = args.previousUsageProfiles?.get(g.id) ?? null;

    let desktopActivations: number | null;
    let activationsObservedAt: string | null;
    if (activationsRetrieved) {
      if (!activationsConcealed) {
        // Microsoft's activations report only lists users with an activation
        // row, so absence from a retrieved, unconcealed report with a valid
        // header means 0 desktop activations.
        desktopActivations = activationsByUpn.has(upnKey)
          ? activationsByUpn.get(upnKey)!
          : 0;
        const date = activationDatesByUpn.get(upnKey);
        activationsObservedAt =
          desktopActivations === null
            ? null
            : date === undefined
              ? activationReportDate
              : date;
      } else {
        desktopActivations = null;
        activationsObservedAt = null;
      }
    } else {
      desktopActivations = prevProfile?.desktopActivations ?? null;
      activationsObservedAt = prevProfile
        ? prevProfile.activationsObservedAt !== undefined
          ? prevProfile.activationsObservedAt
          : prevProfile.desktopActivations !== null
            ? prevProfile.observedAt
            : null
        : null;
    }

    let desktopAppUse: boolean | null;
    let appLastActivity: string | null;
    let appUsageObservedAt: string | null;
    if (appUsageRetrieved) {
      const appUsage = !appUsageConcealed
        ? appUsageByUpn.get(upnKey)
        : undefined;
      desktopAppUse = appUsage?.desktopAppUse ?? null;
      appLastActivity = appUsage?.lastActivityDate ?? null;
      appUsageObservedAt = appUsage
        ? appUsage.reportRefreshDate === undefined
          ? (args.reportRefreshDates?.appUsage ?? null)
          : appUsage.reportRefreshDate
        : null;
    } else {
      desktopAppUse = prevProfile?.desktopAppUse ?? null;
      appLastActivity = prevProfile?.appLastActivity ?? null;
      appUsageObservedAt = prevProfile
        ? prevProfile.appUsageObservedAt !== undefined
          ? prevProfile.appUsageObservedAt
          : prevProfile.desktopAppUse !== null ||
              prevProfile.appLastActivity !== null
            ? prevProfile.observedAt
            : null
        : null;
    }

    let mailboxBytes: number | null;
    let hasArchive: boolean | null;
    let recipientType: string | null;
    let mailboxObservedAt: string | null;
    if (mailboxRetrieved) {
      const mailbox = !mailboxConcealed ? mailboxByUpn.get(upnKey) : undefined;
      mailboxBytes = mailbox?.storageUsedBytes ?? null;
      hasArchive = mailbox?.hasArchive ?? null;
      recipientType = mailbox?.recipientType ?? null;
      mailboxObservedAt = mailbox
        ? mailbox.reportRefreshDate === undefined
          ? (args.reportRefreshDates?.mailbox ?? null)
          : mailbox.reportRefreshDate
        : null;
    } else {
      mailboxBytes = prevProfile?.mailboxBytes ?? null;
      hasArchive = prevProfile?.hasArchive ?? null;
      recipientType = prevProfile?.recipientType ?? null;
      mailboxObservedAt = prevProfile
        ? prevProfile.mailboxObservedAt !== undefined
          ? prevProfile.mailboxObservedAt
          : prevProfile.mailboxBytes !== null ||
              prevProfile.hasArchive !== null ||
              prevProfile.recipientType !== null
            ? prevProfile.observedAt
            : null
        : null;
    }

    const hasAnyProfileData =
      desktopActivations !== null ||
      desktopAppUse !== null ||
      appLastActivity !== null ||
      mailboxBytes !== null ||
      hasArchive !== null ||
      recipientType !== null;
    const usageProfile: UsageProfile | null = hasAnyProfileData
      ? {
          desktopActivations,
          desktopAppUse,
          appLastActivity,
          mailboxBytes,
          hasArchive,
          recipientType,
          observedAt: maxIsoDay(
            activationsObservedAt,
            appUsageObservedAt,
            mailboxObservedAt,
          ),
          activationsObservedAt,
          appUsageObservedAt,
          mailboxObservedAt,
        }
      : null;

    const previous = args.previousActivity?.get(g.id);
    const storedWorkloads = previous?.workloadActivity;
    const storedCopilot = args.previousCopilotActivity?.get(
      g.id,
    )?.workloadActivity;
    const workloadActivity: WorkloadActivity = {
      exchange:
        usage?.exchangeLastActivityDate ?? storedWorkloads?.exchange ?? null,
      oneDrive:
        usage?.oneDriveLastActivityDate ?? storedWorkloads?.oneDrive ?? null,
      sharePoint:
        usage?.sharePointLastActivityDate ??
        storedWorkloads?.sharePoint ??
        null,
      teams: usage?.teamsLastActivityDate ?? storedWorkloads?.teams ?? null,
      copilot:
        copilot?.lastActivityDate ??
        storedCopilot?.copilot ??
        storedWorkloads?.copilot ??
        null,
      copilotInApp: copilot?.hasPerAppSignal
        ? (copilot.inAppLastActivityDate ??
          storedWorkloads?.copilotInApp ??
          null)
        : (storedCopilot?.copilotInApp ?? storedWorkloads?.copilotInApp),
      copilotChat: copilot?.hasPerAppSignal
        ? (copilot.chatLastActivityDate ?? null)
        : storedCopilot?.copilotChat,
      copilotHasPerAppSignal:
        copilot?.hasPerAppSignal ??
        storedCopilot?.copilotHasPerAppSignal ??
        false,
      ...(g.onPremisesSyncEnabled === true && { onPremisesSynced: true }),
    };

    const lastInteractiveSignIn = toDate(g.signInActivity?.lastSignInDateTime);
    const lastNonInteractiveSignIn = toDate(
      g.signInActivity?.lastNonInteractiveSignInDateTime,
    );

    const lastActivity = latestActivity(
      workloadActivity,
      previous?.lastActivity ?? null,
      lastInteractiveSignIn,
      lastNonInteractiveSignIn,
      toDate(appLastActivity),
    );

    const licenses = uniqueLicenses(
      (g.licenseAssignmentStates ?? []).length
        ? (g.licenseAssignmentStates ?? []).map((s) => ({
            skuId: s.skuId,
            assignedByGroup: s.assignedByGroup,
            disabledPlans: s.disabledPlans ?? [],
            state: s.state,
            ...(s.lastUpdatedDateTime && {
              assignmentUpdatedAt: s.lastUpdatedDateTime,
            }),
          }))
        : g.assignedLicenses.map((l) => ({
            skuId: l.skuId,
            assignedByGroup: null,
            disabledPlans: l.disabledPlans,
            state: "Active",
            pathUnknown: true as const,
          })),
    );
    for (const license of licenses) {
      if (args.copilotEntitledSkuIds?.has(license.skuId.toLowerCase()))
        license.copilotEntitled = true;
    }

    return {
      graphId: g.id,
      upn: g.userPrincipalName,
      mailAliases: mailAliasesOf(g),
      displayName: g.displayName,
      accountEnabled: g.accountEnabled,
      userType: g.userType,
      createdDateTime: toDate(g.createdDateTime),
      lastActivity,
      onPremisesSynced: workloadActivity.onPremisesSynced,
      copilotLastActivity: toDate(workloadActivity.copilot),
      copilotInAppLastActivity: toDate(workloadActivity.copilotInApp),
      copilotChatLastActivity: toDate(workloadActivity.copilotChat),
      hasCopilotPerAppSignal: workloadActivity.copilotHasPerAppSignal,
      licenses,
      lastInteractiveSignIn,
      lastNonInteractiveSignIn,
      workloadActivity,
      usageProfile,
    };
  });

  // P1 sign-ins still support per-user analysis during a report outage.
  const activitySignal: JoinResult["activitySignal"] = hasP1
    ? "full"
    : args.reportUnavailable
      ? "unknown"
      : !usageConcealed && usageRows.length > 0
        ? "full"
        : "none";

  const copilotSignal: JoinResult["copilotSignal"] =
    copilotRows.length === 0
      ? "none"
      : copilotConcealed
        ? "aggregate"
        : "per-user";

  const usageAggregate: AggregateUsage | undefined = usageConcealed
    ? {
        totalCount: usageRows.length,
        inactiveCount: usageRows.filter(
          (r) =>
            !r.exchangeLastActivityDate &&
            !r.oneDriveLastActivityDate &&
            !r.sharePointLastActivityDate &&
            !r.teamsLastActivityDate,
        ).length,
      }
    : undefined;

  const copilotAggregate: AggregateUsage | undefined =
    copilotSignal === "aggregate"
      ? {
          totalCount: copilotRows.length,
          inactiveCount: copilotRows.filter((r) => !r.lastActivityDate).length,
        }
      : undefined;

  return {
    users,
    hasP1,
    concealed,
    activitySignal,
    copilotSignal,
    usageAggregate,
    copilotAggregate,
  };
};

/**
 * Mail addresses a user is reachable under besides the UPN: primary mail and
 * every smtp: proxy address, trimmed, lowercased and deduped, the UPN itself
 * left out. Persisted on tenant_users so a re-analysis from the database
 * correlates connector seats exactly like the sync that pulled them.
 */
export const mailAliasesOf = (g: GraphUser): string[] => {
  const upn = g.userPrincipalName.trim().toLowerCase();
  const aliases = [
    g.mail ?? "",
    ...(g.proxyAddresses ?? [])
      .filter((p) => /^smtp:/i.test(p))
      .map((p) => p.slice("smtp:".length)),
  ]
    .map((a) => a.trim().toLowerCase())
    .filter((a) => a !== "" && a !== upn);
  return [...new Set(aliases)];
};

export type DirectoryRow = {
  graphId: string;
  upn: string;
  displayName: string | null;
  accountEnabled: boolean;
  mailAliases?: readonly string[];
};

const normalizeAddress = (address: string): string =>
  address.trim().toLowerCase();

/** Lowest graphId first: a fixed order that does not depend on row order. */
const byGraphId = (a: DirectoryRow, b: DirectoryRow): number =>
  a.graphId < b.graphId ? -1 : a.graphId > b.graphId ? 1 : 0;

/**
 * Every directory user claiming each address, as UPN or as a mail alias,
 * sorted by graphId. The basis for seat correlation and exclusions, so both
 * are independent of the order the rows arrive in (Graph order in a sync,
 * database order in a re-analysis).
 */
export const addressClaimantsOf = (
  rows: readonly DirectoryRow[],
): Map<string, { upnOwners: DirectoryRow[]; all: DirectoryRow[] }> => {
  const claims = new Map<
    string,
    { upnOwners: DirectoryRow[]; all: DirectoryRow[] }
  >();
  const claim = (address: string, row: DirectoryRow, asUpn: boolean) => {
    if (address === "") return;
    const entry = claims.get(address) ?? { upnOwners: [], all: [] };
    if (asUpn) entry.upnOwners.push(row);
    if (!entry.all.includes(row)) entry.all.push(row);
    claims.set(address, entry);
  };
  for (const r of rows) {
    const upn = normalizeAddress(r.upn);
    claim(upn, r, true);
    for (const alias of r.mailAliases ?? []) {
      const address = normalizeAddress(alias);
      if (address !== upn) claim(address, r, false);
    }
  }
  for (const entry of claims.values()) {
    entry.upnOwners.sort(byGraphId);
    entry.all.sort(byGraphId);
  }
  return claims;
};

/**
 * Directory identities for connector seat matching: one entry per address a
 * user is reachable under (UPN and mail aliases), lowercased, sorted by
 * address. An address that is some user's UPN always belongs to that user,
 * even when another user lists it as an alias; an alias shared by several
 * users goes to the lowest graphId. The same function serves a fresh sync
 * (joined users) and every analysis from the database (stored tenant_users
 * rows), and neither depends on row order, so both correlate identically.
 * CSV-imported directories have no aliases and match on the UPN alone.
 */
export const directoryIdentitiesOf = (
  rows: readonly DirectoryRow[],
): EntraIdentity[] =>
  [...addressClaimantsOf(rows).entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([address, { upnOwners, all }]) => {
      const owner = upnOwners[0] ?? all[0]!;
      return {
        graphId: owner.graphId,
        upn: address,
        displayName: owner.displayName,
        accountEnabled: owner.accountEnabled,
      };
    });

export { COPILOT_SKU_ID };
