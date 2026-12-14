import { wasteShareLabel } from "./wasteShare";
import { and, asc, desc, eq, gte, inArray, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import { AccessRequestCards } from "~/components/workspace/AccessRequestCards";
import { AccessGrantedNotice } from "~/components/workspace/AccessGrantedNotice";
import type { Metadata } from "next";
import Link from "next/link";

import { ButtonAnchor, ButtonLink, Card } from "~/components/ui";
import { RightSizeTeaser } from "~/components/workspace/RightSizeTeaser";
import { FindingChip } from "~/components/workspace/FindingChip";
import { InventoryTable } from "~/components/workspace/InventoryTable";
import {
  MetricCards,
  type BreakdownRow,
  type MetricCardData,
} from "~/components/workspace/MetricCards";
import { OptimizationSummary } from "~/components/workspace/OptimizationSummary";
import { summarizeOptimization } from "~/server/waste/optimization";
import { OnboardingEmptyState } from "~/components/workspace/OnboardingEmptyState";
import { PriceAccuracyCard } from "~/components/workspace/PriceAccuracyCard";
import { NextRenewalAction } from "~/components/workspace/RenewalPlanView";
import { UnpricedNotice } from "~/components/workspace/UnpricedNotice";
import { SyncNowButton } from "~/components/workspace/SyncNowButton";
import {
  SyncStatusPanel,
  SyncStatusProvider,
  SyncStatusText,
} from "~/components/workspace/SyncStatus";
import { TrendChart } from "~/components/workspace/TrendChart";
import { Tour } from "~/components/workspace/Tour";
import {
  dataTourSteps,
  welcomeTourSteps,
} from "~/components/workspace/tourSteps";
import { fmtAgo, fmtDate, fmtMoney, fmtNumber } from "~/lib/format";
import { sameRenewalVendor } from "~/lib/renewalVendor";
import { calculatePriceCoverage } from "~/lib/priceCoverage";
import { syncStatusRun } from "~/lib/syncStatusRun";
import {
  ALL_RULES,
  isRightSizingRule,
  RIGHT_SIZING_RULES,
  RULE_META,
} from "~/lib/rules";
import { upgradePath } from "~/lib/upgrade";
import type { WasteRuleId } from "~/server/types";
import { requireAccess, hasRole, type AccessContext } from "~/server/access";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { reverseTrialEnabled } from "~/env";
import {
  TrialEndedCard,
  TrialStartCard,
} from "~/components/billing/TrialCards";
import {
  trialCardCookie,
  TRIAL_START_CARD_DAYS,
  trialCardKey,
} from "~/lib/trialCard";
import { canExtendTrial, EXTEND_CLOSES_DAYS_AFTER_END } from "~/server/trial";
import { tenantHasPaid } from "~/server/trialDigest";
import {
  hadReverseTrial,
  loadTrial,
  startTrialOnVisitSafely,
} from "~/server/trialStore";
import { hasFeature } from "~/server/entitlement";
import { loadRenewalPlan } from "~/server/renewals/loadPlan";
import { nextRenewalAction } from "~/server/renewals/plan";
import { auth } from "~/server/auth";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import {
  findOrganizationWorkspaceHint,
  accessRequestNoticesOf,
  ownAccessRequest,
} from "~/server/domainJoin";
import { workspaceHasConnectorOrData } from "~/server/workspaceState";
import { daysUntilDate } from "~/server/digestDelta";
import { loadWasteHistory } from "~/server/historyStore";
import {
  billedSeatsOf,
  isShelfwareExempt,
  paidSeatsOf,
  unpricedSkuCount,
} from "~/server/waste/engine";
import {
  findings,
  syncRuns,
  tenantUsers,
  vendorRenewals,
} from "~/server/db/schema";

import { loadRecentSavings } from "~/server/savings/ledger";
import {
  comparableWaste,
  findingSource,
  vendorLabel,
} from "~/server/waste/spend";
import { loadLicenseSpend } from "~/server/waste/spendStore";
import { overviewPriceConfidence } from "~/server/savings/pageData";
import {
  PriceConfidenceBadge,
  PriceConfidenceLocked,
} from "~/components/workspace/PriceConfidence";

export const metadata: Metadata = { title: "Overview" };

export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ accessRequest?: string; csvAnalysis?: string }>;
}) {
  const ctx = await requireAccess("viewer");
  const tenantId = ctx.tenant.id;
  const params = await searchParams;
  const successRequest =
    !ctx.user.isDemo && z.guid().safeParse(params.accessRequest).success
      ? await ownAccessRequest(db, ctx.user.oid, params.accessRequest!)
      : null;
  const confirmation =
    successRequest?.role && successRequest.tenantId === tenantId ? (
      <AccessGrantedNotice
        key={successRequest.id}
        workspaceName={successRequest.tenantName ?? "your company’s workspace"}
        role={successRequest.role}
      />
    ) : null;

  // Workspace-first onboarding: a workspace that has connected no service yet
  // lands on the dashboard but sees the onboarding empty state (nudge to connect
  // a first service) instead of a dashboard of zeros. Demo always has data.
  const hasConnectorOrData =
    ctx.tenant.isDemo || (await workspaceHasConnectorOrData(tenantId));
  if (!hasConnectorOrData) {
    const requests = ctx.user.isDemo
      ? []
      : await accessRequestNoticesOf(db, ctx.user.oid);
    if (requests.length)
      return (
        <>
          {confirmation}
          <AccessRequestCards requests={requests} />
        </>
      );
    // A colleague who was not let into their organization's workspace lands
    // here; say so instead of leaving them to wonder where the data is.
    const session = await auth();
    const organizationHint = session
      ? await findOrganizationWorkspaceHint(
          db,
          {
            oid: ctx.user.oid,
            tid: ctx.user.tid,
            email:
              session.user.emailProven === true
                ? (session.user.email ?? "").trim().toLowerCase()
                : "",
            emailVerified: session.user.emailProven === true,
          },
          ctx.workspaces.map((w) => w.id),
        )
      : null;
    return (
      <>
        {confirmation}
        <OnboardingEmptyState organizationHint={organizationHint} />
        {!organizationHint && ctx.membership.welcomeTourAt === null && (
          <Tour
            phase="welcome"
            storageId={ctx.membership.id}
            steps={welcomeTourSteps}
            finalButtonLabel="Got it"
          />
        )}
      </>
    );
  }
  const currency = ctx.tenant.currency;
  // CSV/scan imports never get syncRuns rows; their freshness signal is the
  // import time on the user snapshots.
  const isImported = !ctx.tenant.consentedAt && !ctx.tenant.isDemo;

  const canRightSize = hasFeature(ctx.entitlement, "rightSizing");
  const openFindingsWhere = and(
    eq(findings.tenantId, tenantId),
    inArray(findings.status, ["open", "acknowledged"]),
  );

  const [
    { skus, prices, spend },
    topFindings,
    ruleAgg,
    lastRun,
    importedUser,
    wasteHistory,
    resolvedSavings,
    upcomingRenewals,
  ] = await Promise.all([
    loadLicenseSpend(tenantId),
    // Only the rows the dashboard actually renders ("Largest open findings").
    // Headline figures come from the grouped aggregate below, so a large
    // tenant never streams every finding row into the page.
    // Free workspaces never see per-user right-sizing rows here.
    withTenant(db, tenantId, (session) =>
      session.query.findings.findMany({
        where: canRightSize
          ? openFindingsWhere
          : and(
              openFindingsWhere,
              notInArray(findings.rule, [...RIGHT_SIZING_RULES]),
            ),
        orderBy: desc(findings.monthlyImpactCents),
        limit: 6,
      }),
    ),
    // Per-rule count + impact, summed in Postgres. Drives the metric cards
    // and every breakdown table without loading individual finding rows.
    withTenant(db, tenantId, (session) =>
      session
        .select({
          rule: findings.rule,
          provider: sql<string | null>`${findings.detail}->>'provider'`,
          count: sql<number>`count(*)::int`,
          seats: sql<number>`sum(case
           when ${findings.rule} = 'shelfware' then coalesce((${findings.detail}->>'unassigned')::int, 1)
           when ${findings.rule} = 'service_plans_disabled' then 0
           when ${findings.graphUserId} is null then coalesce((${findings.detail}->>'pricedInactiveCount')::int, (${findings.detail}->>'inactiveCount')::int, 1)
           when ${findings.rule} = 'overlapping_licenses' then coalesce(jsonb_array_length(${findings.detail}->'redundantSkuIds'), 1)
           when ${findings.rule} in ('disabled_account_with_license', 'inactive_90d', 'never_active', 'licensed_guest') then coalesce(jsonb_array_length(${findings.detail}->'licenses'), 1)
           else 1 end)::int`,
          cents: sql<number>`coalesce(sum(${findings.monthlyImpactCents}), 0)::int`,
        })
        .from(findings)
        .where(openFindingsWhere)
        .groupBy(findings.rule, sql`${findings.detail}->>'provider'`),
    ),
    withTenant(db, tenantId, (session) =>
      session.query.syncRuns.findFirst({
        where: eq(syncRuns.tenantId, tenantId),
        orderBy: desc(syncRuns.startedAt),
      }),
    ),
    isImported
      ? withTenant(db, tenantId, (session) =>
          session.query.tenantUsers.findFirst({
            where: eq(tenantUsers.tenantId, tenantId),
            orderBy: desc(tenantUsers.syncedAt),
          }),
        )
      : Promise.resolve(undefined),
    // Every day inside the plan's history window, newest first, reversed
    // below into ascending order for the chart.
    loadWasteHistory(tenantId, ctx.entitlement),
    loadRecentSavings(tenantId, currency),
    withTenant(db, tenantId, (session) =>
      session.query.vendorRenewals.findMany({
        where: and(
          eq(vendorRenewals.tenantId, tenantId),
          gte(
            vendorRenewals.renewalDate,
            new Date().toISOString().slice(0, 10),
          ),
        ),
        orderBy: asc(vendorRenewals.renewalDate),
        limit: 3,
      }),
    ),
  ]);

  const history = [...wasteHistory.rows].reverse();
  const renewalAction = nextRenewalAction(
    await loadRenewalPlan(ctx.tenant, new Date(), { skus, prices, spend }),
  );

  const priceBySku = new Map(prices.map((p) => [p.skuId, p.monthlyPriceCents]));

  // Real, purchased SKUs only. Microsoft auto-provisions free/viral/capacity
  // sentinels (WINDOWS_STORE's 1,000,000 prepaid units, FLOW_FREE, etc.) into
  // every tenant; they carry no cost and only add noise. Excluding them here
  // (the same exemption the waste engine and seat-tier gate already use) keeps
  // the spend total, the assigned-seat count and the inventory table all
  // reconciled to one set of SKUs.
  const realSkus = skus.filter(
    (s) => !isShelfwareExempt(s.skuPartNumber, s.skuId),
  );

  const spendBySku = new Map(spend.rows.map((row) => [row.skuId, row.cents]));
  const monthlySpend = spend.totalCents;
  const microsoftSpend = spend.rows
    .filter((row) => row.vendor === "microsoft")
    .reduce((sum, row) => sum + row.cents, 0);
  const hasOtherConnectorSpend = spend.rows.some(
    (row) => row.vendor !== "microsoft" && row.cents > 0,
  );
  const hasOtherConnectorSeats = spend.rows.some(
    (row) => row.vendor !== "microsoft" && row.seats > 0,
  );
  const uncappedWaste = ruleAgg.reduce((sum, r) => sum + r.cents, 0);
  const monthlyWaste = comparableWaste(uncappedWaste, monthlySpend);
  const capAdjustment = monthlyWaste - uncappedWaste;
  const confidence = overviewPriceConfidence(
    ctx.entitlement,
    spend,
    ctx.tenant.currencyRatePpm,
  );

  // Inventory rows for the dashboard table, sorted client-side (default: spend
  // descending). Pre-shaped here so the client component stays serializable.
  const inventoryRows = realSkus.map((s) => ({
    skuId: s.skuId,
    name: s.displayName ?? s.skuPartNumber,
    partNumber: s.skuPartNumber,
    purchased: paidSeatsOf(s),
    assigned: s.consumedUnits,
    spendCents: spendBySku.get(s.skuId) ?? 0,
  }));

  const priceRowsBySku = new Map(prices.map((p) => [p.skuId, p]));
  const priceCoverage = calculatePriceCoverage(
    realSkus.map((s) => {
      const price = priceRowsBySku.get(s.skuId);
      return {
        seats: billedSeatsOf(s),
        priceCents: price?.monthlyPriceCents ?? 0,
        source: price?.source,
      };
    }),
  );
  const unpricedSkus = unpricedSkuCount(
    realSkus,
    (skuId) => priceBySku.get(skuId) ?? 0,
  );

  const nextRenewal = upcomingRenewals[0] ?? null;
  const renewalDays = daysUntilDate(
    nextRenewal?.renewalDate ?? null,
    new Date(),
  );
  const noticeDaysUntil =
    renewalDays === null ? null : renewalDays - (nextRenewal?.noticeDays ?? 0);
  const renewalRules = ruleAgg.filter(({ rule, provider }) => {
    const vendor = vendorLabel(findingSource({ rule, detail: { provider } }));
    return nextRenewal && sameRenewalVendor(vendor, nextRenewal.vendor);
  });
  const renewalCount = renewalRules.reduce((sum, row) => sum + row.count, 0);
  const renewalWaste = renewalRules.reduce((sum, row) => sum + row.cents, 0);
  const openCount = ruleAgg.reduce((sum, r) => sum + r.count, 0);

  // A partial sync finished but some steps degraded to warnings/failures (e.g.
  // a usage report was unavailable). Surface the count so admins know figures
  // may be incomplete without digging into the sync log.
  const degradedSteps =
    lastRun?.steps.filter(
      (s) => s.status === "warning" || s.status === "failed",
    ).length ?? 0;

  // Imported workspaces have no sync button, so do not tell them to run one.
  const emptyInventory = isImported
    ? "No license data yet. Upload a fresh export to update this workspace."
    : "No license data yet. Run a sync.";

  // Drill-down rows for each metric card. Each breakdown is derived from the
  // exact same inputs as the headline figure, so the rows always sum to the
  // number on the card.
  const billedSeats = spend.rows.reduce((sum, row) => sum + row.seats, 0);

  // Spend by product: zero-cost SKUs (free/viral sentinels) drop out, leaving
  // only rows that actually contribute to monthly spend.
  const spendRows: BreakdownRow[] = spend.rows
    .filter((row) => row.cents > 0)
    .sort((a, b) => b.cents - a.cents)
    .map((row) => ({
      label:
        row.vendor === "microsoft"
          ? (realSkus.find((sku) => sku.skuId === row.skuId)?.displayName ??
            row.name)
          : `${vendorLabel(row.vendor)} · ${row.name}`,
      sub: `${fmtNumber(row.seats, currency)} × ${fmtMoney(row.priceCents, currency)}`,
      value: fmtMoney(row.cents, currency),
    }));

  // Findings grouped by rule, the shared basis for the waste, annualized-waste
  // and open-findings breakdowns.
  const byRule = new Map<
    WasteRuleId,
    { count: number; cents: number; seats: number }
  >();
  for (const r of ruleAgg) {
    const previous = byRule.get(r.rule);
    byRule.set(r.rule, {
      count: (previous?.count ?? 0) + r.count,
      seats: (previous?.seats ?? 0) + r.seats,
      cents: (previous?.cents ?? 0) + r.cents,
    });
  }
  const optimization = summarizeOptimization(
    [...byRule].map(([rule, row]) => ({
      rule,
      count: row.seats,
      monthlyImpactCents: row.cents,
    })),
  );
  const rightSize = [...byRule].reduce(
    (total, [rule, row]) =>
      isRightSizingRule(rule)
        ? { count: total.count + row.count, cents: total.cents + row.cents }
        : total,
    { count: 0, cents: 0 },
  );
  const ruleEntries = [...byRule.entries()].sort(
    (a, b) => b[1].cents - a[1].cents || b[1].count - a[1].count,
  );
  const ruleLabel = (r: WasteRuleId) => RULE_META[r]?.label ?? r;

  const wasteRows: BreakdownRow[] = ruleEntries.map(([rule, agg]) => ({
    label: ruleLabel(rule),
    sub: `${fmtNumber(agg.count, currency)} ${agg.count === 1 ? "finding" : "findings"}`,
    value: fmtMoney(agg.cents, currency),
    tone: agg.cents > 0 ? "waste" : "ink",
  }));
  const annualRows: BreakdownRow[] = ruleEntries.map(([rule, agg]) => ({
    label: ruleLabel(rule),
    sub: `${fmtMoney(agg.cents, currency)}/mo × 12`,
    value: fmtMoney(agg.cents * 12, currency),
    tone: agg.cents > 0 ? "waste" : "ink",
  }));
  if (capAdjustment < 0) {
    const label = "Capped at comparable spend";
    wasteRows.push({ label, value: fmtMoney(capAdjustment, currency) });
    annualRows.push({
      label,
      sub: `${fmtMoney(capAdjustment, currency)}/mo × 12`,
      value: fmtMoney(capAdjustment * 12, currency),
    });
  }
  const findingRows: BreakdownRow[] = ruleEntries.map(([rule, agg]) => ({
    label: ruleLabel(rule),
    sub: agg.cents > 0 ? `${fmtMoney(agg.cents, currency)}/mo` : undefined,
    value: fmtNumber(agg.count, currency),
  }));

  const listPriceFootnote = !priceCoverage.complete
    ? `${priceCoverage.customProducts} of ${priceCoverage.totalProducts} product prices use contract values; remaining figures are estimates or unpriced.`
    : undefined;

  const metricCards: MetricCardData[] = [
    {
      key: "spend",
      label: "Monthly license spend",
      value: fmtMoney(monthlySpend, currency),
      sub: `${fmtNumber(billedSeats, currency)} ${hasOtherConnectorSeats ? "billed or active seats" : "billed seats"}`,
      note: confidence ? (
        <PriceConfidenceBadge confidence={confidence} />
      ) : (
        <PriceConfidenceLocked
          hadReverseTrial={await hadReverseTrial(ctx.tenant)}
        />
      ),
      tone: "ink",
      explainer:
        "Billed Microsoft seats and active seats at other vendors × their monthly prices. Trial seats are free.",
      detail: {
        formula:
          "For each Microsoft product, we multiply its billed seats (unused paid seats and any extra paid assignments, excluding trials and free products) by its monthly price. Other vendors use active entitlements where purchased totals are unavailable. API usage charges are separate.",
        source:
          "Seat counts come from your latest sync or import. Prices come from your price book.",
        columns: ["Product (seats × price)", "Spend / mo"],
        rows: spendRows,
        totalLabel: "Total monthly spend",
        totalValue: fmtMoney(monthlySpend, currency),
        emptyText: "No priced license data yet.",
      },
    },
    {
      key: "waste",
      label: "Monthly waste",
      value: fmtMoney(monthlyWaste, currency),
      sub: wasteShareLabel(microsoftSpend, ruleAgg, hasOtherConnectorSpend),
      tone: "waste",
      note: !priceCoverage.complete ? (
        <>
          Includes list estimates or unpriced seats.{" "}
          <Link
            href="/app/licenses"
            className="hover:text-ink underline underline-offset-4"
          >
            Set your actual prices
          </Link>
        </>
      ) : null,
      explainer:
        "Monthly waste includes open findings across all connectors, capped at monthly spend. The percentage compares Microsoft waste with recorded Microsoft spend.",
      detail: {
        formula:
          "Monthly waste adds the cost of open and acknowledged findings and caps the total at monthly spend.",
        source:
          "Findings are raised during sync by the detection rules; resolved findings are excluded. The percentage compares Microsoft findings with recorded Microsoft spend.",
        columns: ["Rule", "Impact / mo"],
        rows: wasteRows,
        totalLabel: "Total monthly waste",
        totalValue: fmtMoney(monthlyWaste, currency),
        emptyText: "No open findings, nothing flagged as waste.",
        footnote: listPriceFootnote,
      },
    },
    {
      key: "annual",
      label: "Annualized waste",
      value: fmtMoney(monthlyWaste * 12, currency),
      sub: "if nothing changes",
      tone: "waste",
      explainer:
        "Monthly waste projected over a full year: monthly waste × 12.",
      detail: {
        formula:
          "Monthly waste × 12 months. A projection of what the open findings cost over a year if nothing is reclaimed.",
        source: "Same findings as monthly waste, each multiplied by twelve.",
        columns: ["Rule", "Impact / yr"],
        rows: annualRows,
        totalLabel: "Total annualized waste",
        totalValue: fmtMoney(monthlyWaste * 12, currency),
        emptyText: "No open findings, nothing flagged as waste.",
        footnote: listPriceFootnote,
      },
    },
    {
      key: "findings",
      label: "Open findings",
      value: fmtNumber(openCount, currency),
      sub: `across ${ALL_RULES.length} rules`,
      tone: "ink",
      explainer:
        "How many findings are currently open or acknowledged, across all detection rules.",
      detail: {
        formula:
          "A count of every finding whose status is open or acknowledged. Resolved findings drop out of the count.",
        source: `Findings are raised during sync by ${ALL_RULES.length} detection rules. Each rule flags a distinct kind of license waste.`,
        columns: ["Rule", "Open"],
        rows: findingRows,
        totalLabel: "Total open findings",
        totalValue: fmtNumber(openCount, currency),
        emptyText: "No open findings.",
        footnote: `${ruleEntries.length} of ${ALL_RULES.length} rules currently have open findings.`,
      },
    },
    {
      key: "savings",
      label: "Realized savings (30d)",
      value: fmtMoney(resolvedSavings.cents, currency),
      sub: `${fmtNumber(resolvedSavings.reclaimed, currency)} reclaimed, ${fmtNumber(resolvedSavings.noLongerFlagged, currency)} no longer flagged`,
      tone: "ink",
      note: (
        <Link className="underline underline-offset-4" href="/app/savings">
          Savings ledger
        </Link>
      ),
      explainer:
        "Monthly value of licenses removed and purchased seats reduced in the last 30 days, while the savings are still active.",
      detail: {
        formula:
          "Adds the monthly value of licenses removed and purchased seats reduced in the last 30 days. Savings stop contributing when the underlying change can no longer be verified.",
        source:
          "A sync or a fresh seat import must confirm the change. Removing a license frees a seat for reuse. Reducing purchases lowers seat commitments. Other resolutions are counted separately.",
        columns: ["Measure", "Value"],
        rows: [
          {
            label: "Reclaimed ledger entries",
            value: fmtNumber(resolvedSavings.reclaimed, currency),
          },
          {
            label: "No longer flagged",
            value: fmtNumber(resolvedSavings.noLongerFlagged, currency),
            sub:
              resolvedSavings.reasonNotRecorded > 0
                ? `Reason not recorded (${fmtNumber(resolvedSavings.reasonNotRecorded, currency)})`
                : undefined,
          },
        ],
        totalLabel: "Realized monthly value",
        totalValue: fmtMoney(resolvedSavings.cents, currency),
      },
    },
  ];

  const trialCard = await trialCardFor(ctx, params);

  return (
    <div className="mx-auto max-w-5xl">
      {confirmation}
      {trialCard}
      {params.csvAnalysis === "pending" && !ctx.tenant.consentedAt && (
        <p role="status" className="text-gold-text mb-4 text-sm">
          Your CSV import was saved. Findings will refresh the next time
          analysis runs. You can retry the upload after the current workspace
          update finishes.
        </p>
      )}
      {ctx.membership.dataTourAt === null && (
        <Tour
          phase="data"
          storageId={ctx.membership.id}
          steps={dataTourSteps}
          finalButtonLabel="Done"
        />
      )}
      {/* The sync status covers the header line, Sync now and the slot below
          the header: live progress, then a confirmation or the problem. */}
      <SyncStatusProvider initialRun={syncStatusRun(lastRun)}>
        <header className="rise rise-1 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl tracking-tight">Overview</h1>
            <p className="text-ink-soft mt-1 text-sm">
              <SyncStatusText>
                {lastRun?.status === "running"
                  ? "Sync running…"
                  : isImported
                    ? `Imported ${fmtDate(importedUser?.syncedAt ?? null)}`
                    : `Last synced ${fmtAgo(lastRun?.finishedAt ?? null)}`}
                {lastRun?.status === "failed" && (
                  <span className="text-danger-text ml-2">
                    (last sync failed)
                  </span>
                )}
                {lastRun?.status === "partial" && (
                  <span className="text-gold-text ml-2">
                    (completed with warnings
                    {degradedSteps > 0
                      ? ` · ${fmtNumber(degradedSteps, currency)} ${
                          degradedSteps === 1 ? "step" : "steps"
                        } degraded`
                      : ""}
                    )
                  </span>
                )}
              </SyncStatusText>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ButtonAnchor href="/api/export/report">PDF report</ButtonAnchor>
            {/* Imported workspaces (consentedAt null) have no Graph access: a
                  manual sync could only fail. Demo tenants have consentedAt set. */}
            {hasRole(ctx, "admin") && ctx.tenant.consentedAt && (
              <SyncNowButton />
            )}
          </div>
        </header>
        <SyncStatusPanel className="rise mt-5" />
      </SyncStatusProvider>

      {!ctx.tenant.consentedAt && !ctx.tenant.isDemo && (
        <section className="rise rise-2 mt-8">
          <Card title="Imported workspace">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="text-ink-soft max-w-2xl text-sm">
                Figures come from your last instant scan or CSV upload. Connect
                the read-only sync for nightly updates, leak alerts and trends.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <ButtonLink variant="primary" href="/app/connectors/microsoft">
                  Connect the read-only sync
                </ButtonLink>
                <ButtonAnchor href="/api/scan/start">
                  Re-run instant scan
                </ButtonAnchor>
                <ButtonLink href="/app/connect/csv">
                  Upload fresh exports
                </ButtonLink>
              </div>
            </div>
          </Card>
        </section>
      )}

      {renewalDays !== null && renewalDays < 0 && (
        <p className="rise rise-2 text-ink-faint mt-8 text-sm">
          Renewal date passed:{" "}
          <Link
            href="/app/renewals"
            className="hover:text-ink underline underline-offset-4"
          >
            update it in Renewals
          </Link>
          .
        </p>
      )}
      {renewalDays !== null &&
        noticeDaysUntil !== null &&
        renewalDays >= 0 &&
        noticeDaysUntil <= 90 && (
          <section className="rise rise-2 mt-8">
            <Card title="Renewal window">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="font-display text-2xl tracking-tight">
                    {renewalDays === 0
                      ? "Renewal today"
                      : `${nextRenewal?.vendor}: renewal in ${renewalDays} ${renewalDays === 1 ? "day" : "days"}`}
                  </div>
                  <p className="text-ink-soft mt-1 text-sm">
                    {nextRenewal?.contractName}.{" "}
                    {fmtNumber(renewalCount, currency)} open{" "}
                    {renewalCount === 1 ? "finding" : "findings"} for this
                    vendor worth{" "}
                    <span className="text-waste-text font-medium">
                      {fmtMoney(renewalWaste, currency)}/mo
                    </span>
                    .{" "}
                    {renewalCount > 0
                      ? "Review these seats before renewing."
                      : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <ButtonLink href="/app/findings">Review findings</ButtonLink>
                  <ButtonLink href="/app/renewals">Renewal calendar</ButtonLink>
                </div>
              </div>
            </Card>
          </section>
        )}

      {renewalAction && (
        <NextRenewalAction
          item={renewalAction}
          teaser={!hasFeature(ctx.entitlement, "renewalPlans")}
          currency={currency}
        />
      )}

      <MetricCards cards={metricCards} />
      <div className="mt-5">
        <OptimizationSummary
          summary={optimization}
          currency={currency}
          canRightSize={canRightSize}
        />
      </div>

      {unpricedSkus > 0 && (
        <section className="rise rise-2 mt-6">
          <UnpricedNotice count={unpricedSkus} />
        </section>
      )}

      {!priceCoverage.complete && priceCoverage.totalProducts > 0 && (
        <section className="rise rise-2 mt-6">
          <PriceAccuracyCard coverage={priceCoverage} />
        </section>
      )}

      <section className="rise rise-3 mt-8">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <h2 className="text-ink-faint text-xs font-medium tracking-[0.18em] uppercase">
              Next best actions
            </h2>
            <p className="text-ink-soft mt-1 text-sm">
              Highest-value open findings to review first.
            </p>
          </div>
          <Link
            href="/app/findings"
            className="text-ink-soft hover:text-ink text-xs underline-offset-4 hover:underline"
          >
            All findings →
          </Link>
        </div>
        {topFindings.length === 0 && !canRightSize && rightSize.count > 0 ? (
          <div className="mt-3">
            <RightSizeTeaser
              heading="h3"
              summary={{
                count: rightSize.count,
                impact: rightSize.cents,
                currency,
              }}
              overQuantity={ctx.entitlement.state === "overQuantity"}
            >
              {rightSize.count} open{" "}
              {rightSize.count === 1
                ? "right-sizing finding is"
                : "right-sizing findings are"}{" "}
              locked on Free. Upgrade to inspect per-user downgrade
              recommendations and savings.
            </RightSizeTeaser>
          </div>
        ) : (
          <ul className="border-line bg-card mt-3 border">
            {topFindings.map((f) => (
              <li key={f.id} className="border-line border-b last:border-b-0">
                <Link
                  href={`/app/findings/${f.id}`}
                  className="group hover:bg-canvas flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <FindingChip rule={f.rule} detail={f.detail} />
                    <span className="truncate text-sm underline-offset-4 group-hover:underline">
                      {f.title}
                    </span>
                  </div>
                  <span className="tnum text-waste-text shrink-0 font-mono text-sm font-medium">
                    {f.monthlyImpactCents > 0
                      ? `${fmtMoney(f.monthlyImpactCents, currency)}/mo`
                      : "-"}
                  </span>
                </Link>
              </li>
            ))}
            {topFindings.length === 0 && (
              <li className="text-ink-soft px-4 py-8 text-center text-sm">
                No open findings. Either the tenant is spotless or the first
                sync has not finished yet.
              </li>
            )}
          </ul>
        )}
      </section>

      <TrendChart
        currency={currency}
        windowUpgradeHref={
          wasteHistory.cutOff ? upgradePath("history24") : undefined
        }
        points={history.map((s) => ({
          day: s.day,
          spendCents: s.totalMonthlySpendCents,
          wasteCents: comparableWaste(
            s.totalMonthlyWasteCents,
            s.totalMonthlySpendCents,
          ),
          rightSizeMonthlyCents: s.rightSizeMonthlyCents,
        }))}
      />

      <InventoryTable
        rows={inventoryRows}
        currency={currency}
        emptyText={emptyInventory}
      />
    </div>
  );
}

/**
 * The reverse trial's card at the top of the overview: the start card in its
 * first days, the end card while the trial can still be extended. Each one
 * stays hidden for this trial once dismissed.
 */
async function trialCardFor(
  ctx: AccessContext,
  params: Record<string, string | undefined>,
) {
  if (ctx.tenant.isDemo || ctx.user.isDemo) return null;
  const trial = await loadTrial(ctx.tenant);
  // An owner or admin with a session from before the trial existed starts it
  // by opening the app, as a fresh sign-in would. The reload picks up Pro.
  if (
    !trial &&
    hasRole(ctx, "admin") &&
    ctx.entitlement.state === "free" &&
    (await startTrialOnVisitSafely(ctx.tenant))
  ) {
    // Keep the one-time banners the query string carries.
    const query = new URLSearchParams(
      Object.entries(params).filter(
        (e): e is [string, string] => typeof e[1] === "string",
      ),
    ).toString();
    redirect(query ? `/app?${query}` : "/app");
  }
  if (!trial) return null;
  const now = new Date();
  const dismissed = (await cookies()).get(
    trialCardCookie(ctx.tenant.id),
  )?.value;
  const day = 86_400_000;
  if (ctx.entitlement.state === "reverseTrial") {
    const key = trialCardKey(trial.startedAt, "start");
    if (
      dismissed === key ||
      now.getTime() - trial.startedAt.getTime() > TRIAL_START_CARD_DAYS * day
    )
      return null;
    return (
      <TrialStartCard
        endsOn={fmtDate(trial.endsAt)}
        daysLeft={Math.max(
          1,
          Math.ceil((trial.endsAt.getTime() - now.getTime()) / day),
        )}
        cardKey={key}
      />
    );
  }
  const key = trialCardKey(trial.startedAt, "ended");
  const since = now.getTime() - trial.endsAt.getTime();
  // Only while the one extension is still on offer, and never for a
  // workspace that has paid since: those see the regular plan prompts.
  if (
    ctx.entitlement.state !== "free" ||
    trial.endedEarlyAt !== null ||
    dismissed === key ||
    since < 0 ||
    since > EXTEND_CLOSES_DAYS_AFTER_END * day ||
    !reverseTrialEnabled() ||
    !canExtendTrial(trial, now) ||
    (await tenantHasPaid(ctx.tenant))
  )
    return null;
  return (
    <TrialEndedCard
      endedOn={fmtDate(trial.endsAt)}
      canExtend
      canAct={hasRole(ctx, "owner")}
      cardKey={key}
    />
  );
}
