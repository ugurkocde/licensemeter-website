import { and, desc, eq, inArray, lte, sql } from "drizzle-orm";
import { normalizeCurrencyCents } from "~/lib/currency";
import { fmtAgo, fmtDate } from "~/lib/format";
import type { AccessContext } from "~/server/access";
import { db } from "~/server/db";
import {
  findings,
  snapshots,
  syncRuns,
  tenants,
  tenantUsers,
} from "~/server/db/schema";
import { hasFeature } from "~/server/entitlement";
import { LEAK_RULES } from "~/server/leakAlerts";
import {
  loadRealizedSavingsTotal,
  loadSavingsTotals,
} from "~/server/savings/ledger";
import { portfolioAlerts, scanHealth } from "./health";
import { forEachTenant, portfolioTenantIds } from "./scope";

const DAY_MS = 86_400_000;

export async function loadPortfolio(ctx: AccessContext, now = new Date()) {
  const ids = portfolioTenantIds(ctx);
  const members = new Map(ctx.workspaces.map((ws) => [ws.id, ws]));
  const showAlerts = hasFeature(ctx.entitlement, "portfolioAlerts");
  const monthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth()),
  );
  const monthEnd = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1),
  );
  const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
  const rows = await forEachTenant(ids, async (id) => {
    const ws = members.get(id)!;
    const tenant = await db.query.tenants.findFirst({
      where: eq(tenants.id, id),
      columns: {
        id: true,
        consentedAt: true,
        currency: true,
        currencyRatePpm: true,
      },
    });
    if (!tenant) return null;
    const isImported = !tenant.consentedAt && !ws.isDemo;
    const [snapshot, run, lastImport, counts, monthCents, savings] =
      await Promise.all([
        db.query.snapshots.findFirst({
          where: eq(snapshots.tenantId, id),
          orderBy: desc(snapshots.day),
          columns: {
            day: true,
            purchasedSeats: true,
            totalMonthlySpendCents: true,
            totalMonthlyWasteCents: true,
          },
        }),
        db.query.syncRuns.findFirst({
          where: eq(syncRuns.tenantId, id),
          orderBy: desc(syncRuns.startedAt),
          columns: { status: true, finishedAt: true },
        }),
        isImported
          ? db.query.tenantUsers.findFirst({
              where: eq(tenantUsers.tenantId, id),
              orderBy: desc(tenantUsers.syncedAt),
              columns: { syncedAt: true },
            })
          : null,
        db
          .select({
            open: sql<number>`count(*)::int`,
            newLeaks: sql<number>`count(*) filter (where ${inArray(findings.rule, [...LEAK_RULES])} and ${findings.firstSeenAt} >= ${weekAgo.toISOString()}::timestamptz and ${findings.firstSeenAt} <= ${now.toISOString()}::timestamptz)::int`,
          })
          .from(findings)
          .where(
            and(
              eq(findings.tenantId, id),
              inArray(findings.status, ["open", "acknowledged"]),
            ),
          ),
        loadRealizedSavingsTotal(
          id,
          tenant.currency,
          monthStart,
          monthEnd,
          now,
        ),
        loadSavingsTotals(id, tenant.currency, now),
      ]);
    const compatibleBaseline =
      showAlerts && snapshot
        ? await db.query.snapshots.findFirst({
            where: and(
              eq(snapshots.tenantId, id),
              lte(
                snapshots.day,
                new Date(new Date(snapshot.day).getTime() - 30 * DAY_MS)
                  .toISOString()
                  .slice(0, 10),
              ),
            ),
            orderBy: desc(snapshots.day),
            columns: { day: true, totalMonthlyWasteCents: true },
          })
        : null;
    const baseline =
      compatibleBaseline &&
      snapshot &&
      new Date(snapshot.day).getTime() -
        new Date(compatibleBaseline.day).getTime() <=
        37 * DAY_MS
        ? compatibleBaseline.totalMonthlyWasteCents
        : null;
    const importedAt = lastImport?.syncedAt ?? null;
    const health = scanHealth(run, importedAt, now);
    const normalize = (cents: number) =>
      normalizeCurrencyCents(
        cents,
        tenant.currencyRatePpm,
        ctx.tenant.currencyRatePpm,
      );
    const newLeaks = counts[0]?.newLeaks ?? 0;
    return {
      ws,
      currency: tenant.currency,
      snapshot,
      isImported,
      health,
      syncText: importedAt
        ? `Imported ${fmtDate(importedAt)}`
        : fmtAgo(run?.finishedAt ?? null),
      openFindings: counts[0]?.open ?? 0,
      newLeaks,
      reportingSpendCents: snapshot
        ? normalize(snapshot.totalMonthlySpendCents)
        : null,
      reportingWasteCents: snapshot
        ? normalize(snapshot.totalMonthlyWasteCents)
        : null,
      monthCents: normalize(monthCents),
      toDateCents: normalize(savings.cumulative),
      alerts: showAlerts
        ? portfolioAlerts(
            health,
            snapshot?.totalMonthlyWasteCents ?? null,
            baseline,
            newLeaks,
          )
        : [],
    };
  });
  return rows
    .filter((row) => row !== null)
    .sort(
      (a, b) => (b.reportingWasteCents ?? 0) - (a.reportingWasteCents ?? 0),
    );
}

export type PortfolioRow = Awaited<ReturnType<typeof loadPortfolio>>[number];
