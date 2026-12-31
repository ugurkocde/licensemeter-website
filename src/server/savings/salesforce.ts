import type { savingsLedger } from "~/server/db/schema";
import { savingsSubjectKey, savingsSubjectVersion } from "~/server/retention";
import { directoryIdentitiesOf, type DirectoryRow } from "~/server/sync/join";
import type { SaasProvider, SaasSeat } from "~/server/types";
import type { WasteFinding } from "~/server/waste/engine";
import {
  findingSource,
  productQuantities,
  vendorLabel,
  type SeatSource,
} from "~/server/waste/spend";
import {
  findingEmail,
  findingProducts,
  priorSalesforceSeats,
  normalizedEmail,
  normalizedProduct,
} from "./resolution";

type Entry = typeof savingsLedger.$inferInsert;
type ActiveEntry = typeof savingsLedger.$inferSelect;
type Products = ReadonlyMap<string, number>;
export type SalesforceAliases = {
  byPerson: ReadonlyMap<string, ReadonlySet<string>>;
  live: ReadonlyMap<string, Products>;
};
type State = {
  users: readonly DirectoryRow[];
  previousSalesforceAliases?: SalesforceAliases;
  saas: ReadonlyMap<
    SaasProvider,
    readonly Pick<SaasSeat, "email" | "status" | "products">[]
  >;
};

const salesforce = vendorLabel("salesforce");
export const isSalesforceRemoval = (entry: Entry) =>
  entry.vendor === salesforce &&
  !!entry.product &&
  !!entry.subjectKey &&
  entry.reason === "license_removed";

// Positions follow the pseudonymous identity keys. Legacy full removals start
// at zero. The first active position is the last verified quantity still held.
const identitiesOf = (entry: Entry) =>
  entry.subjectKey!.split("#", 1)[0]!.split(",");
const positionOf = (entry: Entry) =>
  Number(entry.subjectKey!.split("#")[1] ?? 0);

type SalesforceFinding = Pick<WasteFinding, "graphUserId" | "rule" | "detail">;

function balancesFor(
  keys: ReadonlySet<string>,
  seats: ReadonlyMap<string, Products>,
) {
  const totals = new Map<string, number>();
  for (const key of keys)
    for (const [product, n] of seats.get(key) ?? [])
      totals.set(product, (totals.get(product) ?? 0) + n);
  return totals;
}

// Compare both snapshots under the same ownership. A transferred login
// carries its existing balance with it, even when it had no finding.
// Credits stay with their original person unless the login itself was
// re-created under a new directory ID.
function previousBalances(
  groups: ReadonlyMap<string, SalesforceFinding[]>,
  snapshot: SalesforceAliases | undefined,
  credits: readonly ActiveEntry[],
  inbox: (email: string) => string,
  currentSubject: (key: string) => string,
) {
  const before = new Map<string, Map<string, number>>();
  const previousByLogin = new Map(snapshot?.live);
  const unlinked = new Set(previousByLogin.keys());
  const transfers = new Map<string, { from: string; seats: Products }>();
  for (const [subject, group] of groups) {
    before.set(subject, priorSalesforceSeats(group));
    for (const finding of group) {
      const email = findingEmail(finding);
      if (!email) continue;
      const key = inbox(email);
      unlinked.delete(key);
      const seats = productQuantities(
        "salesforce",
        findingProducts(finding).map(normalizedProduct),
      );
      previousByLogin.set(key, seats);
      if (currentSubject(subject) !== currentSubject(key))
        transfers.set(key, { from: subject, seats });
    }
  }
  if (snapshot) {
    for (const [owner, keys] of snapshot.byPerson) {
      if (!before.has(owner))
        before.set(owner, balancesFor(keys, snapshot.live));
      for (const key of keys) {
        unlinked.delete(key);
        const seats = snapshot.live.get(key);
        if (
          seats &&
          currentSubject(owner) !== currentSubject(key) &&
          !transfers.has(key)
        )
          transfers.set(key, { from: owner, seats });
      }
    }
  }

  // An outstanding credit's first position is the last verified balance.
  // It takes precedence over findings refreshed from cached inventory.
  const positions = new Map<string, Map<string, number>>();
  for (const entry of credits) {
    if (!isSalesforceRemoval(entry)) continue;
    const [subject, ...logins] = identitiesOf(entry) as [string, ...string[]];
    unlinked.delete(subject);
    for (const key of logins) unlinked.delete(key);
    const products = positions.get(subject) ?? new Map<string, number>();
    const product = entry.product!;
    products.set(
      product,
      Math.min(products.get(product) ?? Infinity, positionOf(entry)),
    );
    positions.set(subject, products);
  }
  for (const [subject, products] of positions) {
    const totals = before.get(subject) ?? new Map<string, number>();
    for (const [product, n] of products) totals.set(product, n);
    before.set(subject, totals);
  }
  // A healthy login without a directory or a finding has its own previous
  // balance. Count it once when Microsoft first links it to a credited login.
  for (const key of unlinked)
    before.set(key, new Map(previousByLogin.get(key)));

  const regrouped = new Map<string, Map<string, number>>();
  const add = (subject: string, product: string, n: number) => {
    const totals = regrouped.get(subject) ?? new Map<string, number>();
    totals.set(product, (totals.get(product) ?? 0) + n);
    regrouped.set(subject, totals);
  };
  for (const [key, { from, seats }] of transfers) {
    const totals = before.get(from)!;
    for (const [product, n] of seats) {
      const held = totals.get(product) ?? 0;
      const moved = Math.min(held, n);
      totals.set(product, held - moved);
      add(currentSubject(key), product, moved);
    }
  }
  for (const [subject, products] of before)
    for (const [product, n] of products)
      add(currentSubject(subject), product, n);
  return { priorHoldings: regrouped, previousByLogin };
}

// Keep the evidence for both healthy and flagged logins. Directory aliases
// can receive a seat later, even after the user leaves the directory.
export function salesforceInventory(
  tenantId: string,
  state?: State,
  prior: readonly SalesforceFinding[] = [],
  credits: readonly ActiveEntry[] = [],
) {
  const addresses = new Map<string, string>();
  const owners = new Map<string, string>();
  const byPerson = new Map<string, Set<string>>();
  const live = new Map<string, Map<string, number>>();
  const priorGroups = new Map<string, SalesforceFinding[]>();
  const version =
    prior.length || credits.length ? `${savingsSubjectVersion()}:` : "";
  const validKey = (key: unknown): key is string =>
    !!version && typeof key === "string" && key.startsWith(version);
  const inbox = (email: string) =>
    savingsSubjectKey(tenantId, "salesforce", email);
  const person = (graphId: string) =>
    savingsSubjectKey(tenantId, "directory", graphId);
  const priorOwner = (finding: SalesforceFinding) => {
    if (finding.graphUserId) return person(finding.graphUserId);
    const key = finding.detail.personSeatOwner;
    return validKey(key) ? key : undefined;
  };
  const replacements = new Map<string, string>();
  const creditOwners = new Map<Entry, string>();
  const directoryOwners = new Set<string>();
  const currentSubject = (key: string) =>
    replacements.get(key) ?? owners.get(key) ?? key;
  const ownerOf = (finding: SalesforceFinding) => {
    const email = findingEmail(finding);
    const current = email ? owners.get(inbox(email)) : undefined;
    return current ?? priorOwner(finding);
  };
  const link = (owner: string, key: string) => {
    owners.set(key, owner);
    const keys = byPerson.get(owner) ?? new Set<string>();
    keys.add(key);
    byPerson.set(owner, keys);
  };
  const rows = state?.saas.get("salesforce");
  if (
    state &&
    (rows?.length || prior.length || credits.some(isSalesforceRemoval))
  ) {
    const directory = directoryIdentitiesOf(state.users);
    for (const seat of rows ?? []) {
      if (seat.status !== "active") continue;
      const email = normalizedEmail(seat.email);
      const key = inbox(email);
      addresses.set(key, email);
      const counts = live.get(key) ?? new Map<string, number>();
      for (const name of seat.products) {
        const product = normalizedProduct(name);
        counts.set(product, (counts.get(product) ?? 0) + 1);
      }
      live.set(key, counts);
    }
    // A current directory owner takes precedence over all historical claims.
    for (const user of directory) {
      const owner = person(user.graphId);
      directoryOwners.add(owner);
      link(owner, inbox(user.upn));
    }
    // CSV users and re-created Entra accounts can change directory ID.
    // A replacement must own the credited login and have a primary address
    // known to this credit. A manager inheriting only an alias stays separate.
    if (credits.some(isSalesforceRemoval)) {
      const primary = new Set(
        state.users.map((user) => inbox(normalizedEmail(user.upn))),
      );
      for (const credit of credits) {
        if (!isSalesforceRemoval(credit)) continue;
        const [owner, ...logins] = identitiesOf(credit);
        if (!owner || !logins.length || directoryOwners.has(owner)) continue;
        const replacement = owners.get(logins[0]!);
        if (
          !replacement ||
          !logins.some(
            (key) => primary.has(key) && owners.get(key) === replacement,
          )
        )
          continue;
        creditOwners.set(credit, replacement);
        replacements.set(owner, replacement);
      }
      // A replacement for one login cannot claim the other credits when
      // separate directory accounts appear on different syncs. Share the
      // successor only when the directory links every credited login to it.
      for (const credit of credits) {
        if (!isSalesforceRemoval(credit)) continue;
        const [owner, login] = identitiesOf(credit);
        if (owner && login && replacements.get(owner) !== owners.get(login))
          replacements.delete(owner);
      }
    }
    // Healthy seats have no prior finding. Their last directory snapshot
    // is the only link available when a departure first creates an orphan.
    for (const [owner, keys] of state.previousSalesforceAliases?.byPerson ?? [])
      for (const key of keys)
        if (!owners.has(key)) link(currentSubject(owner), key);
    for (const finding of prior) {
      const owner = priorOwner(finding);
      const email = findingEmail(finding);
      const subject = owner ?? (email && inbox(email));
      if (subject) {
        const group = priorGroups.get(subject) ?? [];
        group.push(finding);
        priorGroups.set(subject, group);
      }
      if (!owner) continue;
      const previous = finding.detail.personSeatKeys;
      const keys = Array.isArray(previous) ? previous.filter(validKey) : [];
      if (email) keys.push(inbox(email));
      for (const key of keys)
        if (!owners.has(key)) link(currentSubject(owner), key);
    }
    // When all seats were removed, the outstanding credit is the remaining
    // link. Save it on a returning orphan before the credit is reversed.
    for (const credit of credits) {
      if (!isSalesforceRemoval(credit)) continue;
      const [owner, ...keys] = identitiesOf(credit);
      if (!validKey(owner)) continue;
      for (const key of keys)
        if (validKey(key) && !owners.has(key)) link(currentSubject(owner), key);
    }
  }
  const { priorHoldings, previousByLogin } = previousBalances(
    priorGroups,
    state?.previousSalesforceAliases,
    credits,
    inbox,
    currentSubject,
  );
  const previousFor = (owner: string) => new Map(priorHoldings.get(owner));
  const detailOf = (finding: SalesforceFinding) => {
    if (findingSource(finding) !== "salesforce") return finding.detail;
    const email = findingEmail(finding);
    const owner = finding.graphUserId
      ? person(finding.graphUserId)
      : email && owners.get(inbox(email));
    if (!owner) return finding.detail;
    const keys = byPerson.get(owner);
    if (!keys) return finding.detail;
    return {
      ...finding.detail,
      ...(!finding.graphUserId && { personSeatOwner: owner }),
      personProductSeats: Object.fromEntries(balancesFor(keys, live)),
      personSeatKeys: [...keys].sort(),
    };
  };
  return {
    addresses,
    owners,
    byPerson,
    live,
    currentSubject,
    creditOwners,
    directoryOwners,
    detailOf,
    ownerOf,
    priorHoldings,
    previousFor,
    previousByLogin,
  };
}

type Group = {
  keys: Set<string>;
  prior: ActiveEntry[];
  fresh: Entry[];
};

// Within the verified increase, match seats to their original login first.
// Positional order breaks ties and covers returns under a different alias.
function matchReturns(
  entries: readonly ActiveEntry[],
  increase: number,
  person: string,
  product: string,
  inventory: ReturnType<typeof salesforceInventory>,
) {
  const matched = new Map<ActiveEntry, number>();
  const growth = new Map<string, number>();
  for (const entry of entries) {
    if (!increase) break;
    const [first, login = first!] = identitiesOf(entry);
    if (inventory.currentSubject(login) !== person) continue;
    const added =
      growth.get(login) ??
      Math.max(
        0,
        (inventory.live.get(login)?.get(product) ?? 0) -
          (inventory.previousByLogin.get(login)?.get(product) ?? 0),
      );
    const taken = Math.min(added, increase, entry.seats);
    growth.set(login, added - taken);
    matched.set(entry, taken);
    increase -= taken;
  }
  for (const entry of entries) {
    if (!increase) break;
    const reserved = matched.get(entry) ?? 0;
    const taken = Math.min(increase, entry.seats - reserved);
    matched.set(entry, reserved + taken);
    increase -= taken;
  }
  return matched;
}

/** A returned seat can match a current directory ID or a former inbox. */
export function reconcileSalesforce(
  prior: ActiveEntry[],
  fresh: Entry[],
  verifiedSources: ReadonlySet<SeatSource> | undefined,
  inventory: ReturnType<typeof salesforceInventory>,
  now: Date,
) {
  const reversed = new Set<string>();
  const additions: Entry[] = [];
  const subjectUpdates = new Map<string, string>();
  const result = { reversed, additions, subjectUpdates };
  const verified = verifiedSources?.has("salesforce");
  if (
    (!verified && !verifiedSources?.has("microsoft")) ||
    !(prior.length || fresh.length)
  )
    return result;

  // savingsSubjects puts the directory key first for a matched login.
  // An unmatched login has only its inbox. After offboarding, link that
  // inbox to the former ID, but never merge two IDs via a reassigned alias.
  const { owners, byPerson, live } = inventory;
  const former = new Map<string, string>();
  for (const entry of [...prior, ...fresh]) {
    const [person, ...inboxes] = identitiesOf(entry);
    for (const key of inboxes) if (!owners.has(key)) former.set(key, person!);
  }
  const groups = new Map<string, Map<string, Group>>();
  const groupOf = (entry: Entry) => {
    const product = entry.product!;
    const index = groups.get(product) ?? new Map<string, Group>();
    groups.set(product, index);
    const [first, ...inboxes] = identitiesOf(entry);
    const person =
      inventory.creditOwners.get(entry) ??
      inventory.currentSubject(former.get(first!) ?? first!);
    const group: Group = index.get(person) ?? {
      keys: new Set<string>(),
      prior: [],
      fresh: [],
    };
    for (const key of inboxes)
      if (!owners.has(key) || owners.get(key) === person) group.keys.add(key);
    if (!inboxes.length && first !== person) group.keys.add(first!);
    // A rename can happen between removal and return, with no paid seat
    // left at either address. Keep the link while the credit is active.
    for (const key of byPerson.get(person) ?? []) group.keys.add(key);
    index.set(person, group);
    return group;
  };
  for (const entry of prior) groupOf(entry).prior.push(entry);
  for (const entry of fresh) groupOf(entry).fresh.push(entry);

  for (const [product, index] of groups) {
    for (const [person, group] of index) {
      group.prior.sort((a, b) => positionOf(a) - positionOf(b));
      const previous = inventory.priorHoldings.get(person)?.get(product) ?? 0;
      // A fresh directory can add identities during a Salesforce outage.
      // Preserve the verified balance until Salesforce itself refreshes.
      let held = previous;
      if (verified) {
        held = live.get(person)?.get(product) ?? 0;
        for (const key of group.keys) {
          const owner = owners.get(key) ?? former.get(key);
          if (!owner || owner === person)
            held += live.get(key)?.get(product) ?? 0;
        }
      }
      const keys = [...group.keys].sort();
      let position = held;
      const allocate = (entry: Entry, seats: number) => {
        // Keep the credited login first. After departure the primary address
        // can reappear before its alias. While both owners are present, the
        // filtered keys already exclude addresses that changed hands.
        const [first, login = first!, ...history] = identitiesOf(entry);
        const retained =
          first === person && !inventory.directoryOwners.has(person)
            ? history
            : [];
        const identity = [
          ...new Set([person, login, ...keys, ...retained]),
        ].join(",");
        const key = position ? `${identity}#${position}` : identity;
        position += seats;
        return key;
      };
      const returned = matchReturns(
        group.prior,
        Math.max(0, held - previous),
        person,
        product,
        inventory,
      );
      let budget = !verified
        ? 0
        : group.prior.length
          ? Math.max(0, previous - held)
          : Infinity;

      // Resolution already capped the drop by the flagged quantities. Start
      // at actual holdings so unflagged losses never occupy a credit position.
      for (const entry of group.fresh) {
        const seats = Math.min(budget, entry.seats);
        if (!seats) continue;
        budget -= seats;
        additions.push({
          ...entry,
          seats,
          subjectKey: allocate(entry, seats),
          monthlyCents: Math.floor((entry.monthlyCents * seats) / entry.seats),
        });
      }
      for (const entry of group.prior) {
        const taken = returned.get(entry) ?? 0;
        if (taken) reversed.add(entry.id);
        const seats = entry.seats - taken;
        if (!seats) continue;
        const subjectKey = allocate(entry, seats);
        if (taken) {
          // A partial return keeps the original price and realization date.
          additions.push({
            ...entry,
            id: undefined,
            seats,
            subjectKey,
            monthlyCents: Math.floor(
              (entry.monthlyCents * seats) / entry.seats,
            ),
            createdAt: now,
            replacesEntryId: entry.id,
          });
        } else if (subjectKey !== entry.subjectKey) {
          // A healthy alias may have disappeared on a later sync. Adjust
          // only matching metadata, leaving the financial record intact.
          subjectUpdates.set(entry.id, subjectKey);
        }
      }
    }
  }
  return result;
}
