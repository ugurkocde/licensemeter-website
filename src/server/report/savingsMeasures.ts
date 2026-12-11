import { and, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { db } from "~/server/db";
import { savingsLedger, type TenantRow } from "~/server/db/schema";

export const savingsScope = (
  tenant: Pick<TenantRow, "id" | "currency">,
  end: Date,
) =>
  and(
    eq(savingsLedger.tenantId, tenant.id),
    // Currency changes convert the workspace ledger to its current currency.
    eq(savingsLedger.currency, tenant.currency),
    isNull(savingsLedger.reversedAt),
    lt(savingsLedger.realizedAt, end),
  );

export async function savingsMeasures(
  tenant: Pick<TenantRow, "id" | "currency">,
  start: Date,
  end: Date,
) {
  const [totals] = await db
    .select({
      monthCents: sql<number>`coalesce(sum(${savingsLedger.monthlyCents}) filter (where ${gte(savingsLedger.realizedAt, start)}), 0)::float8`,
      toDateCents: sql<number>`coalesce(sum(${savingsLedger.monthlyCents}), 0)::float8`,
    })
    .from(savingsLedger)
    .where(savingsScope(tenant, end));
  return totals ?? { monthCents: 0, toDateCents: 0 };
}
