import {
  isSalesforceRemoval,
  reconcileSalesforce,
  salesforceInventory,
} from "./salesforce";
import type { savingsLedger } from "~/server/db/schema";
import type { SaasSeat } from "~/server/types";
import { savingsSubjectKey, savingsSubjectVersion } from "~/server/retention";
import {
  billedSeatsOf,
  idleSeatsOf,
  paidSeatsOf,
  type WasteFinding,
  type WasteSku,
} from "~/server/waste/engine";
import {
  findingSource,
  vendorLabel,
  type SeatSource,
} from "~/server/waste/spend";
import {
  directoryAddresses,
  findingEmail,
  findingLicenses,
  findingProducts,
  normalizedEmail,
  normalizedProduct,
  type resolutionOf,
} from "./resolution";

type State = Parameters<typeof resolutionOf>[0];
type Entry = typeof savingsLedger.$inferInsert;
type ActiveEntry = typeof savingsLedger.$inferSelect;

export function savingsSubjects(
  tenantId: string,
  state?: State,
  inventory?: ReturnType<typeof salesforceInventory>,
) {
  const users = new Map(state?.users.map((user) => [user.graphId, user]));
  return (
    finding: Pick<
      WasteFinding,
      "graphUserId" | "rule" | "detail" | "skuId" | "monthlyImpactCents"
    >,
  ) => {
    const source = findingSource(finding);
    const graphId = finding.graphUserId;
    const user = graphId ? users.get(graphId) : undefined;
    const email = findingEmail(finding);
    const keys = new Set<string>();
    const owner =
      source === "salesforce" ? inventory?.ownerOf(finding) : undefined;
    if (owner) keys.add(owner);
    else if (graphId)
      keys.add(savingsSubjectKey(tenantId, "directory", graphId));
    if (source !== "microsoft") {
      if (email) keys.add(savingsSubjectKey(tenantId, source, email));
      if (user && source !== "salesforce") {
        for (const address of directoryAddresses(user))
          keys.add(savingsSubjectKey(tenantId, source, address));
      }
      if (owner)
        for (const key of inventory?.byPerson.get(owner) ?? []) keys.add(key);
    }
    return keys;
  };
}

const subjectProduct = (
  vendor: string,
  product: string | null,
  subject: string,
) => JSON.stringify([vendor, product, subject]);

export function reconcileSavings(
  active: ActiveEntry[],
  candidates: Entry[],
  opened: WasteFinding[],
  reopened: Set<string>,
  state: State | undefined,
  subjects: ReturnType<typeof savingsSubjects>,
  tenantId: string,
  now: Date,
  inventory = salesforceInventory(tenantId, state, [], active),
) {
  const priorSalesforce: ActiveEntry[] = [];
  const freshSalesforce: Entry[] = [];
  const returnedRemovals = new Set<string>();
  const affectedSubjects = new Set<string>();
  const microsoft = vendorLabel("microsoft");
  const verifiedVendors = new Set(
    [...(state?.verifiedSources ?? [])].map(vendorLabel),
  );
  for (const finding of opened) {
    const vendor = vendorLabel(findingSource(finding));
    if (state && vendor !== microsoft && !verifiedVendors.has(vendor)) continue;
    const products =
      vendor === microsoft
        ? finding.rule === "right_size"
          ? finding.skuId
            ? [finding.skuId]
            : []
          : [...findingLicenses(finding).keys()]
        : [null, ...findingProducts(finding).map(normalizedProduct)];
    for (const subject of subjects(finding))
      for (const product of products)
        affectedSubjects.add(subjectProduct(vendor, product, subject));
  }

  const tracked = new Map<string, Set<string>>();
  for (const entry of active) {
    if (!entry.subjectKey || isSalesforceRemoval(entry)) continue;
    const keys = tracked.get(entry.vendor) ?? new Set<string>();
    for (const key of entry.subjectKey.split(",")) keys.add(key);
    tracked.set(entry.vendor, keys);
  }
  // A returned seat consumes the credit even when the member is healthy
  // and therefore never triggers a new finding.
  const trackedMicrosoft = tracked.get(microsoft);
  if (trackedMicrosoft && state?.verifiedSources?.has("microsoft")) {
    for (const user of state.users) {
      const subject = savingsSubjectKey(tenantId, "directory", user.graphId);
      if (!trackedMicrosoft.has(subject)) continue;
      for (const license of user.licenses)
        affectedSubjects.add(subjectProduct(microsoft, license.skuId, subject));
    }
  }
  const checkConnector = (
    source: Exclude<SeatSource, "microsoft">,
    rows: readonly Pick<SaasSeat, "email" | "products" | "status">[],
  ) => {
    const vendor = vendorLabel(source);
    const trackedVendor = tracked.get(vendor);
    if (!trackedVendor || !state?.verifiedSources?.has(source)) return;
    const productsByAddress = new Map<string, Set<string>>();
    const mark = (
      scope: string,
      identity: string,
      products: ReadonlySet<string>,
    ) => {
      const key = savingsSubjectKey(tenantId, scope, identity);
      if (!trackedVendor.has(key)) return;
      affectedSubjects.add(subjectProduct(vendor, null, key));
      for (const product of products)
        affectedSubjects.add(subjectProduct(vendor, product, key));
    };
    for (const row of rows) {
      if (row.status !== "active" || row.products.length === 0) continue;
      const address = normalizedEmail(row.email);
      const products = productsByAddress.get(address) ?? new Set<string>();
      for (const product of row.products)
        products.add(normalizedProduct(product));
      productsByAddress.set(address, products);
    }
    for (const [address, products] of productsByAddress)
      mark(source, address, products);
    for (const user of state.users) {
      for (const address of directoryAddresses(user)) {
        const products = productsByAddress.get(address);
        if (products) mark("directory", user.graphId, products);
      }
    }
  };
  if (state) {
    checkConnector("adobe", state.adobe);
    for (const [source, seats] of state.saas) checkConnector(source, seats);
  }

  const removedVendors = new Set(state?.removedSources?.map(vendorLabel));
  const seen = new Set<string>();
  const version = `${savingsSubjectVersion()}:`;
  const productOf = (entry: Entry) => entry.skuId ?? entry.product ?? null;
  const keysOf = (entry: Entry, product = productOf(entry)) =>
    entry.subjectKey
      ?.split(",")
      .map((key) => subjectProduct(entry.vendor, product, key)) ?? [];
  const reversed = new Set<string>();
  for (const entry of active) {
    const keys = keysOf(entry);
    // A rotated secret (or a pre-version key) makes live verification
    // impossible. End the credit while preserving the accrued history.
    const obsoleteKey =
      entry.subjectKey && !entry.subjectKey.startsWith(version);
    if (
      isSalesforceRemoval(entry) &&
      !obsoleteKey &&
      !removedVendors.has(entry.vendor)
    ) {
      priorSalesforce.push(entry);
      continue;
    }
    const reopenedSeat =
      productOf(entry) === null &&
      entry.findingId !== null &&
      reopened.has(entry.findingId) &&
      (!state ||
        entry.vendor === microsoft ||
        verifiedVendors.has(entry.vendor));
    const seatReturned =
      (entry.reason === "license_removed" ||
        entry.reason === "license_right_sized") &&
      (reopenedSeat || keys.some((key) => affectedSubjects.has(key)));
    if (seatReturned) returnedRemovals.add(entry.id);
    if (obsoleteKey || removedVendors.has(entry.vendor) || seatReturned) {
      reversed.add(entry.id);
    } else {
      for (const key of keys) seen.add(key);
    }
  }

  const additions = candidates.filter((entry) => {
    if (isSalesforceRemoval(entry)) {
      if (!keysOf(entry, null).some((key) => seen.has(key)))
        freshSalesforce.push(entry);
      return false;
    }
    const keys = keysOf(entry);
    if (
      keys.some((key) => seen.has(key) || affectedSubjects.has(key)) ||
      (entry.product && keysOf(entry, null).some((key) => seen.has(key)))
    )
      return false;
    for (const key of keys) seen.add(key);
    return true;
  });
  const salesforce = reconcileSalesforce(
    priorSalesforce,
    freshSalesforce,
    state?.verifiedSources,
    inventory,
    now,
  );
  for (const id of salesforce.reversed) reversed.add(id);
  const successors = salesforce.additions;
  const { subjectUpdates } = salesforce;
  if (state?.verifiedSources?.has("microsoft")) {
    const current = new Map(state.skus.map((sku) => [sku.skuId, sku]));
    const previous = new Map(
      state.previousSkus?.map((sku) => [sku.skuId, sku]),
    );
    const bySku = <T extends { skuId?: string | null; vendor: string }>(
      rows: T[],
    ) => {
      const groups = new Map<string, T[]>();
      for (const row of rows) {
        if (row.vendor !== microsoft || !row.skuId) continue;
        const group = groups.get(row.skuId) ?? [];
        group.push(row);
        groups.set(row.skuId, group);
      }
      return groups;
    };
    const existingBySku = bySku(active);
    const newBySku = bySku(additions);
    const discarded = new Set<Entry>();
    const prepaid = (sku?: WasteSku) => sku?.prepaidEnabled ?? 0;
    const paid = (sku?: WasteSku) => (sku ? paidSeatsOf(sku) : 0);
    const billed = (sku?: WasteSku) => (sku ? billedSeatsOf(sku) : 0);

    for (const skuId of new Set([
      ...existingBySku.keys(),
      ...newBySku.keys(),
    ])) {
      const sku = current.get(skuId);
      const old = previous.get(skuId);
      const prior = existingBySku.get(skuId) ?? [];
      const fresh = newBySku.get(skuId) ?? [];
      const purchase = fresh.find((entry) => entry.reason === "seats_reduced");
      const removals = fresh.filter(
        (entry) =>
          entry.reason === "license_removed" ||
          entry.reason === "license_right_sized",
      );
      const paidDrop = Math.max(
        0,
        Math.min(
          prepaid(old) - prepaid(sku),
          paid(old) - paid(sku),
          billed(old) - billed(sku),
        ),
      );
      const drop = state.previousSkus ? paidDrop : (purchase?.seats ?? 0);
      const increase = state.previousSkus
        ? Math.max(0, billed(sku) - billed(old))
        : 0;
      const release = old
        ? Math.max(0, old.consumedUnits - (sku?.consumedUnits ?? 0))
        : 0;
      const assignedGrowth = old
        ? (sku?.consumedUnits ?? 0) - old.consumedUnits
        : 0;
      const alreadyReturned = prior.reduce(
        (seats, entry) =>
          seats + (returnedRemovals.has(entry.id) ? entry.seats : 0),
        0,
      );
      let idle = sku ? idleSeatsOf(sku) : 0;
      // Net assignments beyond new paid seats consume existing capacity.
      // A matched return already reversed its own credit above.
      let remainingDrop = drop;
      let replacedRemovals =
        drop + Math.max(0, assignedGrowth - increase - alreadyReturned);
      let restocked = increase;
      let rightSizedCutSeats = 0;

      // Active credits cover two disjoint pools: net verified purchase reductions
      // and licenses freed into capacity that is still unassigned. A purchase cut
      // replaces old removal credits oldest first, even when shelfware stays open.
      // Replaced right-sized credits keep their delta monthlyCents as a
      // seats_reduced successor rather than stepping up to the full source price.
      for (const entry of prior) {
        if (reversed.has(entry.id)) continue;
        if (entry.reason === "seats_reduced") {
          if (restocked > 0) {
            reversed.add(entry.id);
            const remaining = entry.seats - restocked;
            if (remaining > 0) {
              // The successor retains the original realization date for the
              // ledger and starts accruing at the reversal timestamp.
              successors.push({
                tenantId: entry.tenantId,
                findingId: entry.findingId,
                rule: entry.rule,
                vendor: entry.vendor,
                skuId: entry.skuId,
                reason: entry.reason,
                currency: entry.currency,
                realizedAt: entry.realizedAt,
                createdAt: now,
                replacesEntryId: entry.id,
                seats: remaining,
                monthlyCents: Math.floor(
                  (entry.monthlyCents * remaining) / entry.seats,
                ),
              });
            }
            restocked -= Math.min(restocked, entry.seats);
          }
        } else if (replacedRemovals > 0 || entry.seats > idle) {
          reversed.add(entry.id);
          const dropReplaced = Math.min(remainingDrop, entry.seats);
          if (entry.reason === "license_right_sized" && dropReplaced > 0) {
            successors.push({
              tenantId: entry.tenantId,
              findingId: entry.findingId,
              rule: entry.rule,
              vendor: entry.vendor,
              skuId: entry.skuId,
              reason: "seats_reduced",
              currency: entry.currency,
              realizedAt: entry.realizedAt,
              createdAt: now,
              replacesEntryId: entry.id,
              subjectKey: null,
              seats: dropReplaced,
              monthlyCents: Math.floor(
                (entry.monthlyCents * dropReplaced) / entry.seats,
              ),
            });
            rightSizedCutSeats += dropReplaced;
          }
          remainingDrop -= dropReplaced;
          replacedRemovals = Math.max(0, replacedRemovals - entry.seats);
        } else {
          idle -= entry.seats;
        }
      }

      let cutBudget = Math.max(0, drop - rightSizedCutSeats);
      let releaseBudget = release;
      const allocatedToCut = new Set<Entry>();

      // Reserve purchase-cut seats for fresh right-sizing removals before the
      // full-price purchase base uses them so right-sizing seats are always
      // credited at their source-to-target delta, never stepped up to full price.
      for (const removal of removals) {
        if (removal.reason !== "license_right_sized") continue;
        if (cutBudget >= removal.seats && releaseBudget >= removal.seats) {
          removal.reason = "seats_reduced";
          removal.subjectKey = null;
          allocatedToCut.add(removal);
          cutBudget -= removal.seats;
          releaseBudget -= removal.seats;
        }
      }

      const base = Math.min(purchase?.seats ?? 0, cutBudget);
      cutBudget -= base;

      let usedMergedIntoPurchase = 0;
      for (const removal of removals) {
        if (allocatedToCut.has(removal)) continue;
        if (cutBudget >= removal.seats && releaseBudget >= removal.seats) {
          allocatedToCut.add(removal);
          cutBudget -= removal.seats;
          releaseBudget -= removal.seats;
          if (purchase && removal.reason !== "license_right_sized") {
            discarded.add(removal);
            usedMergedIntoPurchase += removal.seats;
          } else {
            removal.reason = "seats_reduced";
            removal.subjectKey = null;
          }
        }
      }

      let freed = Math.min(idle, releaseBudget);
      for (const removal of removals) {
        if (allocatedToCut.has(removal)) continue;
        if (freed < removal.seats) discarded.add(removal);
        else freed -= removal.seats;
      }
      if (purchase) {
        const unitPrice = purchase.monthlyCents / purchase.seats;
        purchase.seats = base + usedMergedIntoPurchase;
        purchase.monthlyCents = purchase.seats * unitPrice;
        if (purchase.seats === 0) discarded.add(purchase);
      }
    }
    return {
      reversed,
      subjectUpdates,
      additions: additions
        .filter((entry) => !discarded.has(entry))
        .concat(successors),
    };
  }
  return { reversed, subjectUpdates, additions: additions.concat(successors) };
}
