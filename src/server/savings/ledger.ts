import { and, desc, eq, gt, gte, isNull, lt, lte, or, sql } from "drizzle-orm";
import { db, type Db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { findings, savingsLedger, tenants } from "~/server/db/schema";
import type { ResolutionReason } from "~/server/types";

import { vendorLabel, type SeatSource } from "~/server/waste/spend";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function reverseDisconnectedSavings(
  tx: Transaction,
  tenantId: string,
  source: SeatSource,
  now = new Date(),
) {
  await tx
    .select({ id: tenants.id })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .for("update");
  // A disconnected source can no longer verify any active savings.
  await tx
    .update(savingsLedger)
    .set({
      reversedAt: sql`greatest(${savingsLedger.realizedAt}, ${now.toISOString()}::timestamptz)`,
    })
    .where(
      and(
        eq(savingsLedger.tenantId, tenantId),
        eq(savingsLedger.vendor, vendorLabel(source)),
        isNull(savingsLedger.reversedAt),
      ),
    );
}

export const DAY_MS = 86_400_000;
export const RESOLUTION_LABELS: Record<
  ResolutionReason | "unrecorded" | "no_seat_released",
  string
> = {
  license_removed: "License removed",
  seats_reduced: "Purchased seats reduced",
  license_right_sized: "Moved to a smaller license",
  excluded: "Excluded",
  threshold_changed: "Inactivity threshold changed",
  activity_resumed: "Activity resumed or account enabled",
  seats_assigned: "Idle seats assigned",
  source_removed: "Source removed",
  price_changed: "Price changed",
  other: "Other",
  unrecorded: "Reason not recorded",
  no_seat_released: "No seat released",
};

function noLongerFlagged(tx: Db, tenantId: string, since: Date, now: Date) {
  const reclamation = sql`${findings.resolutionReason} in ('license_removed', 'seats_reduced', 'license_right_sized')`;
  // Match this resolution event. Historical credits from earlier resolutions
  // or from a purchase cut while the finding stayed open do not qualify.
  const credited = sql`exists (
    select 1 from ${savingsLedger}
    where ${savingsLedger.tenantId} = ${findings.tenantId}
      and ${savingsLedger.findingId} = ${findings.id}
      and ${savingsLedger.realizedAt} = ${findings.resolvedAt}
      and ${savingsLedger.replacesEntryId} is null
  )`;
  return tx
    .select({
      reason: sql<ResolutionReason | "no_seat_released" | null>`case
        when ${reclamation} then 'no_seat_released'
        else ${findings.resolutionReason}
      end`,
      count: sql<number>`count(*)::int`,
    })
    .from(findings)
    .where(
      and(
        eq(findings.tenantId, tenantId),
        eq(findings.status, "resolved"),
        gte(findings.resolvedAt, since),
        lte(findings.resolvedAt, now),
        sql`not (coalesce(${reclamation}, false) and ${credited})`,
      ),
    )
    .groupBy(sql`1`);
}

const ledgerSnapshot = {
  isolationLevel: "repeatable read",
  accessMode: "read only",
} as const;

export async function loadRecentSavings(
  tenantId: string,
  currency: string,
  cutoff?: Date,
  days = 30,
) {
  const now = cutoff ?? new Date();
  const since = new Date(now.getTime() - days * DAY_MS);
  const [[active], resolved] = await withTenant(
    db,
    tenantId,
    async (tx) =>
      [
        await tx
          .select({
            cents: sql<number>`coalesce(sum(${savingsLedger.monthlyCents}), 0)::float8`,
            count: sql<number>`count(*)::int`,
          })
          .from(savingsLedger)
          .where(
            and(
              eq(savingsLedger.tenantId, tenantId),
              eq(savingsLedger.currency, currency),
              gte(savingsLedger.realizedAt, since),
              lte(savingsLedger.realizedAt, now),
              cutoff
                ? and(
                    or(
                      isNull(savingsLedger.reversedAt),
                      gt(savingsLedger.reversedAt, cutoff),
                    ),
                    or(
                      isNull(savingsLedger.replacesEntryId),
                      lte(savingsLedger.createdAt, cutoff),
                    ),
                  )
                : isNull(savingsLedger.reversedAt),
            ),
          ),
        await noLongerFlagged(tx, tenantId, since, now),
      ] as const,
    ledgerSnapshot,
  );
  return {
    cents: active?.cents ?? 0,
    reclaimed: active?.count ?? 0,
    reasonNotRecorded: resolved.find((row) => row.reason === null)?.count ?? 0,
    noLongerFlagged: resolved.reduce((sum, row) => sum + row.count, 0),
  };
}

const monthStart = (date: Date, offset = 0) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1));

// Express each UTC timestamp in whole calendar months plus its fraction of
// the current month. Subtracting two positions prorates even partial months.
const monthPosition = (date: ReturnType<typeof sql>) => {
  const start = sql`date_trunc('month', ${date})`;
  return sql`(extract(year from ${date}) * 12 + extract(month from ${date})
    + extract(epoch from (${date} - ${start}))
      / extract(epoch from (${start} + interval '1 month' - ${start})))`;
};

/**
 * The ledger rows of one workspace and currency that accrue by `now`, and the
 * select of their totals: the monthly run-rate still active and the value
 * accrued so far.
 */
function ledgerTotals(tenantId: string, currency: string, now: Date) {
  // A successor keeps the realization date but accrues from the transaction
  // that reversed the original. No calendar time is counted in both rows.
  const accruesAt = sql`case when ${savingsLedger.replacesEntryId} is null
    then ${savingsLedger.realizedAt} else ${savingsLedger.createdAt} end`;
  const start = monthPosition(sql`((${accruesAt}) at time zone 'UTC')`);
  const end = monthPosition(
    sql`(least(${savingsLedger.reversedAt}, ${now.toISOString()}::timestamptz) at time zone 'UTC')`,
  );
  const scope = and(
    eq(savingsLedger.tenantId, tenantId),
    eq(savingsLedger.currency, currency),
    sql`(${accruesAt}) <= ${now.toISOString()}::timestamptz`,
  );
  const columns = {
    runRate: sql<number>`coalesce(sum(${savingsLedger.monthlyCents}) filter (
        where ${savingsLedger.reversedAt} is null or ${savingsLedger.reversedAt} > ${now.toISOString()}::timestamptz
      ), 0)::float8`,
    cumulative: sql<number>`coalesce(round(sum(${savingsLedger.monthlyCents} * (${end} - ${start}))), 0)::float8`,
  };
  return { scope, columns };
}

/**
 * Only the two totals, never an entry. Free shows these read-only (decided
 * 2026-11-29); the full ledger needs the savingsLedger feature.
 */
export async function loadSavingsTotals(
  tenantId: string,
  currency: string,
  now = new Date(),
): Promise<{ runRate: number; cumulative: number }> {
  const { scope, columns } = ledgerTotals(tenantId, currency, now);
  const [totals] = await withTenant(db, tenantId, (session) =>
    session.select(columns).from(savingsLedger).where(scope),
  );
  return { runRate: totals?.runRate ?? 0, cumulative: totals?.cumulative ?? 0 };
}

/** UTC monthly buckets credit the original realization, even after reversal. */
export function realizedSavingsScope(
  tenantId: string,
  currency: string,
  start: Date,
  end: Date,
  through?: Date,
) {
  return and(
    eq(savingsLedger.tenantId, tenantId),
    eq(savingsLedger.currency, currency),
    isNull(savingsLedger.replacesEntryId),
    gte(savingsLedger.realizedAt, start),
    lt(savingsLedger.realizedAt, end),
    through && lte(savingsLedger.realizedAt, through),
  );
}

export async function loadRealizedSavingsTotal(
  tenantId: string,
  currency: string,
  start: Date,
  end: Date,
  through?: Date,
): Promise<number> {
  const [total] = await withTenant(db, tenantId, (session) =>
    session
      .select({
        cents: sql<number>`coalesce(sum(${savingsLedger.monthlyCents}), 0)::float8`,
      })
      .from(savingsLedger)
      .where(realizedSavingsScope(tenantId, currency, start, end, through)),
  );
  return total?.cents ?? 0;
}

/** Call only after checking the workspace's savingsLedger entitlement. */
export async function loadSavingsLedger(
  tenantId: string,
  currency: string,
  now = new Date(),
) {
  const months = Array.from({ length: 24 }, (_, i) =>
    monthStart(now, i - 23)
      .toISOString()
      .slice(0, 7),
  );
  const since = monthStart(now, -23);
  const { scope, columns } = ledgerTotals(tenantId, currency, now);
  const [entries, resolved, [totals]] = await withTenant(
    db,
    tenantId,
    async (tx) =>
      [
        await tx.query.savingsLedger.findMany({
          where: and(scope, gte(savingsLedger.realizedAt, since)),
          columns: {
            id: true,
            rule: true,
            vendor: true,
            skuId: true,
            reason: true,
            monthlyCents: true,
            currency: true,
            realizedAt: true,
            reversedAt: true,
            replacesEntryId: true,
          },
          orderBy: [desc(savingsLedger.realizedAt), desc(savingsLedger.id)],
        }),
        await noLongerFlagged(tx, tenantId, since, now),
        await tx.select(columns).from(savingsLedger).where(scope),
      ] as const,
    ledgerSnapshot,
  );
  const buckets = new Map<string, number>();
  for (const entry of entries) {
    if (entry.replacesEntryId) continue;
    const month = entry.realizedAt.toISOString().slice(0, 7);
    buckets.set(month, (buckets.get(month) ?? 0) + entry.monthlyCents);
  }
  const series = months.map((month) => ({
    month,
    cents: buckets.get(month) ?? 0,
  }));
  return {
    realizedThisMonth: series.at(-1)?.cents ?? 0,
    series,
    runRate: totals?.runRate ?? 0,
    cumulative: totals?.cumulative ?? 0,
    entries,
    noLongerFlagged: resolved,
  };
}
