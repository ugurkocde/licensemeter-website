import { randomUUID } from "node:crypto";
import { runNightlyReclaimPolicies } from "~/server/reclaim/policyRuns";
import { carryOnPremisesLogons } from "~/server/onPremisesLogons";
import { readAssigningGroups } from "~/server/reclaim/licenseGroups";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  notInArray,
  sql,
} from "drizzle-orm";

import { startTrialAfterFirstSync } from "~/server/trialStore";
import { db, type Db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import {
  adobeToken,
  currentFindingFilter,
  microsoftToken,
  readSourceTokens,
  saasToken,
  type SourceTokens,
  withSourceLock,
} from "~/server/connectorPurge";
import {
  PSEUDONYMISED_KEY_PREFIX,
  pseudonymisedDedupeKey,
} from "~/server/retention";
import { logErrorText, OpsSafeError, opsErrorText } from "~/server/opsError";
import {
  adobeConnections,
  adobeUsers as adobeUsersTable,
  aiSpendDaily,
  findings,
  msConnections,
  priceBook,
  saasConnections,
  saasSeats as saasSeatsTable,
  snapshots,
  savingsLedger,
  syncRuns,
  licenseAssigningGroups,
  tenantSkus,
  tenants,
  tenantUsers,
} from "~/server/db/schema";
import { DemoAdobeClient, UmapiClient } from "~/server/adobe/client";
import { adobePriceKey, analyzeAdobeWaste } from "~/server/adobe/analyze";
import { analyzeSaasWaste, saasPriceKey } from "~/server/saas/analyze";
import {
  buildSaasClient,
  DEMO_SAAS_PRICES,
  demoSaasClient,
  githubCopilotDefaultPriceCents,
  IMPORT_PROVIDERS,
  SAAS_PROVIDERS,
  type AiSpendClient,
  type SaasClient,
} from "~/server/saas/registry";
import { decryptSecret, secretAad } from "~/server/crypto";
import type { AdobeUser, SaasProvider, SaasSeat } from "~/server/types";
import { DemoGraphClient } from "~/server/graph/demoGraph";
import { msGraphClientForTenant } from "~/server/graph/msConnection";
import {
  cleanPartNumber,
  skuDefaultPriceCents,
  skuDisplayName,
} from "~/server/graph/skuCatalog";
import {
  GraphHttpError,
  isConcealedUpn,
  PremiumLicenseRequiredError,
  type ActivationsReport,
  type ActiveUserDetailReport,
  type CopilotUsageRow,
  type GraphClient,
  type GraphSubscribedSku,
  type GraphUser,
  type M365AppUsageReport,
  type MailboxUsageReport,
  type UsageReportRow,
} from "~/server/graph/types";
import { emailEnabled } from "~/server/email";
import { deliverOnce } from "~/server/emailDelivery";
import { leakAlertMessage } from "~/server/leakAlertMessage";
import { pickLeakFindings } from "~/server/leakAlerts";
import {
  classifyMsAuthError,
  CONSENT_MISSING_VERIFY_ERROR,
} from "~/lib/msAuthError";
import { notifyOps } from "~/server/ops";
import { enqueueChatEvent } from "~/server/chat/dispatch";
import { drainChatDeliveries } from "~/server/chat/delivery";
import { maybeAutoDisconnectMicrosoft } from "~/server/sync/autoOffboard";
import { workspaceAdminEmails } from "~/server/workspaceEmail";
import { aiSpendSinceDay } from "~/server/sync/aiSpendWindow";
import { snapshotRightSizeCents } from "~/lib/rightSizeTrend";
import { optionalStepDeadline } from "~/server/sync/deadline";
import { errText } from "~/server/sync/errText";
import { createStepLog, persistRunSteps } from "~/server/sync/stepProgress";
import { textSet } from "~/server/sync/textSet";
import {
  lockTenantForWorkspaceUpdate,
  WorkspaceUpdateInProgressError,
} from "~/server/sync/lockTenant";
import { mergeAdobeUsers, mergeSaasSeats } from "~/server/sync/mergeByEmail";
import {
  subscriptionTermsBySku,
  type SkuTerms,
} from "~/server/sync/subscriptionTerms";
import { connectorSeatExclusion } from "~/server/sync/connectorExclusions";
import { directoryIdentitiesOf, joinSignals } from "~/server/sync/join";
import type {
  ActivitySignal,
  SyncRunStatus,
  SyncStep,
  UsageProfile,
  WasteRuleId,
} from "~/server/types";
import {
  analyzeWaste,
  assignedSeatsOf,
  COPILOT_AGGREGATE_KEY,
  isCopilotActivitySku,
  isCopilotSku,
  isShelfwareExempt,
  paidSeatsOf,
  purchasedSeatsOf,
  type WasteFinding,
  type WasteInput,
} from "~/server/waste/engine";

import { applyReclaimed, reclaimedSince } from "~/server/reclaim/syncView";
import { reconcileSavings, savingsSubjects } from "~/server/savings/reconcile";
import { recoverSalesforceAliases } from "~/server/savings/legacySalesforce";
import {
  salesforceInventory,
  type SalesforceAliases,
} from "~/server/savings/salesforce";
import { resolutionOf } from "~/server/savings/resolution";
import {
  comparableWaste,
  findingSource,
  groupSaasSeats,
  licenseSpend,
  vendorLabel,
  type SeatSource,
} from "~/server/waste/spend";
import { isRightSizingRule } from "~/lib/rules";
import { loadLicenseSpend } from "~/server/waste/spendStore";

const chunk = <T>(arr: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};

/**
 * Daily snapshot breakdown of purchased and assigned seats for the same SKUs
 * included in the totals.
 */
const bySkuOf = (
  skus: readonly {
    skuId: string;
    skuPartNumber: string;
    prepaidEnabled: number;
    consumedUnits: number;
    trialUnits?: number;
  }[],
): Record<string, { purchased: number; assigned: number }> =>
  Object.fromEntries(
    skus
      .filter((s) => !isShelfwareExempt(s.skuPartNumber, s.skuId))
      .map((s) => [
        s.skuId,
        { purchased: paidSeatsOf(s), assigned: s.consumedUnits },
      ]),
  );

const emptyUsageMessage = (report: ActiveUserDetailReport): string => {
  const reason = !report.hasHeader
    ? "no CSV header"
    : report.dataRowCount === 0
      ? "header only"
      : report.rows.length === 0
        ? "no user rows"
        : "no rows matched a licensed directory user";
  const details = [reason];
  if (report.reportRefreshDate)
    details.push(`report refresh date ${report.reportRefreshDate}`);
  if (report.bodyBytes !== undefined) details.push(`${report.bodyBytes} bytes`);
  return `Microsoft returned an empty usage report (${details.join(", ")})`;
};

const INACTIVITY_RULES: WasteRuleId[] = ["inactive_90d", "never_active"];
const COPILOT_RULES: WasteRuleId[] = ["copilot_unused", "copilot_chat_only"];
const COPILOT_PLANS = new Set([
  "a62f8878-de10-42f3-b68f-6149a25ceb97", // M365_COPILOT_APPS
  "3f30311c-6b1e-48a4-ab79-725b469da960", // M365_COPILOT_BUSINESS_CHAT
]);
const isCopilotAggregate = (finding: WasteFinding) =>
  finding.rule === "copilot_unused" &&
  finding.graphUserId === null &&
  finding.detail.aggregate === true;
const USAGE_REPORT_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;

const analyzeWasteWithCoverage = async (
  tenantId: string,
  input: WasteInput,
  database = db,
) => {
  const needInactivity =
    input.activitySignal === "unknown" ||
    (input.activitySignal === "full" && input.copilotReportUnavailable);
  const needCopilot =
    input.copilotReportUnavailable && input.copilotSignal !== "none";
  const needRightSize =
    (input.activitySignal === "full" || needInactivity) &&
    input.rightSizeReportAvailability !== undefined &&
    Object.values(input.rightSizeReportAvailability).includes(false);
  if (!needInactivity && !needRightSize && !needCopilot)
    return analyzeWaste(input);
  const rulesToLoad: WasteRuleId[] = [
    ...(needInactivity ? INACTIVITY_RULES : []),
    ...(needCopilot ? COPILOT_RULES : []),
    ...(needRightSize ? (["right_size"] as const) : []),
  ];
  const loadPrevious = (session: Db) =>
    session.query.findings.findMany({
      where: and(
        eq(findings.tenantId, tenantId),
        inArray(findings.rule, rulesToLoad),
        inArray(findings.status, ["open", "acknowledged"]),
      ),
    });
  const previous =
    database === db
      ? await withTenant(db, tenantId, loadPrevious)
      : await loadPrevious(database);
  const previousInactivity = needInactivity
    ? new Map(
        previous
          .filter((f) => INACTIVITY_RULES.includes(f.rule))
          .map((f) => [f.dedupeKey, f]),
      )
    : undefined;
  const previousRightSize = needRightSize
    ? new Map(
        previous
          .filter((f) => f.rule === "right_size")
          .map((f) => [f.dedupeKey, f]),
      )
    : undefined;
  const current = analyzeWaste({
    ...input,
    previousInactivity,
    previousRightSize,
    previousCopilot: needCopilot
      ? new Map(
          previous
            .filter((f) => COPILOT_RULES.includes(f.rule))
            .map((f) => [
              isCopilotAggregate(f) ? COPILOT_AGGREGATE_KEY : f.dedupeKey,
              f,
            ]),
        )
      : undefined,
  });
  // An empty directory response leaves the stored directory in place.
  return input.activitySignal === "unknown" && input.users.length === 0
    ? current.concat(
        previous.filter(
          (f) => INACTIVITY_RULES.includes(f.rule) && f.graphUserId !== null,
        ),
      )
    : current;
};

/** Milliseconds since `start`, recorded on every step to diagnose slow syncs. */
const since = (start: number): number => Date.now() - start;

/** Steps that need a Graph credential; skipped when Microsoft is not connected. */
const MICROSOFT_STEPS = [
  "subscribedSkus",
  "subscriptions",
  "reportSettings",
  "users",
  "usageReports",
  "copilotUsage",
  "activationsReport",
  "m365AppUsage",
  "mailboxUsage",
] as const satisfies readonly SyncStep["step"][];

export type SyncResult =
  | {
      runId: string;
      status: SyncRunStatus;
      steps: SyncStep[];
    }
  | { runId: null; status: "running"; steps: [] };

/**
 * Pull daily cost rows for an AI connector and upsert them. The first sync
 * backfills as far as the provider exposes (OpenAI 180 days, Anthropic ~90);
 * later syncs re-pull from seven days before the newest stored day so
 * late-settling costs heal (window sizing lives in aiSpendWindow.ts). Failures
 * become a warning step and never disturb the member analysis already
 * collected for the provider.
 */
const syncAiSpend = async (
  tenantId: string,
  provider: "openai" | "anthropic",
  client: AiSpendClient,
  now: Date,
  record: (step: SyncStep) => void,
  /** The connection identity the run read; rows are written only while it holds. */
  token: string | undefined,
  deadline?: number,
): Promise<void> => {
  const step = `${provider}Spend` as const;
  const started = Date.now();
  try {
    const ensureWithinDeadline = (): void => {
      if (deadline !== undefined && Date.now() >= deadline) {
        throw new Error("Sync deadline reached");
      }
    };
    ensureWithinDeadline();
    const [latest] = await withTenant(db, tenantId, (session) =>
      session
        .select({ day: sql<string | null>`max(${aiSpendDaily.day})` })
        .from(aiSpendDaily)
        .where(
          and(
            eq(aiSpendDaily.tenantId, tenantId),
            eq(aiSpendDaily.provider, provider),
          ),
        ),
    );
    const sinceDay = aiSpendSinceDay(latest?.day ?? null, provider, now);
    ensureWithinDeadline();
    const rows = await client.getSpend(sinceDay, deadline);
    for (const batch of chunk(rows, 250)) {
      ensureWithinDeadline();
      const written = await withSourceLock(tenantId, async (tx) => {
        if ((await readSourceTokens(tx, tenantId)).saas[provider] !== token)
          return false;
        await tx
          .insert(aiSpendDaily)
          .values(
            batch.map((r) => ({
              tenantId,
              provider,
              day: r.day,
              category: r.category,
              amountCents: r.amountCents,
              syncedAt: now,
            })),
          )
          .onConflictDoUpdate({
            target: [
              aiSpendDaily.tenantId,
              aiSpendDaily.provider,
              aiSpendDaily.day,
              aiSpendDaily.category,
            ],
            set: {
              amountCents: sql`excluded.amount_cents`,
              syncedAt: sql`excluded.synced_at`,
            },
          });
        return true;
      });
      // Disconnected meanwhile: nothing more is written.
      if (!written) break;
    }
    record({
      step,
      status: "ok",
      count: rows.length,
      durationMs: since(started),
    });
  } catch (err) {
    record({
      step,
      status: "warning",
      message: errText(err, { warning: { tenantId, step } }),
      durationMs: since(started),
    });
  }
};

/**
 * Full sync for one tenant: pull Graph data, persist the snapshot, run the
 * waste analysis, diff findings, and record a per-step run log. Non-critical
 * steps degrade to warnings; the sync continues with what it has.
 *
 * An injected client overrides the default selection: the delegated instant
 * scan passes a DelegatedGraphClient bound to the admin's one-shot token.
 */
export const runSync = async (
  tenantId: string,
  {
    client: clientOverride,
    deadline,
    nightly = false,
  }: { client?: GraphClient; deadline?: number; nightly?: boolean } = {},
): Promise<SyncResult> => {
  const tenant = await withTenant(db, tenantId, (session) =>
    session.query.tenants.findFirst({
      where: eq(tenants.id, tenantId),
    }),
  );
  if (!tenant) throw new Error(`Unknown tenant ${tenantId}`);

  // The identity of each source as this run reads it. Every write of a
  // source's data checks, under the workspace's source lock, that the source
  // is still connected with the same identity; a source disconnected (or
  // reconnected elsewhere) in between is not written (see connectorPurge).
  // Microsoft's token comes from the same tenant row the Graph client is
  // built from (the managed fallback uses tenant.tid), so a disconnect after
  // that read still counts as a change and the run's writes are dropped.
  const msConnAtRead = await withTenant(db, tenantId, (session) =>
    session.query.msConnections.findFirst({
      where: eq(msConnections.tenantId, tenantId),
      columns: {
        mode: true,
        tid: true,
        generation: true,
        lastVerifyError: true,
      },
    }),
  );
  const readWith: SourceTokens = {
    microsoft: microsoftToken(tenant.tid, msConnAtRead),
    adobe: null,
    saas: {},
  };

  /** True once the request budget is spent: optional sources are skipped. */
  const outOfTime = (): boolean =>
    deadline !== undefined && Date.now() >= deadline;

  // A workspace that connected Adobe or SaaS tools but never Microsoft has no
  // Graph credential: the Microsoft steps are recorded as skipped and the run
  // continues with the connector steps and the analysis. Same condition as
  // resolveMsCredential's "no Microsoft tenant connected" rejection.
  const connection = tenant.isDemo ? undefined : msConnAtRead;
  const hasMicrosoft =
    Boolean(clientOverride) ||
    tenant.isDemo ||
    tenant.tid !== null ||
    Boolean(connection);
  const consentMissing =
    connection?.mode === "managed" &&
    connection.lastVerifyError === CONSENT_MISSING_VERIFY_ERROR;
  const client: GraphClient | null = hasMicrosoft
    ? (clientOverride ??
      (tenant.isDemo
        ? new DemoGraphClient()
        : await msGraphClientForTenant(
            tenant,
            deadline,
            consentMissing ? { waits: [] } : undefined,
          )))
    : null;

  // Fail runs stuck in "running" (crashed process) so the lock cannot
  // deadlock. The threshold must STRICTLY exceed the worst-case wall-clock of a
  // healthy run, or a slow-but-live sync gets force-failed while still writing,
  // letting a second run insert and the two writers prune each other's rows.
  // Worst case stays well under 10 min: the route deadline caps the whole pull
  // (every retry, throttle sleep and Graph request clamps to it), and the local
  // analysis and write after the pull is bounded by the data size. 20 min leaves
  // generous headroom above that ceiling while still clearing a truly dead row
  // before the next nightly cron, and keeps the instant-scan poller from showing
  // "syncing" indefinitely after a hard kill.
  const STALE_RUN_MS = 20 * 60 * 1000;
  const started = await withTenant(db, tenantId, (session) =>
    session.transaction(async (tx) => {
      // A backfill holds this lock until all repairs for this tenant commit.
      await lockTenantForWorkspaceUpdate(tx, tenantId);
      await tx
        .update(syncRuns)
        .set({ status: "failed", error: "stale run", finishedAt: new Date() })
        .where(
          and(
            eq(syncRuns.tenantId, tenantId),
            eq(syncRuns.status, "running"),
            lt(syncRuns.startedAt, new Date(Date.now() - STALE_RUN_MS)),
          ),
        );

      // The partial unique index holds the guard for the rest of the sync.
      const [run] = await tx
        .insert(syncRuns)
        .values({ tenantId, status: "running" })
        .onConflictDoNothing({
          target: syncRuns.tenantId,
          where: sql`${syncRuns.status} = 'running'`,
        })
        .returning({ id: syncRuns.id });
      if (run) return { runId: run.id, inFlight: false };

      const inFlight = await tx.query.syncRuns.findFirst({
        where: and(
          eq(syncRuns.tenantId, tenantId),
          eq(syncRuns.status, "running"),
        ),
      });
      if (!inFlight)
        throw new Error("The concurrent sync already finished. Retry sync.");
      return { runId: inFlight.id, inFlight: true };
    }),
  ).catch((error: unknown) => {
    if (error instanceof WorkspaceUpdateInProgressError) return null;
    throw error;
  });
  if (!started) return { runId: null, status: "running", steps: [] };
  const { runId } = started;
  if (started.inFlight) return { runId, status: "running", steps: [] };

  // Each recorded step is also written to the running row, so the status poll
  // can show progress before the run finishes.
  const log = createStepLog((soFar) => persistRunSteps(tenantId, runId, soFar));
  const { steps, record } = log;
  const now = new Date();

  try {
    // Demo workspaces self-heal their price book: visitors may edit prices,
    // so every demo sync drops the rows and the prefill blocks below rebuild
    // them from the one canonical source (skuCatalog defaults plus the
    // DEMO_ADOBE_PRICES / DEMO_SAAS_PRICES estimates, source "default"),
    // before the analysis reads prices. Keeps the live demo aligned with the
    // marketing figures in demoFigures.ts; never touches non-demo tenants.
    if (tenant.isDemo) {
      await withTenant(db, tenantId, (session) =>
        session.delete(priceBook).where(eq(priceBook.tenantId, tenantId)),
      );
    }

    // --- Pull phase -----------------------------------------------------
    let orgName: string | null = null;
    let skus: GraphSubscribedSku[] = [];
    /** Per-SKU trial seats and renewal dates; null keeps the stored values. */
    let skuTerms: Map<string, SkuTerms> | null = new Map();
    let concealmentSetting: boolean | null = null;
    let graphUsers: GraphUser[] = [];
    /** When this sync began reading Microsoft, and when the SKU read returned. */
    const graphReadStart = new Date();
    let skusReadAt = graphReadStart;
    let hasP1 = true;
    let usageRows: UsageReportRow[] = [];
    let usageReportUnavailable = false;
    const loadStoredActivity = (copilotOnly = false) =>
      withTenant(db, tenantId, (session) =>
        session.query.tenantUsers.findMany({
          where: and(
            eq(tenantUsers.tenantId, tenantId),
            copilotOnly
              ? sql`${tenantUsers.workloadActivity} ->> 'copilot' is not null`
              : undefined,
          ),
          columns: {
            graphId: true,
            lastActivity: true,
            workloadActivity: true,
          },
        }),
      );
    let storedActivity:
      Awaited<ReturnType<typeof loadStoredActivity>> | undefined;
    let copilotReportUnavailable = false;
    let copilotRows: CopilotUsageRow[] = [];
    const copilotEntitledSkuIds = new Set<string>();
    const licensedWithoutCopilot = new Set<string>();
    let activations: ActivationsReport | undefined;
    let appUsage: M365AppUsageReport | undefined;
    let mailbox: MailboxUsageReport | undefined;
    let previousUsageProfiles: Map<string, UsageProfile | null> | undefined;

    if (!client) {
      for (const step of MICROSOFT_STEPS) {
        record({
          step,
          status: "skipped",
          message: "Microsoft 365 is not connected",
          durationMs: 0,
        });
      }
    } else {
      let started = Date.now();
      try {
        // Graph returns some part numbers with zero-width characters; the
        // upsert below rewrites stored rows with the cleaned value.
        skus = (await client.getSubscribedSkus()).map((s) => ({
          ...s,
          skuPartNumber: cleanPartNumber(s.skuPartNumber),
        }));
        skusReadAt = new Date();
        record({
          step: "subscribedSkus",
          status: "ok",
          count: skus.length,
          durationMs: since(started),
        });
      } catch (err) {
        record({
          step: "subscribedSkus",
          status: "failed",
          message: errText(err, { log: false }),
          durationMs: since(started),
        });
        throw err; // critical: nothing useful without SKUs
      }

      // Read the name only after the critical SKU pull, so the non-critical
      // lookup cannot consume the propagation budget the SKU retry needs.
      orgName = await client.getOrganizationName();

      started = Date.now();
      try {
        concealmentSetting = await client.getReportConcealment();
        record({
          step: "reportSettings",
          status: concealmentSetting === null ? "warning" : "ok",
          message:
            concealmentSetting === null
              ? "Could not read /admin/reportSettings"
              : `displayConcealedNames=${concealmentSetting}`,
          durationMs: since(started),
        });
      } catch {
        record({
          step: "reportSettings",
          status: "warning",
          durationMs: since(started),
        });
      }

      started = Date.now();
      try {
        const signInStarted = Date.now();
        try {
          graphUsers = await client.listUsers({ includeSignInActivity: true });
          record({
            step: "signInActivity",
            status: "ok",
            durationMs: since(signInStarted),
          });
        } catch (err) {
          if (err instanceof PremiumLicenseRequiredError) {
            hasP1 = false;
            record({
              step: "signInActivity",
              status: "skipped",
              message:
                "Sign-in activity unavailable (no Entra ID P1/P2, or AuditLog.Read.All not granted); falling back to usage reports",
              durationMs: since(signInStarted),
            });
            graphUsers = await client.listUsers({
              includeSignInActivity: false,
            });
          } else {
            throw err;
          }
        }
        record({
          step: "users",
          status: "ok",
          count: graphUsers.length,
          durationMs: since(started),
        });
      } catch (err) {
        record({
          step: "users",
          status: "failed",
          message: errText(err, { log: false }),
          durationMs: since(started),
        });
        throw err; // critical
      }

      // Trial seats and renewal dates, read after the critical directory
      // pulls on a bounded budget of its own, so throttling here can never
      // starve them or the reports that follow. Never critical: without the
      // data the shelfware rule counts every prepaid seat as paid, as before.
      started = Date.now();
      const subscriptionsDeadline = optionalStepDeadline(deadline);
      if (!client.getSubscriptions) {
        record({
          step: "subscriptions",
          status: "skipped",
          message: "Trial and renewal data is not read by this connection",
          durationMs: 0,
        });
      } else if (subscriptionsDeadline === null) {
        skuTerms = null; // keep the stored values
        record({
          step: "subscriptions",
          status: "skipped",
          message:
            "Not enough sync time left; kept the last trial and renewal data",
          durationMs: 0,
        });
      } else {
        try {
          const subscriptions = (
            await client.getSubscriptions(subscriptionsDeadline)
          ).map((s) => ({
            ...s,
            skuPartNumber: cleanPartNumber(s.skuPartNumber),
          }));
          skuTerms = subscriptionTermsBySku(subscriptions);
          record({
            step: "subscriptions",
            status: "ok",
            count: subscriptions.length,
            durationMs: since(started),
          });
        } catch (err) {
          const denied =
            err instanceof GraphHttpError &&
            (err.status === 401 || err.status === 403);
          // Denied: this tenant does not expose the data, so trial seats are
          // not adjusted at all. Transient failure or timeout: keep the stored
          // values so trial seats do not flip into shelfware for one run.
          if (!denied) skuTerms = null;
          record({
            step: "subscriptions",
            status: denied ? "skipped" : "warning",
            message: denied
              ? "Trial and renewal data is not available for this tenant"
              : errText(err, { warning: { tenantId, step: "subscriptions" } }),
            durationMs: since(started),
          });
        }
      }

      started = Date.now();
      let report: ActiveUserDetailReport | undefined;
      try {
        report = await client.getActiveUserDetail("D90");
      } catch (err) {
        record({
          step: "usageReports",
          status: "warning",
          message: errText(err, {
            warning: { tenantId, step: "usageReports" },
          }),
          durationMs: since(started),
        });
      }

      for (const sku of skus) {
        if (
          isCopilotActivitySku(sku.skuId, sku.skuPartNumber) ||
          sku.servicePlans?.some((p) =>
            COPILOT_PLANS.has(p.servicePlanId.toLowerCase()),
          )
        )
          copilotEntitledSkuIds.add(sku.skuId.toLowerCase());
      }
      const licensedUpns = new Set<string>();
      const copilotUpns = new Set<string>();
      const standaloneUpns = new Set<string>();
      const includesCopilot = ({ skuId }: { skuId: string }) =>
        copilotEntitledSkuIds.has(skuId.toLowerCase()) ||
        isCopilotActivitySku(skuId);
      for (const user of graphUsers) {
        const upn = user.userPrincipalName.toLowerCase();
        // Graph can retain a failed group assignment after the last seat
        // is gone. Keep coverage and the stored inventory in agreement.
        if (user.licenseAssignmentStates?.length) {
          user.licenseAssignmentStates = user.licenseAssignmentStates.filter(
            (path) =>
              (path.state !== "Error" && path.state !== "Disabled") ||
              !includesCopilot(path) ||
              user.assignedLicenses.some(
                (l) => l.skuId.toLowerCase() === path.skuId.toLowerCase(),
              ),
          );
        }
        const assignments = user.licenseAssignmentStates?.length
          ? user.licenseAssignmentStates
          : user.assignedLicenses;
        if (!assignments.length) continue;
        licensedUpns.add(upn);
        if (assignments.some(({ skuId }) => isCopilotSku(skuId)))
          standaloneUpns.add(upn);
        if (assignments.some(includesCopilot)) copilotUpns.add(upn);
        else licensedWithoutCopilot.add(user.id);
      }
      // Concealed identities can still supply a usable tenant-wide count.
      if (
        report?.rows.some(
          (row) =>
            isConcealedUpn(row.userPrincipalName) ||
            licensedUpns.has(row.userPrincipalName.toLowerCase()),
        )
      ) {
        usageRows = report.rows;
      } else {
        storedActivity = await loadStoredActivity();
        // Stored dates and counts remain useful even during a long outage.
        // Recent successful report steps also cover reports with only null
        // dates. That evidence expires after 30 days without fresh rows.
        usageReportUnavailable =
          (tenant.usageAggregate?.totalCount ?? 0) > 0 ||
          storedActivity.some(({ workloadActivity: w }) =>
            [w?.exchange, w?.oneDrive, w?.sharePoint, w?.teams].some(Boolean),
          ) ||
          Boolean(
            await withTenant(db, tenantId, (session) =>
              session.query.syncRuns.findFirst({
                where: and(
                  eq(syncRuns.tenantId, tenantId),
                  inArray(syncRuns.status, ["success", "partial"]),
                  gte(
                    syncRuns.startedAt,
                    new Date(now.getTime() - USAGE_REPORT_LOOKBACK_MS),
                  ),
                  sql`jsonb_path_exists(${syncRuns.steps}, '$[*] ? (@.step == "usageReports" && @.status == "ok" && @.count > 0)')`,
                ),
                columns: { id: true },
              }),
            ),
          );
      }

      if (report) {
        record({
          step: "usageReports",
          status: usageReportUnavailable ? "warning" : "ok",
          message: usageReportUnavailable
            ? emptyUsageMessage(report)
            : undefined,
          count: usageRows.length,
          durationMs: since(started),
        });
      }

      started = Date.now();
      // An empty directory cannot establish that the last seat was removed.
      const hadCopilotCoverage =
        tenant.copilotReportUnavailable === true ||
        (tenant.copilotSignal ?? "none") !== "none";
      const mayHaveCopilotSeats =
        (graphUsers.length === 0 && hadCopilotCoverage) ||
        copilotUpns.size > 0 ||
        skus.some(
          (s) =>
            copilotEntitledSkuIds.has(s.skuId.toLowerCase()) &&
            s.consumedUnits > 0,
        );
      try {
        const rows = await client.getCopilotUsage("D90");
        // A named date is evidence of activity even after the add-on was
        // removed. It cannot establish coverage for other people's seats.
        copilotRows = rows.filter((row) => {
          if (isConcealedUpn(row.userPrincipalName)) return mayHaveCopilotSeats;
          const upn = row.userPrincipalName.toLowerCase();
          return (
            copilotUpns.has(upn) ||
            (row.lastActivityDate && licensedUpns.has(upn))
          );
        });
        const expected = standaloneUpns.size ? standaloneUpns : copilotUpns;
        if (
          mayHaveCopilotSeats &&
          (hadCopilotCoverage || copilotRows.length > 0) &&
          !copilotRows.some(
            (row) =>
              isConcealedUpn(row.userPrincipalName) ||
              expected.has(row.userPrincipalName.toLowerCase()),
          )
        ) {
          // An initial empty report is legitimate. After an error or a
          // populated report, an empty response cannot establish recovery.
          copilotReportUnavailable = true;
        }
        record({
          step: "copilotUsage",
          status: copilotReportUnavailable ? "warning" : "ok",
          message: copilotReportUnavailable
            ? "Microsoft returned no usable Copilot usage rows for current seats. Checks that need the report are paused."
            : undefined,
          count: copilotRows.length,
          durationMs: since(started),
        });
      } catch (err) {
        copilotReportUnavailable = mayHaveCopilotSeats;
        record({
          step: "copilotUsage",
          status: copilotReportUnavailable ? "warning" : "skipped",
          message: copilotReportUnavailable
            ? errText(err, { warning: { tenantId, step: "copilotUsage" } })
            : "No assigned Microsoft 365 Copilot seats",
          durationMs: since(started),
        });
      }
      if (copilotReportUnavailable || licensedWithoutCopilot.size) {
        storedActivity ??= await loadStoredActivity(true);
      }

      started = Date.now();
      const activationsDeadline = optionalStepDeadline(deadline);
      if (!client.getOffice365ActivationsUserDetail) {
        record({
          step: "activationsReport",
          status: "skipped",
          durationMs: 0,
        });
      } else if (activationsDeadline === null) {
        record({
          step: "activationsReport",
          status: "skipped",
          message:
            "Not enough sync time left; kept the last activations report data",
          durationMs: 0,
        });
      } else {
        try {
          activations =
            await client.getOffice365ActivationsUserDetail(activationsDeadline);
          record({
            step: "activationsReport",
            status: activations.hasHeader ? "ok" : "warning",
            message: activations.hasHeader
              ? undefined
              : "Activations report returned no usable header",
            count: activations.rows.length,
            durationMs: since(started),
          });
        } catch (err) {
          record({
            step: "activationsReport",
            status: "warning",
            message: errText(err, {
              warning: { tenantId, step: "activationsReport" },
            }),
            durationMs: since(started),
          });
        }
      }

      started = Date.now();
      const appUsageDeadline = optionalStepDeadline(deadline);
      if (!client.getM365AppUserDetail) {
        record({
          step: "m365AppUsage",
          status: "skipped",
          durationMs: 0,
        });
      } else if (appUsageDeadline === null) {
        record({
          step: "m365AppUsage",
          status: "skipped",
          message:
            "Not enough sync time left; kept the last Microsoft 365 app usage data",
          durationMs: 0,
        });
      } else {
        try {
          appUsage = await client.getM365AppUserDetail("D90", appUsageDeadline);
          record({
            step: "m365AppUsage",
            status: appUsage.hasHeader ? "ok" : "warning",
            message: appUsage.hasHeader
              ? undefined
              : "Microsoft 365 app usage report returned no usable header",
            count: appUsage.rows.length,
            durationMs: since(started),
          });
        } catch (err) {
          record({
            step: "m365AppUsage",
            status: "warning",
            message: errText(err, {
              warning: { tenantId, step: "m365AppUsage" },
            }),
            durationMs: since(started),
          });
        }
      }

      started = Date.now();
      const mailboxDeadline = optionalStepDeadline(deadline);
      if (!client.getMailboxUsageDetail) {
        record({
          step: "mailboxUsage",
          status: "skipped",
          durationMs: 0,
        });
      } else if (mailboxDeadline === null) {
        record({
          step: "mailboxUsage",
          status: "skipped",
          message:
            "Not enough sync time left; kept the last mailbox usage data",
          durationMs: 0,
        });
      } else {
        try {
          mailbox = await client.getMailboxUsageDetail("D7", mailboxDeadline);
          record({
            step: "mailboxUsage",
            status: mailbox.hasHeader ? "ok" : "warning",
            message: mailbox.hasHeader
              ? undefined
              : "Mailbox usage report returned no usable header",
            count: mailbox.rows.length,
            durationMs: since(started),
          });
        } catch (err) {
          record({
            step: "mailboxUsage",
            status: "warning",
            message: errText(err, {
              warning: { tenantId, step: "mailboxUsage" },
            }),
            durationMs: since(started),
          });
        }
      }

      if (
        !activations?.hasHeader ||
        !appUsage?.hasHeader ||
        !mailbox?.hasHeader
      ) {
        const storedProfiles = await withTenant(db, tenantId, (session) =>
          session.query.tenantUsers.findMany({
            where: eq(tenantUsers.tenantId, tenantId),
            columns: { graphId: true, usageProfile: true },
          }),
        );
        previousUsageProfiles = new Map(
          storedProfiles.map((u) => [u.graphId, u.usageProfile]),
        );
      }
    }

    // --- Adobe: entitlements for offboarding-leak detection ----------------
    let adobeRows: AdobeUser[] = [];
    let adobeActive = false;
    const adobeConn = await withTenant(db, tenantId, (session) =>
      session.query.adobeConnections.findFirst({
        where: eq(adobeConnections.tenantId, tenantId),
      }),
    );
    readWith.adobe = adobeToken(adobeConn);
    if (tenant.isDemo || adobeConn) {
      adobeActive = true;
      const started = Date.now();
      try {
        if (outOfTime()) {
          throw new Error("Sync deadline reached; using stored data");
        }
        const adobeClient = tenant.isDemo
          ? new DemoAdobeClient()
          : new UmapiClient({
              orgId: adobeConn!.orgId,
              clientId: adobeConn!.clientId,
              clientSecret: decryptSecret(
                adobeConn!.clientSecretEnc,
                secretAad(adobeConn!.tenantId, "adobe", "clientSecretEnc"),
              ),
            });
        adobeRows = mergeAdobeUsers(await adobeClient.getUsers());
        record({
          step: "adobeUsers",
          status: "ok",
          count: adobeRows.length,
          durationMs: since(started),
        });
        if (adobeConn) {
          await withTenant(db, tenantId, (session) =>
            session
              .update(adobeConnections)
              .set({ lastSyncAt: now, lastSyncStatus: "ok" })
              .where(
                and(
                  eq(adobeConnections.tenantId, tenantId),
                  eq(adobeConnections.generation, adobeConn.generation),
                ),
              ),
          );
        }
      } catch (err) {
        // adobeActive=false skips persistence/pruning; the stored snapshot is
        // analyzed instead so findings survive a transient UMAPI failure
        // rather than auto-resolving and reopening (same pattern as the
        // generic SaaS connectors below).
        adobeActive = false;
        record({
          step: "adobeUsers",
          status: "warning",
          message: errText(err, { warning: { tenantId, step: "adobeUsers" } }),
          durationMs: since(started),
        });
        const stored = await withTenant(db, tenantId, (session) =>
          session.query.adobeUsers.findMany({
            where: eq(adobeUsersTable.tenantId, tenantId),
          }),
        );
        adobeRows = stored.map((r) => ({
          email: r.email,
          status: r.status,
          products: r.products,
        }));
        if (adobeConn) {
          await withTenant(db, tenantId, (session) =>
            session
              .update(adobeConnections)
              .set({ lastSyncAt: now, lastSyncStatus: "failed" })
              .where(
                and(
                  eq(adobeConnections.tenantId, tenantId),
                  eq(adobeConnections.generation, adobeConn.generation),
                ),
              ),
          );
        }
      }
    }

    // --- SaaS connector seats and daily API spend ------------------------
    // Seats per provider that produced data this run. On a transient fetch
    // failure the stored snapshot is analyzed instead, so findings survive a
    // flaky provider API rather than auto-resolving and reopening.
    const saasRows = new Map<SaasProvider, SaasSeat[]>();
    const saasPersist = new Set<SaasProvider>();
    const saasConns = tenant.isDemo
      ? []
      : await withTenant(db, tenantId, (session) =>
          session.query.saasConnections.findMany({
            where: eq(saasConnections.tenantId, tenantId),
          }),
        );
    const activeSaas: SaasProvider[] = tenant.isDemo
      ? [...SAAS_PROVIDERS]
      : saasConns.map((c) => c.provider);
    for (const provider of activeSaas) {
      const conn = saasConns.find((c) => c.provider === provider);
      if (conn) readWith.saas[provider] = saasToken(conn);
      const started = Date.now();
      let live: { client: SaasClient; seats: SaasSeat[] } | undefined;
      try {
        if (outOfTime()) {
          throw new Error("Sync deadline reached; using stored data");
        }
        const saasClient = tenant.isDemo
          ? demoSaasClient(provider)
          : await buildSaasClient(provider, {
              orgRef: conn!.orgRef,
              clientId: conn!.clientId,
              secret: decryptSecret(
                conn!.secretEnc,
                secretAad(conn!.tenantId, conn!.provider, "secretEnc"),
              ),
            });
        live = {
          client: saasClient,
          seats: mergeSaasSeats(await saasClient.getSeats(deadline)),
        };
      } catch (err) {
        record({
          step: `${provider}Seats`,
          status: "warning",
          message: errText(err, {
            warning: { tenantId, step: `${provider}Seats` },
          }),
          durationMs: since(started),
        });
        const stored = await withTenant(db, tenantId, (session) =>
          session.query.saasSeats.findMany({
            where: and(
              eq(saasSeatsTable.tenantId, tenantId),
              eq(saasSeatsTable.provider, provider),
            ),
          }),
        );
        saasRows.set(
          provider,
          stored.map((r) => ({
            email: r.email,
            displayName: r.displayName,
            status: r.status,
            products: r.products,
            lastActiveAt: r.lastActiveAt,
            assignedAt: r.assignedAt,
          })),
        );
      }
      if (live) {
        saasRows.set(provider, live.seats);
        saasPersist.add(provider);
        record({
          step: `${provider}Seats`,
          status: "ok",
          count: live.seats.length,
          durationMs: since(started),
        });
      }

      if (conn) {
        try {
          await withTenant(db, tenantId, (session) =>
            session
              .update(saasConnections)
              .set({ lastSyncAt: now, lastSyncStatus: live ? "ok" : "failed" })
              .where(
                and(
                  eq(saasConnections.tenantId, tenantId),
                  eq(saasConnections.provider, provider),
                  eq(saasConnections.generation, conn.generation),
                ),
              ),
          );
        } catch (err) {
          console.warn(
            "[sync] connector status write failed",
            provider,
            opsErrorText(err),
          );
        }
      }
      if (live && (provider === "openai" || provider === "anthropic")) {
        await syncAiSpend(
          tenantId,
          provider,
          live.client as AiSpendClient,
          now,
          record,
          readWith.saas[provider],
          deadline,
        );
      }
    }

    // Import-based connectors (chatgpt/claude) have no API client: their
    // stored seats are replaced only by a new CSV import and never pruned by
    // sync, but they join the analysis on every run. Demo tenants get their
    // fixtures through the regular loop above instead.
    if (!tenant.isDemo) {
      for (const provider of IMPORT_PROVIDERS) {
        if (saasRows.has(provider)) continue;
        const started = Date.now();
        const stored = await withTenant(db, tenantId, (session) =>
          session.query.saasSeats.findMany({
            where: and(
              eq(saasSeatsTable.tenantId, tenantId),
              eq(saasSeatsTable.provider, provider),
            ),
          }),
        );
        if (stored.length === 0) continue;
        saasRows.set(
          provider,
          stored.map((r) => ({
            email: r.email,
            displayName: r.displayName,
            status: r.status,
            products: r.products,
            lastActiveAt: r.lastActiveAt,
            assignedAt: r.assignedAt,
          })),
        );
        record({
          step: `${provider}Seats`,
          status: "ok",
          count: stored.length,
          message: "imported snapshot",
          durationMs: since(started),
        });
      }
    }

    // A reclaim that removed licenses while this sync was reading Microsoft
    // is not in the view above yet; apply it so the analysis does not undo it.
    if (graphUsers.length > 0)
      applyReclaimed(
        graphUsers,
        skus,
        await reclaimedSince(tenantId, graphReadStart),
        skusReadAt,
      );

    // --- Join + analyze ---------------------------------------------------
    const analysisStarted = Date.now();
    const rightSizeReportAvailability = {
      activations: activations?.hasHeader ?? false,
      appUsage: appUsage?.hasHeader ?? false,
      mailbox: mailbox?.hasHeader ?? false,
    };
    // Share one read during overlapping outages. Restore only the affected
    // workloads so a Copilot-only failure cannot mask fresh Exchange/Teams data.
    const previousActivity =
      storedActivity && (usageReportUnavailable || copilotReportUnavailable)
        ? new Map(storedActivity.map((user) => [user.graphId, user]))
        : undefined;
    const previousCopilotActivity = copilotReportUnavailable
      ? previousActivity
      : storedActivity &&
        new Map(
          storedActivity
            .filter((user) => licensedWithoutCopilot.has(user.graphId))
            .map((user) => [user.graphId, user]),
        );
    const joined = joinSignals({
      graphUsers,
      usageRows,
      copilotRows,
      copilotEntitledSkuIds,
      activationRows: activations?.rows,
      appUsageRows: appUsage?.rows,
      mailboxRows: mailbox?.rows,
      rightSizeReports: rightSizeReportAvailability,
      reportRefreshDates: {
        activations: activations?.reportRefreshDate,
        appUsage: appUsage?.reportRefreshDate,
        mailbox: mailbox?.reportRefreshDate,
      },
      reportsConcealed: concealmentSetting === true,
      hasP1,
      previousActivity: usageReportUnavailable ? previousActivity : undefined,
      previousCopilotActivity,
      previousUsageProfiles,
      reportUnavailable: usageReportUnavailable,
    });
    if (copilotReportUnavailable) {
      joined.copilotSignal = tenant.copilotSignal ?? "none";
      joined.copilotAggregate = tenant.copilotAggregate ?? undefined;
    }

    const previousSkus = await withTenant(db, tenantId, (session) =>
      session.query.tenantSkus.findMany({
        where: eq(tenantSkus.tenantId, tenantId),
        columns: {
          skuId: true,
          skuPartNumber: true,
          prepaidEnabled: true,
          consumedUnits: true,
          trialUnits: true,
          nextLifecycleAt: true,
          renewingSeats: true,
        },
      }),
    );

    // A failed subscriptions read keeps the trial seats and renewal dates of
    // the last successful one.
    const resolvedSkuTerms =
      skuTerms ??
      new Map(
        previousSkus.map((r) => [
          r.skuId,
          {
            trialUnits: r.trialUnits,
            nextLifecycleAt: r.nextLifecycleAt,
            renewingSeats: r.renewingSeats,
          },
        ]),
      );
    const termsOf = (skuId: string): SkuTerms =>
      resolvedSkuTerms.get(skuId) ?? {
        trialUnits: 0,
        nextLifecycleAt: null,
        renewingSeats: null,
      };

    // An empty SKU response is confirmed only when a populated directory
    // also has no assignments. Otherwise keep the previous inventory.
    const verifiedMicrosoft = Boolean(
      client &&
      graphUsers.length &&
      (skus.length || joined.users.every((user) => user.licenses.length === 0)),
    );
    // Commit the next seat baseline with the findings and savings it proves.
    const persistInventory = async (tx: SyncTransaction) => {
      if (!verifiedMicrosoft) return;
      if (skus.length > 0) {
        for (const batch of chunk(skus, 250)) {
          await tx
            .insert(tenantSkus)
            .values(
              batch.map((s) => ({
                tenantId,
                skuId: s.skuId,
                skuPartNumber: s.skuPartNumber,
                displayName: skuDisplayName(s.skuId, s.skuPartNumber),
                prepaidEnabled: s.prepaidUnits.enabled,
                prepaidSuspended: s.prepaidUnits.suspended,
                prepaidWarning: s.prepaidUnits.warning,
                consumedUnits: s.consumedUnits,
                trialUnits: termsOf(s.skuId).trialUnits,
                nextLifecycleAt: termsOf(s.skuId).nextLifecycleAt,
                renewingSeats: termsOf(s.skuId).renewingSeats,
                updatedAt: now,
              })),
            )
            .onConflictDoUpdate({
              target: [tenantSkus.tenantId, tenantSkus.skuId],
              set: {
                skuPartNumber: sql`excluded.sku_part_number`,
                displayName: sql`excluded.display_name`,
                prepaidEnabled: sql`excluded.prepaid_enabled`,
                prepaidSuspended: sql`excluded.prepaid_suspended`,
                prepaidWarning: sql`excluded.prepaid_warning`,
                consumedUnits: sql`excluded.consumed_units`,
                trialUnits: sql`excluded.trial_units`,
                nextLifecycleAt: sql`excluded.next_lifecycle_at`,
                renewingSeats: sql`excluded.renewing_seats`,
                updatedAt: sql`excluded.updated_at`,
              },
            });
        }
      }
      await tx
        .delete(tenantSkus)
        .where(
          and(
            eq(tenantSkus.tenantId, tenantId),
            skus.length > 0
              ? notInArray(tenantSkus.skuId, textSet(skus.map((s) => s.skuId)))
              : undefined,
          ),
        );
    };

    let previousSalesforceAliases: SalesforceAliases | undefined;
    if (joined.users.length > 0) {
      await withSourceLock(tenantId, async (tx) => {
        const tokens = await readSourceTokens(tx, tenantId);
        if (tokens.microsoft !== readWith.microsoft) return;
        if (
          saasRows.has("salesforce") &&
          tokens.saas.salesforce === readWith.saas.salesforce
        )
          previousSalesforceAliases = await recoverSalesforceAliases(
            tx,
            tenantId,
            now,
          );
        await carryOnPremisesLogons(tx, tenantId, joined.users);
        for (const batch of chunk(joined.users, 250)) {
          await tx
            .insert(tenantUsers)
            .values(
              batch.map((u) => ({
                tenantId,
                graphId: u.graphId,
                upn: u.upn,
                mailAliases: u.mailAliases,
                displayName: u.displayName,
                accountEnabled: u.accountEnabled,
                userType: u.userType,
                createdDateTime: u.createdDateTime,
                lastInteractiveSignIn: u.lastInteractiveSignIn,
                lastNonInteractiveSignIn: u.lastNonInteractiveSignIn,
                lastActivity: u.lastActivity,
                workloadActivity: u.workloadActivity,
                usageProfile: u.usageProfile,
                licenses: u.licenses,
                syncedAt: now,
              })),
            )
            .onConflictDoUpdate({
              target: [tenantUsers.tenantId, tenantUsers.graphId],
              set: {
                upn: sql`excluded.upn`,
                mailAliases: sql`excluded.mail_aliases`,
                displayName: sql`excluded.display_name`,
                accountEnabled: sql`excluded.account_enabled`,
                userType: sql`excluded.user_type`,
                createdDateTime: sql`excluded.created_date_time`,
                lastInteractiveSignIn: sql`excluded.last_interactive_sign_in`,
                lastNonInteractiveSignIn: sql`excluded.last_non_interactive_sign_in`,
                lastActivity: sql`excluded.last_activity`,
                workloadActivity: sql`excluded.workload_activity`,
                usageProfile: sql`excluded.usage_profile`,
                licenses: sql`excluded.licenses`,
                syncedAt: sql`excluded.synced_at`,
              },
            });
        }
        await tx
          .delete(tenantUsers)
          .where(
            and(
              eq(tenantUsers.tenantId, tenantId),
              notInArray(
                tenantUsers.graphId,
                textSet(joined.users.map((u) => u.graphId)),
              ),
            ),
          );
      });
    }

    // Persist Adobe users (upsert + prune) when the connector is active and
    // still connected as read.
    if (adobeActive) {
      await withSourceLock(tenantId, async (tx) => {
        if ((await readSourceTokens(tx, tenantId)).adobe !== readWith.adobe)
          return;
        if (adobeRows.length > 0) {
          for (const batch of chunk(adobeRows, 250)) {
            await tx
              .insert(adobeUsersTable)
              .values(
                batch.map((u) => ({
                  tenantId,
                  email: u.email.toLowerCase(),
                  status: u.status,
                  products: u.products,
                  syncedAt: now,
                })),
              )
              .onConflictDoUpdate({
                target: [adobeUsersTable.tenantId, adobeUsersTable.email],
                set: {
                  status: sql`excluded.status`,
                  products: sql`excluded.products`,
                  syncedAt: sql`excluded.synced_at`,
                },
              });
          }
          await tx
            .delete(adobeUsersTable)
            .where(
              and(
                eq(adobeUsersTable.tenantId, tenantId),
                notInArray(
                  adobeUsersTable.email,
                  textSet(adobeRows.map((u) => u.email.toLowerCase())),
                ),
              ),
            );
        } else {
          await tx
            .delete(adobeUsersTable)
            .where(eq(adobeUsersTable.tenantId, tenantId));
        }
      });
    }

    // Persist SaaS seats (upsert + prune) for providers that fetched cleanly.
    for (const provider of saasPersist) {
      const seats = saasRows.get(provider) ?? [];
      await withSourceLock(tenantId, async (tx) => {
        const tokens = await readSourceTokens(tx, tenantId);
        if (tokens.saas[provider] !== readWith.saas[provider]) return;
        // A connector-only sync can use a previously stored directory.
        if (
          provider === "salesforce" &&
          !joined.users.length &&
          tokens.microsoft === readWith.microsoft
        )
          await recoverSalesforceAliases(tx, tenantId, now);
        if (seats.length > 0) {
          for (const batch of chunk(seats, 250)) {
            await tx
              .insert(saasSeatsTable)
              .values(
                batch.map((s) => ({
                  tenantId,
                  provider,
                  email: s.email.toLowerCase(),
                  displayName: s.displayName,
                  status: s.status,
                  products: s.products,
                  lastActiveAt: s.lastActiveAt,
                  assignedAt: s.assignedAt ?? null,
                  syncedAt: now,
                })),
              )
              .onConflictDoUpdate({
                target: [
                  saasSeatsTable.tenantId,
                  saasSeatsTable.provider,
                  saasSeatsTable.email,
                ],
                set: {
                  displayName: sql`excluded.display_name`,
                  status: sql`excluded.status`,
                  products: sql`excluded.products`,
                  lastActiveAt: sql`excluded.last_active_at`,
                  assignedAt: sql`excluded.assigned_at`,
                  syncedAt: sql`excluded.synced_at`,
                },
              });
          }
          await tx
            .delete(saasSeatsTable)
            .where(
              and(
                eq(saasSeatsTable.tenantId, tenantId),
                eq(saasSeatsTable.provider, provider),
                notInArray(
                  saasSeatsTable.email,
                  textSet(seats.map((s) => s.email.toLowerCase())),
                ),
              ),
            );
        } else {
          await tx
            .delete(saasSeatsTable)
            .where(
              and(
                eq(saasSeatsTable.tenantId, tenantId),
                eq(saasSeatsTable.provider, provider),
              ),
            );
        }
      });
    }

    const { prices, priceSources } = await withSourceLock(
      tenantId,
      async (tx) => {
        const locked = await lockAnalysisTenant(tx, tenantId, tenant.currency);
        if (!locked) throw new Error("Workspace removed during sync");
        const current = await readSourceTokens(tx, tenantId);
        const microsoftOk = current.microsoft === readWith.microsoft;
        const adobeOk = current.adobe === readWith.adobe;

        // Prefill missing price book rows from the static catalog.
        const existingPrices = await tx.query.priceBook.findMany({
          where: eq(priceBook.tenantId, tenantId),
        });
        const known = new Set(existingPrices.map((p) => p.skuId));
        // Catalog prices added after a row was prefilled: a row still on the
        // catalog's old fallback of 0 picks up the new list price. Only rows the
        // customer never touched (source "default") qualify; any edited price
        // is "custom" and is never overwritten.
        const skuIds = new Set(microsoftOk ? skus.map((s) => s.skuId) : []);
        for (const p of existingPrices) {
          if (
            p.source !== "default" ||
            p.monthlyPriceCents !== 0 ||
            !skuIds.has(p.skuId)
          ) {
            continue;
          }
          const price = skuDefaultPriceCents(p.skuId, tenant.currencyRatePpm);
          if (price === 0) continue;
          await tx
            .update(priceBook)
            .set({ monthlyPriceCents: price, updatedAt: now })
            .where(
              and(
                eq(priceBook.tenantId, tenantId),
                eq(priceBook.skuId, p.skuId),
                eq(priceBook.source, "default"),
                eq(priceBook.monthlyPriceCents, 0),
              ),
            );
        }
        const missing = microsoftOk
          ? skus.filter((s) => !known.has(s.skuId))
          : [];
        if (missing.length > 0) {
          for (const batch of chunk(missing, 250)) {
            await tx.insert(priceBook).values(
              batch.map((s) => ({
                tenantId,
                skuId: s.skuId,
                monthlyPriceCents: skuDefaultPriceCents(
                  s.skuId,
                  tenant.currencyRatePpm,
                ),
                source:
                  tenant.isDemo &&
                  s.skuId === "05e9a617-0261-4cee-bb44-138d3ef5d965"
                    ? ("custom" as const)
                    : ("default" as const),
              })),
            );
          }
        }

        // Prefill Adobe product prices (demo gets plausible list estimates).
        const DEMO_ADOBE_PRICES: Record<string, number> = {
          "Creative Cloud All Apps": 7100,
          "Acrobat Pro": 2000,
          Photoshop: 2400,
        };
        const adobeProducts = adobeOk
          ? [...new Set(adobeRows.flatMap((u) => u.products))]
          : [];
        const missingAdobe = adobeProducts
          .map(adobePriceKey)
          .filter((id) => !known.has(id));
        if (missingAdobe.length > 0) {
          for (const batch of chunk(missingAdobe, 250)) {
            await tx
              .insert(priceBook)
              .values(
                batch.map((id) => ({
                  tenantId,
                  skuId: id,
                  monthlyPriceCents: tenant.isDemo
                    ? (DEMO_ADOBE_PRICES[id.slice("adobe:".length)] ?? 0)
                    : 0,
                  source: "default" as const,
                })),
              )
              .onConflictDoNothing();
          }
        }

        // Prefill SaaS connector prices (demo gets plausible list estimates).
        const missingSaas = [...saasRows.entries()]
          .filter(
            ([provider]) => current.saas[provider] === readWith.saas[provider],
          )
          .flatMap(([provider, seats]) =>
            [...new Set(seats.flatMap((s) => s.products))].map((p) =>
              saasPriceKey(provider, p),
            ),
          )
          .filter((id) => !known.has(id));
        if (missingSaas.length > 0) {
          for (const batch of chunk(missingSaas, 250)) {
            await tx
              .insert(priceBook)
              .values(
                batch.map((id) => ({
                  tenantId,
                  skuId: id,
                  monthlyPriceCents: tenant.isDemo
                    ? (DEMO_SAAS_PRICES[id] ?? 0)
                    : githubCopilotDefaultPriceCents(
                        id,
                        tenant.currency,
                        tenant.currencyRatePpm,
                      ),
                  source: "default" as const,
                })),
              )
              .onConflictDoNothing();
          }
        }
        const rows = await tx.query.priceBook.findMany({
          where: eq(priceBook.tenantId, tenantId),
        });
        return {
          prices: Object.fromEntries(
            rows.map((p) => [p.skuId, p.monthlyPriceCents]),
          ),
          priceSources: Object.fromEntries(
            rows.map((p) => [p.skuId, p.source]),
          ),
        };
      },
    );

    const inventory = verifiedMicrosoft
      ? skus.map((s) => ({
          skuId: s.skuId,
          skuPartNumber: s.skuPartNumber,
          prepaidEnabled: s.prepaidUnits.enabled,
          consumedUnits: s.consumedUnits,
          trialUnits: termsOf(s.skuId).trialUnits,
          nextLifecycleAt: termsOf(s.skuId).nextLifecycleAt,
        }))
      : previousSkus;
    const newFindings = await analyzeWasteWithCoverage(tenantId, {
      users: joined.users,
      skus: inventory,
      prices,
      priceSources,
      currencyRatePpm: tenant.currencyRatePpm,
      now,
      activitySignal: joined.activitySignal,
      copilotSignal: joined.copilotSignal,
      copilotReportUnavailable,
      usageAggregate: joined.usageAggregate,
      copilotAggregate: joined.copilotAggregate,
      inactiveDays: tenant.inactiveDays,
      exclusions: tenant.findingExclusions,
      rightSizeUnusedFeatures: tenant.rightSizeUnusedFeatures,
      rightSizeReportAvailability,
    });
    // Every sign-in name plus mail alias of each directory user, so connector
    // seats registered under an alias still match. The aliases are stored on
    // tenant_users, so runAnalysis builds the very same identities.
    // No Graph pull this run (Microsoft not connected, or an empty result that
    // left the stored inventory alone): correlate against the stored directory
    // instead, which a CSV import fills without any Microsoft connection.
    // Dropping it here would resolve the leak findings runAnalysis creates and
    // recreate them on the next analysis.
    const directory =
      graphUsers.length > 0
        ? joined.users
        : await withTenant(db, tenantId, (session) =>
            session.query.tenantUsers.findMany({
              where: eq(tenantUsers.tenantId, tenantId),
            }),
          );
    const entraIdentities = directoryIdentitiesOf(directory);
    const seatExcluded = connectorSeatExclusion(
      tenant.findingExclusions,
      directory,
    );
    const adobeFindings = analyzeAdobeWaste(
      adobeRows.filter((u) => !seatExcluded(u)),
      entraIdentities,
      prices,
    );
    const saasFindings = [...saasRows.entries()].flatMap(([provider, seats]) =>
      analyzeSaasWaste(
        provider,
        seats.filter((seat) => !seatExcluded(seat)),
        entraIdentities,
        prices,
        { inactiveDays: tenant.inactiveDays, now },
      ),
    );
    // An unverified Microsoft inventory keeps stored inventory and
    // inventory-backed findings intact, while still letting the concealed
    // usage aggregate follow the current directory and outage signal.
    const microsoftFindings = verifiedMicrosoft
      ? newFindings
      : client
        ? newFindings.filter(isConcealedInactivityAggregate)
        : [];
    const allFindings = microsoftFindings.concat(adobeFindings, saasFindings);
    const verifiedSources = new Set<SeatSource>(saasPersist);
    if (adobeActive) verifiedSources.add("adobe");
    if (verifiedMicrosoft) verifiedSources.add("microsoft");
    const preserveMicrosoft: MicrosoftPreservation = verifiedMicrosoft
      ? "none"
      : client
        ? "inventory"
        : "all";
    const inserted = await diffFindings(
      tenantId,
      allFindings,
      now,
      {
        users: graphUsers.length
          ? joined.users
          : directory.map((user) => ({
              ...user,
              copilotLastActivity: null,
            })),
        skus: inventory,
        previousSkus,
        previousSalesforceAliases,
        adobe: adobeRows,
        saas: saasRows,
        prices,
        now,
        inactiveDays: tenant.inactiveDays,
        exclusions: tenant.findingExclusions,
        verifiedSources,
        analysisCurrency: tenant.currency,
      },
      preserveMicrosoft,
      persistInventory,
      joined.activitySignal,
      readWith,
    );

    record({
      step: "wasteAnalysis",
      status: "ok",
      count: allFindings.length,
      durationMs: since(analysisStarted),
    });

    await sendLeakAlert(tenant, inserted, now);
    await drainChatDeliveries(tenant.id, 3).catch(() => undefined);

    const groupDeadline = Math.min(Date.now() + 10_000, deadline ?? Infinity);
    const assigningGroups =
      client &&
      (!clientOverride || client.getLicenseGroupKinds) &&
      !tenant.isDemo
        ? await readAssigningGroups(client, joined.users, groupDeadline)
        : null;

    const microsoftCurrent = await withSourceLock(tenantId, async (tx) => {
      await lockTenantForWorkspaceUpdate(tx, tenantId);
      if (
        (await readSourceTokens(tx, tenantId)).microsoft !== readWith.microsoft
      )
        return false;
      if (
        assigningGroups &&
        graphUsers.length > 0 &&
        (assigningGroups.step.status === "ok" ||
          assigningGroups.step.status === "skipped")
      ) {
        await tx
          .delete(licenseAssigningGroups)
          .where(eq(licenseAssigningGroups.tenantId, tenantId));
        for (const batch of chunk(assigningGroups.groups, 250)) {
          await tx.insert(licenseAssigningGroups).values(
            batch.map((group) => ({
              ...group,
              tenantId,
              syncedAt: now,
            })),
          );
        }
      }
      // --- Snapshot + tenant capabilities ------------------------------------
      const { spend, skus: storedSkus } = await loadLicenseSpend(tenantId, tx);
      const totalMonthlySpendCents = spend.totalCents;
      const openRows = await tx.query.findings.findMany({
        where: and(
          eq(findings.tenantId, tenantId),
          inArray(findings.status, ["open", "acknowledged"]),
        ),
      });
      const rawTotalWasteCents = openRows.reduce(
        (sum, f) => sum + f.monthlyImpactCents,
        0,
      );
      const rawRightSizeCents = openRows
        .filter((f) => isRightSizingRule(f.rule))
        .reduce((sum, f) => sum + f.monthlyImpactCents, 0);
      const totalMonthlyWasteCents = comparableWaste(
        rawTotalWasteCents,
        totalMonthlySpendCents,
      );
      const rightSizeMonthlyCents = snapshotRightSizeCents(
        rawTotalWasteCents,
        rawRightSizeCents,
        totalMonthlySpendCents,
        comparableWaste,
      );

      const day = now.toISOString().slice(0, 10);
      const purchasedSeats = purchasedSeatsOf(storedSkus);
      const assignedSeats = assignedSeatsOf(storedSkus);
      await tx
        .insert(snapshots)
        .values({
          tenantId,
          day,
          totalMonthlySpendCents,
          totalMonthlyWasteCents,
          rightSizeMonthlyCents,
          purchasedSeats,
          assignedSeats,
          bySku: bySkuOf(storedSkus),
        })
        .onConflictDoUpdate({
          target: [snapshots.tenantId, snapshots.day],
          set: {
            totalMonthlySpendCents,
            totalMonthlyWasteCents,
            rightSizeMonthlyCents,
            purchasedSeats,
            assignedSeats,
            bySku: bySkuOf(storedSkus),
          },
        });

      // Directory capabilities describe the Microsoft connection; a workspace
      // without one keeps its stored values untouched.
      if (client) {
        await tx
          .update(tenants)
          .set({
            hasP1,
            concealedNames:
              concealmentSetting ??
              (joined.concealed
                ? true
                : usageRows.length > 0
                  ? false
                  : tenant.concealedNames),
            activitySignal: joined.activitySignal,
            usageReportUnavailable,
            copilotSignal: joined.copilotSignal,
            copilotReportUnavailable,
            usageAggregate: usageReportUnavailable
              ? tenant.usageAggregate
              : (joined.usageAggregate ?? null),
            copilotAggregate: joined.copilotAggregate ?? null,
            ...(orgName && !tenant.isDemo ? { name: orgName } : {}),
          })
          .where(eq(tenants.id, tenantId));
      }
      return true;
    });

    if (microsoftCurrent && assigningGroups) record(assigningGroups.step);
    // Missing metadata does not make the inventory stale. Source warnings,
    // on the other hand, mean we had to use stored data or omit a report.
    const status: SyncRunStatus = steps.some(
      (s) =>
        s.status === "failed" ||
        (s.status === "warning" &&
          s.step !== "reportSettings" &&
          s.step !== "groupClassification"),
    )
      ? "partial"
      : "success";
    await log.settled();
    await withTenant(db, tenantId, (session) =>
      session
        .update(syncRuns)
        .set({ status, steps, finishedAt: new Date() })
        .where(eq(syncRuns.id, runId)),
    );
    // The Microsoft connection authenticated and pulled data: clear any prior
    // credential error and stamp the verification time (no-op for tenants
    // without an msConnections row).
    // Only the connection this run read: a replacement keeps its own state.
    if (client && !tenant.isDemo && msConnAtRead) {
      await withTenant(db, tenantId, (session) =>
        session
          .update(msConnections)
          .set({ lastVerifiedAt: new Date(), lastVerifyError: null })
          .where(
            and(
              eq(msConnections.tenantId, tenantId),
              eq(msConnections.generation, msConnAtRead.generation),
            ),
          ),
      );
    }
    // A new workspace's first successful sync starts its reverse trial. Best
    // effort: a trial problem never fails the sync.
    if (microsoftCurrent && !tenant.isDemo && tenant.tid) {
      try {
        await startTrialAfterFirstSync(tenant);
      } catch (err) {
        console.error("[sync] reverse trial start failed:", logErrorText(err));
      }
    }
    // Report coverage is checked per rule when the policy runs. A directory
    // failure still blocks every policy, regardless of report coverage.
    if (nightly && !steps.some((s) => s.status === "failed")) {
      try {
        await runNightlyReclaimPolicies(
          tenantId,
          runId,
          microsoftCurrent && verifiedMicrosoft,
          deadline,
          readWith.microsoft,
        );
      } catch {
        console.error("[sync] reclaim policy evaluation failed");
      }
    }
    return { runId, status, steps };
  } catch (err) {
    if (err instanceof AnalysisCurrencyChanged) {
      record({
        step: "wasteAnalysis",
        status: "warning",
        message: err.message,
      });
      await log.settled();
      await withTenant(db, tenantId, (session) =>
        session
          .update(syncRuns)
          .set({ status: "partial", steps, finishedAt: new Date() })
          .where(eq(syncRuns.id, runId)),
      );
      return { runId, status: "partial", steps };
    }
    const message = errText(err, { log: false });
    const authError = classifyMsAuthError(message);
    const failedConnection =
      !tenant.isDemo && authError === "consent_missing"
        ? msConnAtRead
        : undefined;
    const managedConsentMissing = failedConnection?.mode === "managed";
    let newlyMissing = false;
    if (managedConsentMissing) {
      if (failedConnection.lastVerifyError !== CONSENT_MISSING_VERIFY_ERROR) {
        const updated = await withTenant(db, tenantId, (session) =>
          session
            .update(msConnections)
            .set({ lastVerifyError: CONSENT_MISSING_VERIFY_ERROR })
            .where(
              and(
                eq(msConnections.tenantId, tenantId),
                eq(msConnections.generation, failedConnection.generation),
                eq(msConnections.mode, "managed"),
                sql`${msConnections.lastVerifyError} is distinct from ${CONSENT_MISSING_VERIFY_ERROR}`,
              ),
            )
            .returning({ tenantId: msConnections.tenantId }),
        );
        newlyMissing = updated.length > 0;
      }
    } else if (!tenant.isDemo && msConnAtRead && authError) {
      await withTenant(db, tenantId, (session) =>
        session
          .update(msConnections)
          .set({
            lastVerifyError:
              "Microsoft rejected the stored credential (it may be expired or revoked). Re-enter it on the Microsoft connector page.",
          })
          .where(
            and(
              eq(msConnections.tenantId, tenantId),
              eq(msConnections.generation, msConnAtRead.generation),
            ),
          ),
      );
    }
    await log.settled();
    await withTenant(db, tenantId, (session) =>
      session
        .update(syncRuns)
        .set({
          status: "failed",
          steps,
          error: message,
          finishedAt: new Date(),
        })
        .where(eq(syncRuns.id, runId)),
    );
    if (newlyMissing) {
      void notifyOps(
        `Admin consent is missing for workspace ${tenantId}. Nightly sync is paused until consent is granted again, with a weekly re-check.`,
        { key: `sync:consent-missing:${tenantId}` },
      );
    } else if (!managedConsentMissing) {
      errText(err);
      void notifyOps(
        `sync FAILED for workspace ${tenantId}: ${opsErrorText(err)}`,
        { key: `sync:${tenantId}`, cooldownMs: 30 * 60 * 1000 },
      );
    }
    if (failedConnection) {
      try {
        await maybeAutoDisconnectMicrosoft({
          tenantId,
          generation: failedConnection.generation,
        });
      } catch (error) {
        void notifyOps(
          `Microsoft automatic disconnect failed for workspace ${tenantId}: ${opsErrorText(error)}`,
          {
            key: `sync:auto-disconnect-failed:${tenantId}`,
            cooldownMs: 30 * 60 * 1000,
          },
        );
      }
    }
    return { runId, status: "failed", steps };
  }
};

type StoredUser = typeof tenantUsers.$inferSelect;
type StoredFinding = typeof findings.$inferSelect;
type FindingIdentity = Pick<StoredFinding, "id" | "rule" | "graphUserId">;

export type FindingStatusChange = FindingIdentity & {
  before: Pick<StoredFinding, "status" | "resolvedAt"> | null;
  after: Pick<StoredFinding, "status" | "resolvedAt">;
};

type ActivityReconciliation = {
  preview: boolean;
  includes: (finding: Pick<StoredFinding, "rule" | "graphUserId">) => boolean;
  protects: (finding: StoredFinding) => boolean;
  changes: FindingStatusChange[];
};

type ActivityAnalysisOptions = {
  database: Db;
  now: Date;
  users: ReadonlyMap<
    string,
    Pick<StoredUser, "lastActivity" | "workloadActivity">
  >;
  copilotChanged: ReadonlySet<string>;
  reconcile: ActivityReconciliation;
};

export type AnalysisChanges = {
  removedSources?: SeatSource[];
  verifiedSources?: ReadonlySet<SeatSource>;
  previousInactiveDays?: number;
  previousSalesforceAliases?: SalesforceAliases;
};

type AnalysisReplacement = {
  expectedCurrency: string;
  persist: (tx: SyncTransaction) => Promise<void>;
};

/**
 * Re-runs the waste analysis from data already in the database, used after
 * price book edits so impact figures update without a Graph round trip.
 * Falls back gracefully when the tenant has never synced.
 */
export const runAnalysis = async (
  tenantId: string,
  options: AnalysisChanges | ActivityAnalysisOptions = {},
  replacement?: AnalysisReplacement,
): Promise<void> => {
  if ("reconcile" in options) {
    return analyzeActivityBackfill(tenantId, options);
  }
  await withSourceLock(tenantId, async (tx) => {
    const tenant = await lockAnalysisTenant(
      tx,
      tenantId,
      replacement?.expectedCurrency,
    );
    if (!tenant) throw new Error(`Unknown tenant ${tenantId}`);
    const changes = { ...options };
    if (replacement) {
      if (changes.verifiedSources?.has("salesforce"))
        changes.previousSalesforceAliases = await recoverSalesforceAliases(
          tx,
          tenantId,
          new Date(),
        );
      await replacement.persist(tx);
    }
    await analyzeStoredInventory(tx, tenant, changes);
  });
};

async function analyzeActivityBackfill(
  tenantId: string,
  activity: ActivityAnalysisOptions,
) {
  const database = activity.database;
  const tenant = await database.query.tenants.findFirst({
    where: eq(tenants.id, tenantId),
  });
  if (!tenant) throw new Error(`Unknown tenant ${tenantId}`);

  const [skuRows, userRows, priceRows] = await Promise.all([
    database.query.tenantSkus.findMany({
      where: eq(tenantSkus.tenantId, tenantId),
    }),
    database.query.tenantUsers.findMany({
      where: eq(tenantUsers.tenantId, tenantId),
    }),
    database.query.priceBook.findMany({
      where: eq(priceBook.tenantId, tenantId),
    }),
  ]);
  if (skuRows.length === 0 && userRows.length === 0) return;

  const prices = Object.fromEntries(
    priceRows.map((p) => [p.skuId, p.monthlyPriceCents]),
  );
  const priceSources = Object.fromEntries(
    priceRows.map((p) => [p.skuId, p.source]),
  );
  const users = userRows
    .filter((row) => activity.users.has(row.graphId))
    .map((row) => {
      const r = { ...row, ...activity.users.get(row.graphId) };
      return {
        graphId: r.graphId,
        upn: r.upn,
        displayName: r.displayName,
        accountEnabled: r.accountEnabled,
        userType: r.userType,
        createdDateTime: r.createdDateTime,
        lastActivity: r.lastActivity,
        onPremisesSynced: r.workloadActivity?.onPremisesSynced,
        onPremisesLastLogon: r.workloadActivity?.onPremisesLastLogon,
        copilotLastActivity: r.workloadActivity?.copilot
          ? new Date(r.workloadActivity.copilot)
          : null,
        usageProfile: r.usageProfile,
        licenses: r.licenses,
      };
    });
  const evaluated = new Map<string, Set<WasteRuleId>>();
  const newFindings = analyzeWaste({
    users,
    skus: skuRows,
    prices,
    priceSources,
    currencyRatePpm: tenant.currencyRatePpm,
    now: activity.now,
    inactiveDays: tenant.inactiveDays,
    exclusions: tenant.findingExclusions,
    rightSizeUnusedFeatures: tenant.rightSizeUnusedFeatures,
    activitySignal: "full",
    copilotSignal: "per-user",
    copilotReportUnavailable: tenant.copilotReportUnavailable === true,
    onActivityEvaluated: (user, rule) => {
      const graphId = user.graphId.toLowerCase();
      const hasEvidence =
        rule === "copilot_unused"
          ? activity.copilotChanged.has(graphId) &&
            Number.isFinite(user.copilotLastActivity?.getTime())
          : Number.isFinite(user.lastActivity?.getTime());
      if (!hasEvidence) return;
      const rules = evaluated.get(graphId) ?? new Set<WasteRuleId>();
      rules.add(rule);
      evaluated.set(graphId, rules);
    },
  });
  const includes: ActivityReconciliation["includes"] = (finding) =>
    finding.graphUserId !== null &&
    evaluated.get(finding.graphUserId.toLowerCase())?.has(finding.rule) ===
      true &&
    activity.reconcile.includes(finding);
  await reconcileBackfillFindings(
    database,
    tenantId,
    newFindings.filter(includes),
    activity.now,
    { ...activity.reconcile, includes },
  );
}

async function analyzeStoredInventory(
  tx: SyncTransaction,
  tenant: typeof tenants.$inferSelect,
  changes: AnalysisChanges,
) {
  const tenantId = tenant.id;
  const [skuRows, userRows, priceRows, adobeRows, saasSeatRows, latestSync] =
    await Promise.all([
      tx.query.tenantSkus.findMany({
        where: eq(tenantSkus.tenantId, tenantId),
      }),
      tx.query.tenantUsers.findMany({
        where: eq(tenantUsers.tenantId, tenantId),
      }),
      tx.query.priceBook.findMany({
        where: eq(priceBook.tenantId, tenantId),
      }),
      tx.query.adobeUsers.findMany({
        where: eq(adobeUsersTable.tenantId, tenantId),
      }),
      tx.query.saasSeats.findMany({
        where: eq(saasSeatsTable.tenantId, tenantId),
      }),
      tx.query.syncRuns.findFirst({
        where: and(
          eq(syncRuns.tenantId, tenantId),
          inArray(syncRuns.status, ["success", "partial"]),
          sql`jsonb_path_exists(${syncRuns.steps}, '$[*] ? (@.step == "users" && @.status == "ok" && @.count > 0)')`,
          sql`jsonb_path_exists(${syncRuns.steps}, '$[*] ? (@.step == "wasteAnalysis" && @.status == "ok")')`,
        ),
        orderBy: [desc(syncRuns.startedAt)],
        columns: { steps: true },
      }),
    ]);
  // Nothing synced yet from any source: keep the stored findings untouched.
  // Adobe/SaaS rows alone are enough to analyze (workspaces without a
  // Microsoft connection), and vanished seats then resolve their findings.
  if (
    skuRows.length === 0 &&
    userRows.length === 0 &&
    adobeRows.length === 0 &&
    saasSeatRows.length === 0 &&
    !changes.removedSources?.length
  )
    return;

  const now = new Date();
  const prices = Object.fromEntries(
    priceRows.map((p) => [p.skuId, p.monthlyPriceCents]),
  );
  const priceSources = Object.fromEntries(
    priceRows.map((p) => [p.skuId, p.source]),
  );

  // Older workspaces predate the stored coverage signal.
  const activitySignal =
    tenant.activitySignal ??
    (tenant.hasP1 || tenant.concealedNames === false ? "full" : "none");
  const users = userRows.map((r) => ({
    mailAliases: r.mailAliases,
    graphId: r.graphId,
    upn: r.upn,
    displayName: r.displayName,
    accountEnabled: r.accountEnabled,
    userType: r.userType,
    createdDateTime: r.createdDateTime,
    lastActivity: r.lastActivity,
    csvUsageMissing: r.workloadActivity?.csvUsageMissing,
    onPremisesSynced: r.workloadActivity?.onPremisesSynced,
    onPremisesLastLogon: r.workloadActivity?.onPremisesLastLogon,
    copilotLastActivity: r.workloadActivity?.copilot
      ? new Date(r.workloadActivity.copilot)
      : null,
    copilotInAppLastActivity: r.workloadActivity?.copilotInApp
      ? new Date(r.workloadActivity.copilotInApp)
      : null,
    copilotChatLastActivity: r.workloadActivity?.copilotChat
      ? new Date(r.workloadActivity.copilotChat)
      : null,
    hasCopilotPerAppSignal: r.workloadActivity?.copilotHasPerAppSignal,
    usageProfile: r.usageProfile,
    licenses: r.licenses,
  }));
  // Coverage follows the sync that read the directory, even when individual
  // report fields in the saved profile came from an earlier run.
  const reportRetrieved = (step: SyncStep["step"]) =>
    latestSync?.steps?.some((s) => s.step === step && s.status === "ok") ??
    false;
  const newFindings = await analyzeWasteWithCoverage(
    tenantId,
    {
      users,
      skus: skuRows,
      prices,
      priceSources,
      currencyRatePpm: tenant.currencyRatePpm,
      now,
      activitySignal,
      copilotSignal: tenant.copilotSignal ?? "none",
      copilotReportUnavailable: tenant.copilotReportUnavailable === true,
      // An outage can leave an aggregate stored even when there are no users.
      usageAggregate: tenant.usageReportUnavailable
        ? undefined
        : (tenant.usageAggregate ?? undefined),
      copilotAggregate: tenant.copilotAggregate ?? undefined,
      inactiveDays: tenant.inactiveDays,
      exclusions: tenant.findingExclusions,
      rightSizeReportAvailability: {
        activations: reportRetrieved("activationsReport"),
        appUsage: reportRetrieved("m365AppUsage"),
        mailbox: reportRetrieved("mailboxUsage"),
      },
      rightSizeUnusedFeatures: tenant.rightSizeUnusedFeatures,
    },
    tx,
  );

  const entraIdentities = directoryIdentitiesOf(userRows);
  const seatExcluded = connectorSeatExclusion(
    tenant.findingExclusions,
    userRows,
  );
  const adobeFindings = analyzeAdobeWaste(
    adobeRows
      .filter((r) => !seatExcluded(r))
      .map((r) => ({
        email: r.email,
        status: r.status,
        products: r.products,
      })),
    entraIdentities,
    prices,
  );
  const seatsByProvider = new Map<SaasProvider, SaasSeat[]>();
  for (const r of saasSeatRows) {
    if (seatExcluded(r)) continue;
    const list = seatsByProvider.get(r.provider) ?? [];
    list.push({
      email: r.email,
      displayName: r.displayName,
      status: r.status,
      products: r.products,
      lastActiveAt: r.lastActiveAt,
      assignedAt: r.assignedAt,
    });
    seatsByProvider.set(r.provider, list);
  }
  const saasFindings = [...seatsByProvider.entries()].flatMap(
    ([provider, seats]) =>
      analyzeSaasWaste(provider, seats, entraIdentities, prices, {
        inactiveDays: tenant.inactiveDays,
        now,
      }),
  );

  await reconcileFindings(
    tx,
    tenantId,
    tenant,
    newFindings.concat(adobeFindings, saasFindings),
    now,
    {
      users,
      skus: skuRows,
      adobe: adobeRows,
      saas: groupSaasSeats(saasSeatRows),
      prices,
      now,
      inactiveDays: tenant.inactiveDays,
      exclusions: tenant.findingExclusions,
      ...changes,
    },
    "none",
    activitySignal,
  );

  const totalMonthlySpendCents = licenseSpend(
    { skus: skuRows, adobe: adobeRows, saas: groupSaasSeats(saasSeatRows) },
    priceRows,
  ).totalCents;
  const openRows = await tx.query.findings.findMany({
    where: and(
      eq(findings.tenantId, tenantId),
      inArray(findings.status, ["open", "acknowledged"]),
    ),
  });
  const rawTotalWasteCents = openRows.reduce(
    (sum, f) => sum + f.monthlyImpactCents,
    0,
  );
  const rawRightSizeCents = openRows
    .filter((f) => isRightSizingRule(f.rule))
    .reduce((sum, f) => sum + f.monthlyImpactCents, 0);
  const totalMonthlyWasteCents = comparableWaste(
    rawTotalWasteCents,
    totalMonthlySpendCents,
  );
  const rightSizeMonthlyCents = snapshotRightSizeCents(
    rawTotalWasteCents,
    rawRightSizeCents,
    totalMonthlySpendCents,
    comparableWaste,
  );
  const day = now.toISOString().slice(0, 10);
  const purchasedSeats = purchasedSeatsOf(skuRows);
  const assignedSeats = assignedSeatsOf(skuRows);
  await tx
    .insert(snapshots)
    .values({
      tenantId,
      day,
      totalMonthlySpendCents,
      totalMonthlyWasteCents,
      rightSizeMonthlyCents,
      purchasedSeats,
      assignedSeats,
      bySku: bySkuOf(skuRows),
    })
    .onConflictDoUpdate({
      target: [snapshots.tenantId, snapshots.day],
      set: {
        totalMonthlySpendCents,
        totalMonthlyWasteCents,
        rightSizeMonthlyCents,
        purchasedSeats,
        assignedSeats,
        bySku: bySkuOf(skuRows),
      },
    });
}

/** A finding row genuinely inserted by diffFindings (first appearance, not a reopen/update). */
export type InsertedFinding = {
  id: string;
  rule: WasteRuleId;
  title: string;
  monthlyImpactCents: number;
};

type SyncTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export class AnalysisCurrencyChanged extends Error {
  constructor() {
    super(
      "The workspace currency changed during analysis. Run sync again to refresh findings.",
    );
  }
}

async function lockAnalysisTenant(
  tx: SyncTransaction,
  tenantId: string,
  expectedCurrency?: string,
) {
  await lockTenantForWorkspaceUpdate(tx, tenantId);
  const tenant = await tx.query.tenants.findFirst({
    where: eq(tenants.id, tenantId),
  });
  if (tenant && expectedCurrency && tenant.currency !== expectedCurrency)
    throw new AnalysisCurrencyChanged();
  return tenant;
}

type MicrosoftPreservation = "none" | "inventory" | "all";

const isConcealedInactivityAggregate = (finding: {
  rule: WasteRuleId;
  detail: Record<string, unknown>;
}) => finding.rule === "inactive_90d" && finding.detail.aggregate === true;

/**
 * Reconciles the new analysis with stored findings:
 * new keys are inserted as open, reappearing resolved findings reopen,
 * acknowledged findings stay acknowledged, vanished findings auto-resolve.
 * Returns the rows it inserted, first appearances only, which gives leak
 * alerts natural dedup across syncs (later syncs merely bump lastSeenAt).
 */
export const diffFindings = async (
  tenantId: string,
  newFindings: WasteFinding[],
  now: Date,
  state?: Parameters<typeof resolutionOf>[0],
  preserveMicrosoft: MicrosoftPreservation = "none",
  persistInventory?: (tx: SyncTransaction) => Promise<void>,
  activitySignal?: ActivitySignal,
  readWith?: SourceTokens,
): Promise<InsertedFinding[]> => {
  // One transaction so a mid-loop failure can't leave findings half-diffed
  // (some inserted/reopened, others never resolved) for the tenant.
  return withSourceLock(tenantId, async (tx) => {
    const lockedTenant = await lockAnalysisTenant(
      tx,
      tenantId,
      state?.analysisCurrency,
    );
    const current = readWith
      ? await currentFindingFilter(tx, tenantId, readWith)
      : undefined;
    if (current === null) return [];
    // runSync has already recovered the evidence before its source writes.
    // Direct callers still have the prior snapshot here.
    if (!readWith && state?.verifiedSources?.has("salesforce"))
      state = {
        ...state,
        previousSalesforceAliases: await recoverSalesforceAliases(
          tx,
          tenantId,
          now,
        ),
      };
    if (persistInventory) await persistInventory(tx);
    if (state?.verifiedSources && readWith) {
      const tokens = await readSourceTokens(tx, tenantId);
      state = {
        ...state,
        verifiedSources: new Set(
          [...state.verifiedSources].filter(
            (source) =>
              source === "microsoft" ||
              (source === "adobe"
                ? tokens.adobe === readWith.adobe
                : tokens.saas[source] === readWith.saas[source]),
          ),
        ),
      };
    }
    const inserted = await reconcileFindings(
      tx,
      tenantId,
      lockedTenant,
      current ? newFindings.filter(current) : newFindings,
      now,
      state,
      preserveMicrosoft,
      activitySignal,
      current,
    );
    // Queue the alert in the same transaction as the first-seen findings.
    // A worker can recover delivery even if the sync process exits after commit.
    if (lockedTenant)
      await enqueueChatEvent(
        lockedTenant,
        { kind: "waste", findings: inserted },
        now,
        tx,
      );
    return inserted;
  });
};

async function reconcileBackfillFindings(
  database: Db,
  tenantId: string,
  newFindings: WasteFinding[],
  now: Date,
  reconcile: ActivityReconciliation,
): Promise<void> {
  await database.transaction(async (tx) => {
    const existing = await tx.query.findings.findMany({
      where: eq(findings.tenantId, tenantId),
    });
    const existingByKey = new Map(existing.map((f) => [f.dedupeKey, f]));
    const newByKey = new Map(newFindings.map((f) => [f.dedupeKey, f]));
    const newByStoredKey = new Map(
      newFindings.map((f) => [pseudonymisedDedupeKey(f.dedupeKey), f]),
    );
    const toInsert = newFindings.filter(
      (f) =>
        !existingByKey.has(f.dedupeKey) &&
        !existingByKey.has(pseudonymisedDedupeKey(f.dedupeKey)),
    );
    for (const batch of chunk(toInsert, 250)) {
      if (reconcile.preview) {
        for (const f of batch) {
          reconcile.changes.push({
            id: randomUUID(),
            rule: f.rule,
            graphUserId: f.graphUserId,
            before: null,
            after: { status: "open", resolvedAt: null },
          });
        }
        continue;
      }
      const rows = await tx
        .insert(findings)
        .values(
          batch.map((f) => ({
            tenantId,
            dedupeKey: f.dedupeKey,
            rule: f.rule,
            graphUserId: f.graphUserId,
            skuId: f.skuId,
            title: f.title,
            detail: f.detail,
            monthlyImpactCents: f.monthlyImpactCents,
            status: "open" as const,
            firstSeenAt: now,
            lastSeenAt: now,
          })),
        )
        .returning({
          id: findings.id,
          rule: findings.rule,
          graphUserId: findings.graphUserId,
        });
      for (const row of rows) {
        reconcile.changes.push({
          id: row.id,
          rule: row.rule,
          graphUserId: row.graphUserId,
          before: null,
          after: { status: "open", resolvedAt: null },
        });
      }
    }

    for (const f of existing) {
      const viaHash = f.dedupeKey.startsWith(PSEUDONYMISED_KEY_PREFIX)
        ? newByStoredKey.get(f.dedupeKey)
        : undefined;
      const fresh =
        newByKey.get(f.dedupeKey) ??
        (viaHash && !existingByKey.has(viaHash.dedupeKey)
          ? viaHash
          : undefined);
      const transition =
        fresh && f.status === "resolved"
          ? { status: "open" as const, resolvedAt: null }
          : !fresh && f.status !== "resolved"
            ? { status: "resolved" as const, resolvedAt: now }
            : undefined;
      if (!transition || !reconcile.includes(f) || reconcile.protects(f))
        continue;
      reconcile.changes.push({
        id: f.id,
        rule: f.rule,
        graphUserId: f.graphUserId,
        before: { status: f.status, resolvedAt: f.resolvedAt },
        after: transition,
      });
      if (!reconcile.preview) {
        await tx.update(findings).set(transition).where(eq(findings.id, f.id));
      }
    }
  });
}

async function reconcileFindings(
  tx: SyncTransaction,
  tenantId: string,
  lockedTenant: Pick<typeof tenants.$inferSelect, "currency"> | undefined,
  newFindings: WasteFinding[],
  now: Date,
  state?: Parameters<typeof resolutionOf>[0],
  preserveMicrosoft: MicrosoftPreservation = "none",
  activitySignal?: ActivitySignal,
  current?: (finding: Pick<WasteFinding, "rule" | "detail">) => boolean,
): Promise<InsertedFinding[]> {
  const entries: (typeof savingsLedger.$inferInsert)[] = [];
  const reopened = new Set<string>();
  const existing = await tx.query.findings.findMany({
    where: eq(findings.tenantId, tenantId),
  });
  // Cached seats can become orphaned while a connector is down. Keep the
  // identity links across that transition. Credits still require a live pull.
  const priorSalesforce =
    state?.verifiedSources?.has("salesforce") || state?.saas.has("salesforce")
      ? existing.filter(
          (f) =>
            f.status !== "resolved" &&
            f.lastSeenAt <= now &&
            (!f.resolvedAt || f.resolvedAt <= now) &&
            findingSource(f) === "salesforce" &&
            (!current || current(f)),
        )
      : undefined;
  const active = await tx.query.savingsLedger.findMany({
    where: and(
      eq(savingsLedger.tenantId, tenantId),
      isNull(savingsLedger.reversedAt),
      lte(savingsLedger.realizedAt, now),
    ),
    orderBy: [asc(savingsLedger.realizedAt), asc(savingsLedger.id)],
  });
  const inventory = salesforceInventory(
    tenantId,
    state,
    priorSalesforce,
    active,
  );
  const subjects = savingsSubjects(tenantId, state, inventory);
  const classify = state && resolutionOf(state, priorSalesforce, inventory);
  const existingByKey = new Map(existing.map((f) => [f.dedupeKey, f]));
  const newByKey = new Map(newFindings.map((f) => [f.dedupeKey, f]));
  // Adopt the live row from older versions that used a SKU-specific key.
  // The regular update below changes the key in place, keeping workflow,
  // acknowledgement and first-seen dates. Resolved SKU history stays closed.
  const aggregate = newByKey.get(COPILOT_AGGREGATE_KEY);
  if (aggregate && !existingByKey.has(COPILOT_AGGREGATE_KEY)) {
    const legacy = existing.find(
      (f) => f.status !== "resolved" && isCopilotAggregate(f),
    );
    if (legacy) {
      existingByKey.set(COPILOT_AGGREGATE_KEY, legacy);
      newByKey.set(legacy.dedupeKey, aggregate);
    }
  }
  // A finding pseudonymised by the retention job stores the hash of a key
  // that embedded an email address. When that seat shows up again it
  // reopens the same row (and gets its plain key back below) instead of
  // inserting a second one.
  const newByStoredKey = new Map(
    newFindings.map((f) => [pseudonymisedDedupeKey(f.dedupeKey), f]),
  );

  const toInsert = newFindings.filter(
    (f) =>
      !existingByKey.has(f.dedupeKey) &&
      !existingByKey.has(pseudonymisedDedupeKey(f.dedupeKey)),
  );
  const opened = [...toInsert];
  const inserted: InsertedFinding[] = [];
  for (const batch of chunk(toInsert, 250)) {
    const rows = await tx
      .insert(findings)
      .values(
        batch.map((f) => ({
          tenantId,
          dedupeKey: f.dedupeKey,
          rule: f.rule,
          graphUserId: f.graphUserId,
          skuId: f.skuId,
          title: f.title,
          detail: inventory.detailOf(f),
          monthlyImpactCents: f.monthlyImpactCents,
          status: "open" as const,
          firstSeenAt: now,
          lastSeenAt: now,
        })),
      )
      .returning({
        id: findings.id,
        rule: findings.rule,
        title: findings.title,
        monthlyImpactCents: findings.monthlyImpactCents,
      });
    inserted.push(...rows);
  }

  for (const f of existing) {
    if (current && !current(f)) continue;
    if (f.lastSeenAt > now || (f.resolvedAt && f.resolvedAt > now)) continue;
    // A row still holding the plain key takes precedence: the pseudonymised
    // row of the same key then stays as it is, so the plain key is never
    // assigned twice (findings_tenant_dedupe_idx).
    const viaHash = f.dedupeKey.startsWith(PSEUDONYMISED_KEY_PREFIX)
      ? newByStoredKey.get(f.dedupeKey)
      : undefined;
    const fresh =
      newByKey.get(f.dedupeKey) ??
      (viaHash && !existingByKey.has(viaHash.dedupeKey) ? viaHash : undefined);
    // Carried findings are refreshed without recording an observation.
    const carried =
      (activitySignal === "unknown" && INACTIVITY_RULES.includes(f.rule)) ||
      (fresh?.detail.carriedForward === true &&
        (fresh.rule === "right_size" ||
          COPILOT_RULES.includes(fresh.rule) ||
          INACTIVITY_RULES.includes(fresh.rule)));
    // Shelfware and merged Salesforce accounts can shrink while a finding
    // stays open. Classify against its previous detail before refreshing it.
    const source = findingSource(f);
    const resolution =
      f.status !== "resolved" &&
      (!fresh || f.rule === "shelfware" || source === "salesforce")
        ? classify?.(f)
        : undefined;
    const preserveFinding =
      source === "microsoft" &&
      (preserveMicrosoft === "all" ||
        (preserveMicrosoft === "inventory" &&
          !isConcealedInactivityAggregate(f)));
    if (fresh) {
      if (!carried && f.status === "resolved") {
        reopened.add(f.id);
        opened.push(fresh);
      }
      await tx
        .update(findings)
        .set({
          dedupeKey: fresh.dedupeKey,
          title: fresh.title,
          detail: inventory.detailOf(fresh),
          graphUserId: fresh.graphUserId,
          skuId: fresh.skuId,
          monthlyImpactCents: fresh.monthlyImpactCents,
          ...(!carried && { lastSeenAt: now }),
          ...(!carried && f.status === "resolved"
            ? {
                status: "open" as const,
                resolvedAt: null,
                resolutionReason: null,
              }
            : {}),
        })
        .where(eq(findings.id, f.id));
    } else if (f.status !== "resolved" && !preserveFinding) {
      const reason = resolution?.reason ?? "other";
      await tx
        .update(findings)
        .set({
          status: "resolved",
          resolvedAt: now,
          resolutionReason: reason,
        })
        .where(eq(findings.id, f.id));
    }
    if (!resolution || !("entries" in resolution) || !lockedTenant) continue;
    // Keep pseudonymous keys for both the connector account and any known
    // directory identity so a returned seat can be matched by either.
    const isPerUserCredit =
      resolution.reason === "license_removed" ||
      resolution.reason === "license_right_sized";
    const subjectKeys = isPerUserCredit ? [...subjects(f)] : [];
    if (isPerUserCredit && subjectKeys.length === 0) continue;
    const subjectKey = subjectKeys.length > 0 ? subjectKeys.join(",") : null;
    for (const entry of resolution.entries) {
      if (entry.monthlyCents <= 0) continue;
      // Only stable SKU IDs identify Microsoft products in the ledger.
      if (
        source === "microsoft" &&
        !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(
          entry.skuId ?? "",
        )
      )
        continue;
      entries.push({
        ...entry,
        tenantId,
        findingId: f.id,
        rule: f.rule,
        vendor: vendorLabel(source),
        subjectKey,
        reason: resolution.reason,
        currency: lockedTenant.currency,
        realizedAt: now,
      });
    }
  }

  const { reversed, additions, subjectUpdates } = reconcileSavings(
    active,
    entries,
    opened,
    reopened,
    state,
    subjects,
    tenantId,
    now,
    inventory,
  );
  for (const [id, subjectKey] of subjectUpdates)
    await tx
      .update(savingsLedger)
      .set({ subjectKey })
      .where(
        and(eq(savingsLedger.tenantId, tenantId), eq(savingsLedger.id, id)),
      );
  for (const batch of chunk([...reversed], 250)) {
    await tx
      .update(savingsLedger)
      .set({
        reversedAt: sql`greatest(${savingsLedger.realizedAt}, ${now.toISOString()}::timestamptz)`,
      })
      .where(
        and(
          eq(savingsLedger.tenantId, tenantId),
          inArray(savingsLedger.id, batch),
          isNull(savingsLedger.reversedAt),
        ),
      );
  }
  for (const batch of chunk(additions, 250))
    await tx.insert(savingsLedger).values(batch);

  return inserted;
}

/**
 * Immediate email when a sync inserts new offboarding-leak findings, the
 * finding class that recurs forever, so it should not wait for the digest.
 * One ledger-tracked message per owner/admin and to the workspace's shared
 * notification address, keyed by the alert's timestamp; addresses the
 * provider reported as permanently failing are skipped.
 * Fully isolated: any failure goes to ops and never affects the sync result.
 */
export const sendLeakAlert = async (
  tenant: typeof tenants.$inferSelect,
  inserted: InsertedFinding[],
  now: Date,
): Promise<void> => {
  try {
    if (!tenant.leakAlerts || tenant.isDemo || !emailEnabled()) return;
    const leaks = pickLeakFindings(inserted);
    if (leaks.length === 0) return;

    const to = await workspaceAdminEmails(tenant.id, "leak");
    if (to.length === 0) return;

    const message = leakAlertMessage(tenant, leaks);
    let failed = 0;
    for (const recipient of to) {
      // A throw here is a ledger error, not a send error; the next recipient
      // still gets a turn.
      const outcome = await deliverOnce(
        {
          tenantId: tenant.id,
          job: "leak",
          periodKey: now.toISOString(),
          recipient,
        },
        () => Promise.resolve(message),
      ).catch(() => "failed" as const);
      if (outcome === "failed") failed++;
    }
    if (failed > 0) {
      throw new OpsSafeError(`${failed} of ${to.length} message(s) not sent`);
    }
  } catch (err) {
    void notifyOps(
      `leak alert failed for workspace ${tenant.id}: ${opsErrorText(err)}`,
      { key: `leakAlert:${tenant.id}`, cooldownMs: 60 * 60 * 1000 },
    );
  }
};
