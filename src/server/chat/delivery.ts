import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";

import { decryptSecret } from "~/server/crypto";
import { secretAad } from "~/server/cryptoCore";
import { db } from "~/server/db";
import { retryRead } from "~/server/db/retry";
import { chatDeliveries, chatIntegrations, tenants } from "~/server/db/schema";
import { withSystemScope, withTenant } from "~/server/db/tenant";
import { hasFeature } from "~/server/entitlement";
import { loadEntitlement } from "~/server/entitlementStore";
import { notifyOps } from "~/server/ops";
import { postChatWebhook, type ChatDelivery } from "./postWebhook";
import type { ChatProvider } from "./webhookUrl";

type Integration = typeof chatIntegrations.$inferSelect;
const MAX_ATTEMPTS = 5;
const MAX_AGE_MS = 7 * 86_400_000;
const LEASE_MS = 60_000;
const RETRY_MS = [60_000, 300_000, 1_800_000, 7_200_000];

export const chatWebhookAad = (tenantId: string, provider: ChatProvider) =>
  secretAad(tenantId, provider, "webhookUrlEnc");
export const signingSecretAad = (tenantId: string) =>
  secretAad(tenantId, "webhook", "signingSecretEnc");

/** Test and production deliveries share the same safe transport and status recording. */
export async function deliverChatPayload(
  row: Integration,
  payload: unknown,
  deliveryId: string = randomUUID(),
): Promise<ChatDelivery> {
  const attemptedAt = new Date();
  let result: ChatDelivery;
  try {
    const url = decryptSecret(
      row.webhookUrlEnc,
      chatWebhookAad(row.tenantId, row.provider),
    );
    if (row.provider === "webhook") {
      if (!row.signingSecretEnc)
        result = { ok: false, error: "signing secret unavailable" };
      else
        result = await postChatWebhook(row.provider, url, payload, {
          id: deliveryId,
          secret: decryptSecret(
            row.signingSecretEnc,
            signingSecretAad(row.tenantId),
          ),
        });
    } else result = await postChatWebhook(row.provider, url, payload);
  } catch {
    result = { ok: false, error: "webhook unavailable" };
  }
  await withTenant(db, row.tenantId, (session) =>
    session
      .update(chatIntegrations)
      .set({
        lastDeliveryAt: attemptedAt,
        lastDeliveryOk: result.ok,
        lastDeliveryError: result.ok ? null : result.error,
      })
      .where(
        and(
          eq(chatIntegrations.tenantId, row.tenantId),
          eq(chatIntegrations.id, row.id),
          eq(chatIntegrations.version, row.version),
          or(
            isNull(chatIntegrations.lastDeliveryAt),
            lte(chatIntegrations.lastDeliveryAt, attemptedAt),
          ),
        ),
      ),
  );
  return result;
}

const due = (now: Date) =>
  and(
    inArray(chatDeliveries.status, ["pending", "sending"]),
    lte(chatDeliveries.nextAttemptAt, now),
  );

export const retryableDeliveryError = (error: string) =>
  /^(HTTP (408|425|429|5\d\d)|timeout|connection failed|webhook unavailable)$/.test(
    error,
  );

/** Atomic lease: concurrent workers cannot send the same attempt. An expired lease is recoverable. */
export async function processChatDelivery(
  tenantId: string,
  id: string,
  now = new Date(),
) {
  const key = and(
    eq(chatDeliveries.tenantId, tenantId),
    eq(chatDeliveries.id, id),
  );
  const token = randomUUID();
  const [delivery] = await withTenant(db, tenantId, (session) =>
    session
      .update(chatDeliveries)
      .set({
        status: "sending",
        leaseToken: token,
        nextAttemptAt: new Date(now.getTime() + LEASE_MS),
        updatedAt: now,
      })
      .where(and(key, due(now)))
      .returning(),
  );
  if (!delivery) return;

  const finish = async (values: Partial<typeof chatDeliveries.$inferInsert>) =>
    withTenant(db, tenantId, (session) =>
      session
        .update(chatDeliveries)
        .set({
          ...values,
          leaseToken: null,
          updatedAt: now,
        })
        .where(and(key, eq(chatDeliveries.leaseToken, token))),
    );

  try {
    if (
      delivery.attempts >= MAX_ATTEMPTS ||
      now.getTime() - delivery.createdAt.getTime() > MAX_AGE_MS
    ) {
      await finish({
        status: "failed",
        lastError: "delivery retry limit reached",
      });
      return;
    }
    const [row, tenant] = await withTenant(db, tenantId, async (session) =>
      Promise.all([
        session.query.chatIntegrations.findFirst({
          where: and(
            eq(chatIntegrations.tenantId, tenantId),
            eq(chatIntegrations.id, delivery.integrationId),
          ),
        }),
        session.query.tenants.findFirst({ where: eq(tenants.id, tenantId) }),
      ]),
    );
    // Re-check the current entitlement and subscription, including before manual replay.
    if (
      !row ||
      !tenant ||
      tenant.isDemo ||
      row.version !== delivery.destinationVersion ||
      !row.enabled ||
      (delivery.eventType === "waste" && !row.wasteAlerts) ||
      (delivery.eventType === "reclaim" && !row.reclaimApprovals) ||
      !hasFeature(await loadEntitlement(tenant, now), "chatAlerts")
    ) {
      await finish({
        status: "cancelled",
        lastError: "destination disabled, changed, or no longer available",
      });
      return;
    }
    // Persist the attempt before network I/O, so a crashed worker still consumes an attempt.
    const [claimed] = await withTenant(db, tenantId, (session) =>
      session
        .update(chatDeliveries)
        .set({
          attempts: delivery.attempts + 1,
          nextAttemptAt: new Date(Date.now() + LEASE_MS),
        })
        .where(and(key, eq(chatDeliveries.leaseToken, token)))
        .returning({ id: chatDeliveries.id }),
    );
    if (!claimed) return;
    const result = await deliverChatPayload(row, delivery.payload, delivery.id);
    const retry =
      delivery.eventType !== "test" &&
      !result.ok &&
      retryableDeliveryError(result.error) &&
      delivery.attempts + 1 < MAX_ATTEMPTS;
    await finish({
      status: result.ok ? "delivered" : retry ? "pending" : "failed",
      lastError: result.ok ? null : result.error,
      nextAttemptAt: new Date(
        now.getTime() + (RETRY_MS[delivery.attempts] ?? LEASE_MS),
      ),
    });
    if (!result.ok)
      await notifyOps(
        `Chat alert failed for workspace ${tenantId} (${row.provider}): ${result.error}`,
        { key: `chatAlert:${tenantId}:${row.provider}`, cooldownMs: 3_600_000 },
      ).catch(() => undefined);
    return result;
  } catch {
    // The persisted lease permits retry after a transient database/entitlement failure.
    // Never log a thrown error: provider errors may contain credential-bearing URLs.
    return undefined;
  }
}

export async function drainChatDeliveries(tenantId: string, limit = 20) {
  const rows = await withTenant(db, tenantId, (session) =>
    session
      .select({ id: chatDeliveries.id })
      .from(chatDeliveries)
      .where(and(eq(chatDeliveries.tenantId, tenantId), due(new Date())))
      .orderBy(chatDeliveries.attempts, chatDeliveries.nextAttemptAt)
      .limit(limit),
  );
  for (const row of rows) await processChatDelivery(tenantId, row.id);
}

/** Bounded system fan-out; every payload read and update is tenant scoped. */
export async function runChatDeliveryJob() {
  return withSystemScope(async () => {
    const started = Date.now();
    // Round-robin across workspaces, capped per workspace. A large failing
    // destination must not consume the whole global job before others run.
    const rows = await retryRead(async () => {
      const ranked = db
        .select({
          id: chatDeliveries.id,
          tenantId: chatDeliveries.tenantId,
          nextAttemptAt: chatDeliveries.nextAttemptAt,
          turn: sql<number>`row_number() over (partition by ${chatDeliveries.tenantId} order by ${chatDeliveries.nextAttemptAt}, ${chatDeliveries.id})`.as(
            "turn",
          ),
        })
        .from(chatDeliveries)
        .where(due(new Date()))
        .as("ranked");
      return db
        .select({ id: ranked.id, tenantId: ranked.tenantId })
        .from(ranked)
        .where(lte(ranked.turn, 10))
        .orderBy(ranked.turn, ranked.nextAttemptAt, ranked.id)
        .limit(100);
    });
    let processed = 0;
    let cursor = 0;
    await Promise.all(
      Array.from({ length: 5 }, async () => {
        while (cursor < rows.length && Date.now() - started < 240_000) {
          const row = rows[cursor++]!;
          await processChatDelivery(row.tenantId, row.id).catch(
            () => undefined,
          );
          processed++;
        }
      }),
    );
    // Retain payloads and deduplication keys for 30 days. No pending/sending row is pruned.
    await db
      .delete(chatDeliveries)
      .where(
        and(
          inArray(chatDeliveries.status, ["delivered", "failed", "cancelled"]),
          lt(chatDeliveries.updatedAt, new Date(Date.now() - 30 * 86_400_000)),
        ),
      );
    return { processed };
  });
}

export async function replayChatDelivery(tenantId: string, id: string) {
  const [row] = await withTenant(db, tenantId, (session) =>
    session
      .update(chatDeliveries)
      .set({
        status: "pending",
        attempts: 0,
        nextAttemptAt: new Date(),
        lastError: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(chatDeliveries.tenantId, tenantId),
          eq(chatDeliveries.id, id),
          eq(chatDeliveries.status, "failed"),
          // An expired message must never be revived by replay.
          sql`${chatDeliveries.createdAt} > now() - interval '7 days'`,
        ),
      )
      .returning({ id: chatDeliveries.id }),
  );
  return Boolean(row);
}
