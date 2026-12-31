import type { GraphSubscription } from "~/server/graph/types";

export type SkuTerms = {
  /** Seats of enabled trial subscriptions; Microsoft counts them as prepaid. */
  trialUnits: number;
  /**
   * Renewal date of the paid seats: the earliest nextLifecycleDateTime among
   * enabled paid subscriptions. When every enabled subscription of the SKU is
   * a trial, the earliest trial end instead. Null when Microsoft reports none
   * (free and viral SKUs).
   */
  nextLifecycleAt: Date | null;
  renewingSeats: number | null;
};

const lifecycleDate = (value: string | null): Date | null => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

/**
 * Folds /directory/subscriptions into one row per SKU. Only "Enabled"
 * subscriptions count: their seats are the ones in subscribedSkus'
 * prepaidUnits.enabled, which is what the trial seats are subtracted from.
 */
export const subscriptionTermsBySku = (
  subscriptions: readonly GraphSubscription[],
): Map<string, SkuTerms> => {
  const bySku = new Map<string, GraphSubscription[]>();
  for (const s of subscriptions) {
    // An empty subscription cannot be renewed. Its date must not hide a
    // later subscription that still has seats.
    if (s.status !== "Enabled" || s.totalLicenses <= 0) continue;
    bySku.set(s.skuId, [...(bySku.get(s.skuId) ?? []), s]);
  }
  const terms = new Map<string, SkuTerms>();
  for (const [skuId, subs] of bySku) {
    const trials = subs.filter((s) => s.isTrial);
    const paid = subs.filter((s) => !s.isTrial);
    const dated = (paid.length > 0 ? paid : trials).flatMap((s) => {
      const date = lifecycleDate(s.nextLifecycleDateTime);
      return date ? [{ date, seats: s.totalLicenses }] : [];
    });
    const nextLifecycleAt = dated.reduce<Date | null>(
      (min, { date }) => (!min || date < min ? date : min),
      null,
    );
    const day = nextLifecycleAt?.toISOString().slice(0, 10);
    // Each subscription can have its own renewal date. Only seats whose
    // paid term ends on the earliest UTC day can be cut at that renewal.
    const renewingSeats =
      day && paid.length
        ? dated.reduce(
            (count, { date, seats }) =>
              date.toISOString().slice(0, 10) === day ? count + seats : count,
            0,
          )
        : null;
    terms.set(skuId, {
      trialUnits: trials.reduce((sum, s) => sum + s.totalLicenses, 0),
      nextLifecycleAt,
      renewingSeats,
    });
  }
  return terms;
};
