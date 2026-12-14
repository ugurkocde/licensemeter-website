import { createHash } from "node:crypto";

import { and, eq, lt, or, sql } from "drizzle-orm";

import { RETENTION_DAYS, retentionMs } from "~/lib/retention";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { emailBlocks, emailDeliveries } from "~/server/db/schema";
import type { EmailJob } from "~/server/emailPeriods";

/**
 * Delivery ledger for the scheduled emails and the leak alerts. Every send is
 * claimed first:
 * one row per (tenant, job, period, recipient), guarded by a unique index, so
 * two overlapping runs can never both win the same recipient and a repeated
 * run only reaches people who have not received this period's email yet.
 */

/** A failed delivery is retried by later runs until it has failed this often. */
export const MAX_ATTEMPTS = 3;
/** A claim this old belongs to a run that crashed or was cut off mid-send. */
export const STALE_CLAIM_MS = 15 * 60 * 1000;
/** Ledger rows older than this are deleted by the monthly report run. */
export const LEDGER_RETENTION_MS = retentionMs(RETENTION_DAYS.emailDeliveries);

/**
 * Everything the ledger records. A leak alert has no period: its key is the
 * alert's ISO timestamp, so two alerts on one day are two deliveries. A
 * renewal reminder is keyed by renewal and threshold (see renewals/alerts).
 * The executive report to finance is keyed by month, like the report.
 */
export type LedgerJob =
  EmailJob | "leak" | "renewal" | "exec_report" | "trial" | "savings_report";

export type DeliveryKey = {
  tenantId: string;
  job: LedgerJob;
  periodKey: string;
  /** Any casing; the ledger stores and compares the lowercased address. */
  recipient: string;
};

export type ClaimResult =
  | { won: true; id: string }
  /** Lost: the status of the row that blocks this claim. */
  | { won: false; status: "sent" | "claimed" | "failed" };

const normalize = (recipient: string): string => recipient.trim().toLowerCase();

/**
 * Try to become the one sender for this delivery. Wins when no row exists,
 * when the previous attempt failed fewer than MAX_ATTEMPTS times, or when a
 * previous claim went stale. A sent row is never claimed again. The whole
 * decision is a single INSERT ... ON CONFLICT DO UPDATE ... WHERE statement,
 * so concurrent runs are serialized by the unique index.
 */
export const claimDelivery = async (
  key: DeliveryKey,
  now: Date = new Date(),
): Promise<ClaimResult> => {
  const recipient = normalize(key.recipient);
  const staleBefore = new Date(now.getTime() - STALE_CLAIM_MS);
  const [won] = await withTenant(db, key.tenantId, (session) =>
    session
      .insert(emailDeliveries)
      .values({
        tenantId: key.tenantId,
        job: key.job,
        periodKey: key.periodKey,
        recipient,
        status: "claimed",
        claimedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          emailDeliveries.tenantId,
          emailDeliveries.job,
          emailDeliveries.periodKey,
          emailDeliveries.recipient,
        ],
        set: { status: "claimed", claimedAt: now, error: null },
        setWhere: or(
          and(
            eq(emailDeliveries.status, "failed"),
            lt(emailDeliveries.attempts, MAX_ATTEMPTS),
          ),
          and(
            eq(emailDeliveries.status, "claimed"),
            lt(emailDeliveries.claimedAt, staleBefore),
          ),
        ),
      })
      .returning({ id: emailDeliveries.id }),
  );
  if (won) return { won: true, id: won.id };

  const blocking = await withTenant(db, key.tenantId, (session) =>
    session.query.emailDeliveries.findFirst({
      where: and(
        eq(emailDeliveries.tenantId, key.tenantId),
        eq(emailDeliveries.job, key.job),
        eq(emailDeliveries.periodKey, key.periodKey),
        eq(emailDeliveries.recipient, recipient),
      ),
      columns: { status: true },
    }),
  );
  // The row can only be missing if the tenant was deleted in between; report
  // it as held so the caller sends nothing.
  return { won: false, status: blocking?.status ?? "claimed" };
};

/**
 * The claimed delivery went out. The provider id is what delivery webhooks
 * refer to later; a webhook that got here first has already stored it.
 */
export const completeDelivery = async (
  tenantId: string,
  id: string,
  providerId?: string,
  now: Date = new Date(),
): Promise<void> => {
  await withTenant(db, tenantId, (session) =>
    session
      .update(emailDeliveries)
      .set({
        status: "sent",
        sentAt: now,
        error: null,
        ...(providerId ? { providerId } : {}),
      })
      .where(eq(emailDeliveries.id, id)),
  );
};

/** Keep the stored reason short and free of addresses or response bodies. */
const shortError = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err))
    .replace(/[^\s@]+@[^\s@]+/g, "[address]")
    .slice(0, 200);

/** The claimed delivery failed; later runs may retry it up to MAX_ATTEMPTS. */
export const failDelivery = async (
  tenantId: string,
  id: string,
  err: unknown,
): Promise<void> => {
  await withTenant(db, tenantId, (session) =>
    session
      .update(emailDeliveries)
      .set({
        status: "failed",
        attempts: sql`${emailDeliveries.attempts} + 1`,
        error: shortError(err),
      })
      .where(eq(emailDeliveries.id, id)),
  );
};

/** True when the provider reported a permanent failure for this address. */
export const isBlocked = async (
  tenantId: string,
  recipient: string,
): Promise<boolean> => {
  const [block] = await withTenant(db, tenantId, (session) =>
    session
      .select({ email: emailBlocks.email })
      .from(emailBlocks)
      .where(
        and(
          eq(emailBlocks.tenantId, tenantId),
          eq(emailBlocks.email, normalize(recipient)),
        ),
      )
      .limit(1),
  );
  return Boolean(block);
};

/**
 * Deterministic provider-side idempotency key for one delivery: the second
 * layer behind the ledger, for a run that crashed after the provider accepted
 * the email but before the row was marked sent.
 */
export const deliveryIdempotencyKey = (key: DeliveryKey): string =>
  `licensemeter-${key.job}-${createHash("sha256")
    .update(
      [key.tenantId, key.job, key.periodKey, normalize(key.recipient)].join(
        "\n",
      ),
    )
    .digest("hex")}`;

/** Housekeeping: drop rows past the retention window. Returns the row count. */
// System scope: prune expired delivery records across workspaces.
export const pruneDeliveries = async (
  now: Date = new Date(),
): Promise<number> => {
  const deleted = await db
    .delete(emailDeliveries)
    .where(
      lt(
        emailDeliveries.createdAt,
        new Date(now.getTime() - LEDGER_RETENTION_MS),
      ),
    )
    .returning({ id: emailDeliveries.id });
  return deleted.length;
};
