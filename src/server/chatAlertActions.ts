"use server";

import { canReplayDelivery } from "~/server/chat/eligibility";

import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { apiAccess } from "~/server/access";
import { audit } from "~/server/audit";
import {
  chatWebhookAad,
  signingSecretAad,
  processChatDelivery,
  replayChatDelivery,
} from "~/server/chat/delivery";
import { slackTestBlocks, teamsTestCard } from "~/server/chat/payloads";
import {
  parseChatWebhookUrl,
  type ChatProvider,
} from "~/server/chat/webhookUrl";
import { encryptSecret } from "~/server/crypto";
import { db } from "~/server/db";
import { chatDeliveries, chatIntegrations } from "~/server/db/schema";
import { withTenant } from "~/server/db/tenant";
import { hasFeature } from "~/server/entitlement";
import { notifyOps } from "~/server/ops";
import { rateLimitDurable } from "~/server/rateLimit";

type ActionResult = { ok: true } | { ok: false; error: string };
const fail = (error: string): ActionResult => ({ ok: false, error });

async function gate(provider: ChatProvider) {
  const ctx = await apiAccess("admin");
  if (!ctx)
    return {
      error: "Only workspace admins and owners can change chat alerts.",
    };
  if (ctx.tenant.isDemo || ctx.user.isDemo)
    return { error: "The sample workspace is read-only." };
  if (!hasFeature(ctx.entitlement, "chatAlerts"))
    return { error: "Teams, Slack and webhook alerts are part of Pro." };
  if (provider !== "teams" && provider !== "slack" && provider !== "webhook")
    return { error: "Unknown chat destination." };
  return { ctx };
}

const destination = (tenantId: string, provider: ChatProvider) =>
  and(
    eq(chatIntegrations.tenantId, tenantId),
    eq(chatIntegrations.provider, provider),
  );

const done = (): ActionResult => {
  revalidatePath("/app/settings");
  return { ok: true };
};

function parseThreshold(value: FormDataEntryValue | null) {
  // Postgres integer cents, entered as whole currency units.
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (!text) return null;
  if (!/^\d{1,8}$/.test(text) || Number(text) > 21_474_836) return undefined;
  return Number(text) * 100;
}

export async function saveChatIntegration(
  provider: ChatProvider,
  form: FormData,
): Promise<ActionResult> {
  const { ctx, error } = await gate(provider);
  if (!ctx) return fail(error);
  const threshold = parseThreshold(form.get("wasteThreshold"));
  if (threshold === undefined)
    return fail(
      "Enter a whole amount from 0 to 21,474,836, or leave it blank.",
    );
  const rawUrl = form.get("webhookUrl");
  if (typeof rawUrl !== "string") return fail("Enter a webhook URL.");

  const tenantId = ctx.tenant.id;
  const settings = {
    enabled: form.get("enabled") === "on",
    wasteAlerts: form.get("wasteAlerts") === "on",
    reclaimApprovals: form.get("reclaimApprovals") === "on",
    wasteMinMonthlyCents: threshold,
    updatedAt: new Date(),
  };
  const signingInput = form.get("signingSecret");
  const signingSecret = typeof signingInput === "string" ? signingInput : "";
  const saved = await withTenant(
    db,
    tenantId,
    async (session): Promise<ActionResult> => {
      // Lock an existing destination through the read and write, so concurrent
      // removal cannot turn a blank-secret edit into an unsigned new destination.
      const [existing] = await session
        .select()
        .from(chatIntegrations)
        .where(destination(tenantId, provider))
        .for("update");
      if (
        provider === "webhook" &&
        ((signingSecret && !/^[\x21-\x7e]{32,256}$/.test(signingSecret)) ||
          (!signingSecret && !existing?.signingSecretEnc))
      )
        return fail(
          "Enter a signing secret of 32–256 non-space ASCII characters. Use a randomly generated secret.",
        );
      const keySettings =
        provider === "webhook" && signingSecret
          ? {
              signingSecretEnc: encryptSecret(
                signingSecret,
                signingSecretAad(tenantId),
              ),
              version: randomUUID(),
              lastDeliveryAt: null,
              lastDeliveryOk: null,
              lastDeliveryError: null,
            }
          : {};
      if (rawUrl.trim()) {
        const parsed = parseChatWebhookUrl(provider, rawUrl);
        if (!parsed.ok) return fail(parsed.error);
        const secret = {
          webhookUrlEnc: encryptSecret(
            parsed.url.href,
            chatWebhookAad(tenantId, provider),
          ),
          urlHint: parsed.hint,
          version: randomUUID(),
          ...keySettings,
        };
        await session
          .insert(chatIntegrations)
          .values({
            tenantId,
            provider,
            ...settings,
            signingSecretEnc: existing?.signingSecretEnc,
            ...secret,
          })
          .onConflictDoUpdate({
            target: [chatIntegrations.tenantId, chatIntegrations.provider],
            set: {
              ...settings,
              ...secret,
              lastDeliveryAt: null,
              lastDeliveryOk: null,
              lastDeliveryError: null,
            },
          });
      } else {
        if (!existing)
          return fail("Enter a webhook URL to connect this destination.");
        await session
          .update(chatIntegrations)
          .set({ ...settings, ...keySettings })
          .where(destination(tenantId, provider));
      }
      return { ok: true };
    },
  );
  if (!saved.ok) return saved;
  await audit(ctx, "chat_integration_changed", {
    provider,
    operation: "saved",
    webhookChanged: Boolean(rawUrl.trim()),
    signingSecretChanged: provider === "webhook" && Boolean(signingSecret),
  });
  return done();
}

export async function removeChatIntegration(
  provider: ChatProvider,
): Promise<ActionResult> {
  const { ctx, error } = await gate(provider);
  if (!ctx) return fail(error);
  const rows = await withTenant(db, ctx.tenant.id, (session) =>
    session
      .delete(chatIntegrations)
      .where(destination(ctx.tenant.id, provider))
      .returning({ id: chatIntegrations.id }),
  );
  if (rows.length)
    await audit(ctx, "chat_integration_changed", {
      provider,
      operation: "removed",
    });
  return done();
}

export async function sendChatTest(
  provider: ChatProvider,
): Promise<ActionResult> {
  const { ctx, error } = await gate(provider);
  if (!ctx) return fail(error);
  const tenantId = ctx.tenant.id;
  const row = await withTenant(db, tenantId, (session) =>
    session.query.chatIntegrations.findFirst({
      where: destination(tenantId, provider),
    }),
  );
  if (!row) return fail("Save a webhook URL before sending a test.");
  if (!row.enabled)
    return fail("Enable this destination before sending a test.");
  if (!(await rateLimitDurable(`chat-test:${tenantId}`, 5, 600_000, "deny")))
    return fail("Please wait before sending another test notification.");

  const workspace = ctx.tenant.name ?? "Workspace";
  try {
    const id = randomUUID();
    const now = new Date();
    const payload =
      provider === "teams"
        ? teamsTestCard(workspace)
        : provider === "slack"
          ? slackTestBlocks(workspace)
          : {
              id,
              type: "notification.test",
              version: 1,
              createdAt: now.toISOString(),
              workspace: { id: tenantId, name: workspace },
              data: { message: "LicenseMeter test notification" },
            };
    await withTenant(db, tenantId, (session) =>
      session.insert(chatDeliveries).values({
        id,
        tenantId,
        integrationId: row.id,
        destinationVersion: row.version,
        eventKey: `test:${id}`,
        eventType: "test",
        payload,
      }),
    );
    const delivery = await processChatDelivery(tenantId, id);
    if (!delivery)
      return fail("Test queued. Check delivery history for its result.");
    if (!delivery.ok) {
      revalidatePath("/app/settings");
      return fail(
        `Test notification failed (${delivery.error}). Check the webhook URL and try again.`,
      );
    }
    return done();
  } catch {
    void notifyOps(
      `Chat test delivery status unavailable for workspace ${tenantId}`,
      {
        key: `chatTest:${tenantId}`,
        cooldownMs: 60 * 60 * 1000,
      },
    );
    return fail(
      "Could not confirm the test notification. Check the channel before trying again.",
    );
  }
}

/** Only failed deliveries can be replayed; workers recheck destination and plan access. */
export async function retryChatDelivery(
  provider: ChatProvider,
  id: string,
): Promise<ActionResult> {
  const { ctx, error } = await gate(provider);
  if (!ctx) return fail(error);
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))
    return fail("Unknown delivery.");
  const row = await withTenant(db, ctx.tenant.id, (session) =>
    session.query.chatIntegrations.findFirst({
      where: destination(ctx.tenant.id, provider),
    }),
  );
  const delivery =
    row &&
    (await withTenant(db, ctx.tenant.id, (session) =>
      session.query.chatDeliveries.findFirst({
        where: and(
          eq(chatDeliveries.tenantId, ctx.tenant.id),
          eq(chatDeliveries.id, id),
          eq(chatDeliveries.integrationId, row.id),
        ),
      }),
    ));
  if (!delivery || !row || !canReplayDelivery(delivery, row))
    return fail(
      "Retry requires a failed delivery less than seven days old and the same enabled destination and event subscription.",
    );
  if (
    !(await rateLimitDurable(
      `chat-replay:${ctx.tenant.id}`,
      5,
      600_000,
      "deny",
    ))
  )
    return fail("Please wait before retrying another delivery.");
  if (!(await replayChatDelivery(ctx.tenant.id, id)))
    return fail(
      "Only failed deliveries from the last seven days can be retried.",
    );
  await audit(ctx, "chat_integration_changed", {
    provider,
    operation: "delivery_retried",
    deliveryId: id,
  });
  await processChatDelivery(ctx.tenant.id, id);
  return done();
}
