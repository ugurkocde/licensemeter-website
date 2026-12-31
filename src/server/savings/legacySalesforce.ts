import { and, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";
import type { Tx } from "~/server/connectorPurge";
import { findings, saasSeats, tenantUsers } from "~/server/db/schema";
import { savingsSubjectKey } from "~/server/retention";
import {
  findingEmail,
  findingProducts,
  normalizedEmail,
  normalizedProduct,
} from "./resolution";
import { salesforceInventory, type SalesforceAliases } from "./salesforce";

/**
 * Before either source is replaced, recover any missing alias evidence from
 * the last saved snapshots. Return pseudonymous ownership even for healthy
 * seats that have never had a finding. Call inside the workspace source lock.
 * These writes never count as a new observation or release.
 */
export async function recoverSalesforceAliases(
  tx: Tx,
  tenantId: string,
  now: Date,
): Promise<SalesforceAliases | undefined> {
  const legacy = await tx.query.findings.findMany({
    where: and(
      eq(findings.tenantId, tenantId),
      inArray(findings.status, ["open", "acknowledged"]),
      inArray(findings.rule, ["saas_inactive", "saas_disabled_in_entra"]),
      isNotNull(findings.graphUserId),
      lte(findings.lastSeenAt, now),
      sql`${findings.detail}->>'provider' = 'salesforce'`,
      sql`not (${findings.detail} ? 'personProductSeats' and ${findings.detail} ? 'personSeatKeys')`,
    ),
    columns: {
      id: true,
      rule: true,
      graphUserId: true,
      detail: true,
      lastSeenAt: true,
    },
  });
  const seats = await tx.query.saasSeats.findMany({
    where: and(
      eq(saasSeats.tenantId, tenantId),
      eq(saasSeats.provider, "salesforce"),
      eq(saasSeats.status, "active"),
    ),
    columns: { email: true, status: true, products: true, syncedAt: true },
  });
  if (!seats.length) return;
  // Resolve ownership against all directory claims, including users who
  // have no finding of their own. UPN precedence must match a normal sync.
  const users = await tx.query.tenantUsers.findMany({
    where: eq(tenantUsers.tenantId, tenantId),
    columns: {
      graphId: true,
      upn: true,
      mailAliases: true,
      accountEnabled: true,
      displayName: true,
      syncedAt: true,
    },
  });
  const inventory = salesforceInventory(tenantId, {
    users,
    saas: new Map([["salesforce", seats]]),
  });
  const snapshots = new Map(users.map((row) => [row.graphId, row.syncedAt]));
  const byEmail = new Map(
    seats.map((row) => [normalizedEmail(row.email), row]),
  );
  for (const finding of legacy) {
    const email = findingEmail(finding);
    if (!email || !finding.graphUserId) continue;
    const stored = byEmail.get(email);
    if (!stored) continue;
    const owner = savingsSubjectKey(tenantId, "directory", finding.graphUserId);
    const keys = inventory.byPerson.get(owner);
    if (
      !keys ||
      keys.size < 2 ||
      !keys.has(savingsSubjectKey(tenantId, "salesforce", email))
    )
      continue;
    // A failed prior run could have committed newer inventory without
    // reconciling its findings. Never infer an earlier balance from it.
    const directoryAt = snapshots.get(finding.graphUserId);
    if (!directoryAt || directoryAt > finding.lastSeenAt) continue;
    const complete = [...keys].every((key) => {
      const address = inventory.addresses.get(key);
      const row = address && byEmail.get(address);
      // A directory alias with no seat can still receive a transfer.
      return !row || row.syncedAt <= finding.lastSeenAt;
    });
    if (!complete) continue;
    const products = stored.products.map(normalizedProduct).sort();
    const flagged = findingProducts(finding).map(normalizedProduct).sort();
    if (
      products.length !== flagged.length ||
      products.some((name, i) => name !== flagged[i])
    )
      continue;
    await tx
      .update(findings)
      .set({ detail: inventory.detailOf(finding) })
      .where(
        and(
          eq(findings.tenantId, tenantId),
          eq(findings.id, finding.id),
          inArray(findings.status, ["open", "acknowledged"]),
        ),
      );
  }
  const byPerson = new Map<string, ReadonlySet<string>>();
  for (const key of inventory.live.keys()) {
    const owner = inventory.owners.get(key);
    if (!owner || byPerson.has(owner)) continue;
    const keys = inventory.byPerson.get(owner);
    if (keys) byPerson.set(owner, keys);
  }
  // Salesforce can be connected before the first directory sync. Keep the
  // healthy logins too, even when none of them has a known directory owner.
  return { byPerson, live: inventory.live };
}
