import { CONNECTORS, CONNECTOR_LABELS } from "~/lib/connectors";
import type {
  AdobeUser,
  SaasProvider,
  SaasSeat,
  WasteRuleId,
} from "~/server/types";
import { skuDefaultPriceCents } from "~/server/graph/skuCatalog";
import { billedSeatsOf, isShelfwareExempt, type WasteSku } from "./engine";

export type SeatSource = "microsoft" | "adobe" | SaasProvider;

export const billsPerSeat = (provider: SaasProvider) =>
  !CONNECTORS.find((connector) => connector.provider === provider)?.unpriced;

export const vendorLabel = (source: SeatSource) =>
  source === "microsoft"
    ? "Microsoft"
    : source === "adobe"
      ? "Adobe"
      : CONNECTOR_LABELS[source];

/** Salesforce returns one license per active account. After merging accounts
 * by email, repeated names count seats. Other vendors list memberships. */
export function productQuantities(
  source: SeatSource,
  products: readonly string[],
) {
  const counts = new Map<string, number>();
  for (const product of products) {
    const previous = source === "salesforce" ? (counts.get(product) ?? 0) : 0;
    counts.set(product, previous + 1);
  }
  return counts;
}

export const findingSource = (finding: {
  rule: WasteRuleId;
  detail: Record<string, unknown>;
}): SeatSource => {
  if (finding.rule.startsWith("adobe_")) return "adobe";
  if (finding.rule.startsWith("saas_")) {
    const provider = CONNECTORS.find(
      ({ provider }) => provider === finding.detail.provider,
    )?.provider;
    if (provider) return provider;
  }
  return "microsoft";
};

type Price = {
  skuId: string;
  monthlyPriceCents: number;
  source?: "custom" | "default";
};
type Inventory = {
  skus: readonly WasteSku[];
  adobe: readonly Pick<AdobeUser, "products" | "status">[];
  saas: ReadonlyMap<
    SaasProvider,
    readonly Pick<SaasSeat, "products" | "status">[]
  >;
};

/** Where a provider only exposes active entitlements, those are its purchased-seat baseline. */
export function licenseSpend(
  { skus, adobe, saas }: Inventory,
  prices: readonly Price[],
) {
  const bySku = new Map(prices.map((price) => [price.skuId, price]));
  const seats = new Map<
    string,
    { count: number; vendor: SeatSource; name: string }
  >();
  const add = (
    key: string,
    count: number,
    vendor: SeatSource,
    name: string,
  ) => {
    if (count > 0)
      seats.set(key, {
        count: count + (seats.get(key)?.count ?? 0),
        vendor,
        name,
      });
  };
  for (const sku of skus) {
    if (!isShelfwareExempt(sku.skuPartNumber, sku.skuId)) {
      add(sku.skuId, billedSeatsOf(sku), "microsoft", sku.skuPartNumber);
    }
  }
  const addProducts = (vendor: SeatSource, rows: Inventory["adobe"]) => {
    for (const row of rows) {
      if (row.status !== "active") continue;
      for (const [product, quantity] of productQuantities(vendor, row.products))
        add(`${vendor}:${product}`, quantity, vendor, product);
    }
  };
  addProducts("adobe", adobe);
  for (const [provider, rows] of saas) {
    if (billsPerSeat(provider)) addProducts(provider, rows);
  }
  const rows = [...seats].map(([skuId, { count, vendor, name }]) => {
    const price = bySku.get(skuId);
    const priceCents = Math.max(0, price?.monthlyPriceCents ?? 0);
    return {
      skuId,
      vendor,
      name,
      seats: count,
      priceCents,
      source: price?.source,
      cents: count * priceCents,
    };
  });
  return { rows, totalCents: rows.reduce((sum, row) => sum + row.cents, 0) };
}

/** Weight each purchased seat by its list price, independently of negotiated prices. */
export function priceConfidence(
  spend: ReturnType<typeof licenseSpend>,
  currencyRatePpm = 1_000_000,
) {
  const rows = spend.rows.map((row) => ({
    ...row,
    listCents:
      skuDefaultPriceCents(row.skuId, currencyRatePpm) ||
      (row.source === "default" ? row.priceCents : 0),
  }));
  const listed = rows.filter((row) => row.listCents > 0);
  const listedSeats = listed.reduce((sum, row) => sum + row.seats, 0);
  // Use the inventory's average list price where there is no catalog value.
  // With no list prices available, every seat gets equal weight.
  const fallback = listedSeats
    ? listed.reduce((sum, row) => sum + row.seats * row.listCents, 0) /
      listedSeats
    : 1;
  let custom = 0;
  let estimated = 0;
  let unpriced = 0;
  for (const row of rows) {
    const weight = row.seats * (row.listCents || fallback);
    if (row.priceCents <= 0) unpriced += weight;
    else if (row.source === "custom") custom += weight;
    else estimated += weight;
  }
  const total = custom + estimated + unpriced;
  const customPercent = total ? Math.round((custom * 100) / total) : 0;
  const pricedPercent = total
    ? Math.round(((custom + estimated) * 100) / total)
    : 0;
  return {
    customPercent,
    estimatePercent: pricedPercent - customPercent,
    unpricedPercent: total ? 100 - pricedPercent : 0,
  };
}

export function groupSaasSeats<T extends { provider: SaasProvider }>(
  rows: readonly T[],
) {
  const groups = new Map<SaasProvider, T[]>();
  for (const row of rows) {
    const group = groups.get(row.provider) ?? [];
    group.push(row);
    groups.set(row.provider, group);
  }
  return groups;
}

/** Stored analyses can predate the purchased-seat accounting rules. */
export const comparableWaste = (wasteCents: number, spendCents: number) =>
  Math.min(wasteCents, spendCents);
