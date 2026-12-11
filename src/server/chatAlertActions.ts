"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { apiAccess } from "~/server/access";
import { audit } from "~/server/audit";
import { chatWebhookAad, deliverChatPayload } from "~/server/chat/dispatch";
import { slackTestBlocks, teamsTestCard } from "~/server/chat/payloads";
import {
  parseChatWebhookUrl,
  type ChatProvider,
} from "~/server/chat/webhookUrl";
import { encryptSecret } from "~/server/crypto";
import { db } from "~/server/db";
import { chatIntegrations } from "~/server/db/schema";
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
    return { error: "Teams and Slack alerts are part of Pro." };
  if (provider !== "teams" && provider !== "slack")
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
  if (rawUrl.trim()) {
    const parsed = parseChatWebhookUrl(provider, rawUrl);
    if (!parsed.ok) return fail(parsed.error);
    const secret = {
      webhookUrlEnc: encryptSecret(
        parsed.url.href,
        chatWebhookAad(tenantId, provider),
      ),
      urlHint: parsed.hint,
    };
    await withTenant(db, tenantId, (session) =>
      session
        .insert(chatIntegrations)
        .values({ tenantId, provider, ...settings, ...secret })
        .onConflictDoUpdate({
          target: [chatIntegrations.tenantId, chatIntegrations.provider],
          set: {
            ...settings,
            ...secret,
            lastDeliveryAt: null,
            lastDeliveryOk: null,
            lastDeliveryError: null,
          },
        }),
    );
  } else {
    const [existing] = await withTenant(db, tenantId, (session) =>
      session
        .update(chatIntegrations)
        .set(settings)
        .where(destination(tenantId, provider))
        .returning({ id: chatIntegrations.id }),
    );
    if (!existing)
      return fail("Enter a webhook URL to connect this destination.");
  }
  await audit(ctx, "chat_integration_changed", {
    provider,
    operation: "saved",
    webhookChanged: Boolean(rawUrl.trim()),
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
  if (!(await rateLimitDurable(`chat-test:${tenantId}`, 5, 600_000, "deny")))
    return fail("Please wait before sending another test notification.");

  const workspace = ctx.tenant.name ?? "Workspace";
  try {
    const delivery = await deliverChatPayload(
      row,
      provider === "teams"
        ? teamsTestCard(workspace)
        : slackTestBlocks(workspace),
    );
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
