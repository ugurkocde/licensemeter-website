import { and, eq, isNull, lte, or } from "drizzle-orm";

import { siteUrl } from "~/env";
import { fmtMoney } from "~/lib/format";
import { RULE_META } from "~/lib/rules";
import { decryptSecret } from "~/server/crypto";
import { secretAad } from "~/server/cryptoCore";
import { db } from "~/server/db";
import { chatIntegrations, type TenantRow } from "~/server/db/schema";
import { withTenant } from "~/server/db/tenant";
import { hasFeature } from "~/server/entitlement";
import { loadEntitlement } from "~/server/entitlementStore";
import { notifyOps } from "~/server/ops";
import type { WasteRuleId } from "~/server/types";

import {
  slackReclaimBlocks,
  slackWasteBlocks,
  teamsReclaimCard,
  teamsWasteCard,
} from "./payloads";
import { postChatWebhook, type ChatDelivery } from "./postWebhook";
import type { ChatProvider } from "./webhookUrl";

type WasteFinding = { rule: WasteRuleId; monthlyImpactCents: number };
type ChatEvent =
  | { kind: "waste"; findings: readonly WasteFinding[] }
  | {
      kind: "reclaim";
      id: string;
      users: number;
      seats: number;
      monthly: string;
    };

type Integration = typeof chatIntegrations.$inferSelect;

export const chatWebhookAad = (tenantId: string, provider: ChatProvider) =>
  secretAad(tenantId, provider, "webhookUrlEnc");

function buildPayloads(tenant: TenantRow, event: ChatEvent, total: number) {
  const workspace = tenant.name ?? "Workspace";
  const root = siteUrl();
  const workspaceId = encodeURIComponent(tenant.id);
  if (event.kind === "reclaim") {
    const alert = {
      workspace,
      users: event.users,
      seats: event.seats,
      monthly: event.monthly,
      url: `${root}/app/reclaim/requests/${encodeURIComponent(event.id)}?workspace=${workspaceId}`,
    };
    return { teams: teamsReclaimCard(alert), slack: slackReclaimBlocks(alert) };
  }
  const alert = {
    workspace,
    count: event.findings.length,
    monthly: fmtMoney(total, tenant.currency),
    findings: [...event.findings]
      .sort((a, b) => b.monthlyImpactCents - a.monthlyImpactCents)
      .slice(0, 5)
      .map((finding) => ({
        // Stored finding titles can include a person's display name or UPN.
        title: RULE_META[finding.rule].label,
        monthly: fmtMoney(finding.monthlyImpactCents, tenant.currency),
      })),
    url: `${root}/app/findings?workspace=${workspaceId}`,
  };
  return { teams: teamsWasteCard(alert), slack: slackWasteBlocks(alert) };
}

export async function deliverChatPayload(
  row: Integration,
  payload: unknown,
): Promise<ChatDelivery> {
  const attemptedAt = new Date();
  let result: ChatDelivery;
  try {
    const url = decryptSecret(
      row.webhookUrlEnc,
      chatWebhookAad(row.tenantId, row.provider),
    );
    result = await postChatWebhook(row.provider, url, payload);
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
          eq(chatIntegrations.webhookUrlEnc, row.webhookUrlEnc),
          or(
            isNull(chatIntegrations.lastDeliveryAt),
            lte(chatIntegrations.lastDeliveryAt, attemptedAt),
          ),
        ),
      ),
  );
  return result;
}

export async function dispatchChatEvent(
  tenant: TenantRow,
  event: ChatEvent,
  now: Date = new Date(),
): Promise<void> {
  if (tenant.isDemo || (event.kind === "waste" && !event.findings.length))
    return;

  const reportFailure = async (category: string, reason: string) => {
    try {
      await notifyOps(
        `Chat alert failed for workspace ${tenant.id} (${category}): ${reason}`,
        {
          key: `chatAlert:${tenant.id}:${category}`,
          cooldownMs: 60 * 60 * 1000,
        },
      );
    } catch {
      // Alerting must not interrupt a sync or a reclaim request.
    }
  };

  try {
    const rows = await withTenant(db, tenant.id, (session) =>
      session
        .select()
        .from(chatIntegrations)
        .where(
          and(
            eq(chatIntegrations.tenantId, tenant.id),
            eq(chatIntegrations.enabled, true),
            eq(
              event.kind === "waste"
                ? chatIntegrations.wasteAlerts
                : chatIntegrations.reclaimApprovals,
              true,
            ),
          ),
        ),
    );
    if (!rows.length) return;
    if (!hasFeature(await loadEntitlement(tenant, now), "chatAlerts")) return;

    const total =
      event.kind === "waste"
        ? event.findings.reduce(
            (sum, finding) => sum + finding.monthlyImpactCents,
            0,
          )
        : 0;
    const payloads = buildPayloads(tenant, event, total);

    await Promise.allSettled(
      rows.map(async (row) => {
        if (event.kind === "waste" && total < (row.wasteMinMonthlyCents ?? 0))
          return;
        try {
          const result = await deliverChatPayload(row, payloads[row.provider]);
          if (!result.ok) await reportFailure(row.provider, result.error);
        } catch {
          await reportFailure(row.provider, "delivery status unavailable");
        }
      }),
    );
  } catch {
    await reportFailure(event.kind, "notification dispatch unavailable");
  }
}
