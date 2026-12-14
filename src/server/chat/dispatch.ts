import { createHash, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";

import { siteUrl } from "~/env";
import { fmtMoney } from "~/lib/format";
import { RULE_META } from "~/lib/rules";
import { db, type Db } from "~/server/db";
import {
  chatDeliveries,
  chatIntegrations,
  type TenantRow,
} from "~/server/db/schema";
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
import { processChatDelivery } from "./delivery";
export { chatWebhookAad, deliverChatPayload } from "./delivery";

type WasteFinding = {
  id?: string;
  rule: WasteRuleId;
  monthlyImpactCents: number;
};
export type ChatEvent =
  | { kind: "waste"; findings: readonly WasteFinding[] }
  | {
      kind: "reclaim";
      id: string;
      users: number;
      seats: number;
      monthly: string;
    };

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
    return {
      teams: teamsReclaimCard(alert),
      slack: slackReclaimBlocks(alert),
      webhook: { id: event.id, ...alert },
    };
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
  return {
    teams: teamsWasteCard(alert),
    slack: slackWasteBlocks(alert),
    webhook: { ...alert, monthlyImpactCents: total, currency: tenant.currency },
  };
}

/** Inserts the outbox inside the caller's transaction when supplied. No network I/O. */
export async function enqueueChatEvent(
  tenant: TenantRow,
  event: ChatEvent,
  now = new Date(),
  session?: Db,
): Promise<string[]> {
  if (tenant.isDemo || (event.kind === "waste" && !event.findings.length))
    return [];
  // Entitlements use system-wide MSP coverage. Do not query them inside a
  // request transaction; the worker always checks them again before delivery.
  if (!session && !hasFeature(await loadEntitlement(tenant, now), "chatAlerts"))
    return [];
  const enqueue = async (tx: Db) => {
    const rows = await tx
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
      );
    if (!rows.length) return [];
    const total =
      event.kind === "waste"
        ? event.findings.reduce((sum, f) => sum + f.monthlyImpactCents, 0)
        : 0;
    const payloads = buildPayloads(tenant, event, total);
    const eventKey =
      event.kind === "reclaim"
        ? `reclaim:${event.id}`
        : `waste:${createHash("sha256")
            .update(
              JSON.stringify(
                event.findings
                  .map(
                    (f) =>
                      f.id ??
                      `${now.toISOString()}:${f.rule}:${f.monthlyImpactCents}`,
                  )
                  .sort(),
              ),
            )
            .digest("hex")}`;
    const ids: string[] = [];
    for (const row of rows) {
      if (event.kind === "waste" && total < (row.wasteMinMonthlyCents ?? 0))
        continue;
      const id = randomUUID();
      const payload =
        row.provider === "webhook"
          ? {
              id,
              type:
                event.kind === "waste"
                  ? "waste.detected"
                  : "reclaim.approval_requested",
              version: 1,
              createdAt: now.toISOString(),
              workspace: { id: tenant.id, name: tenant.name ?? "Workspace" },
              data: payloads.webhook,
            }
          : payloads[row.provider];
      const inserted = await tx
        .insert(chatDeliveries)
        .values({
          id,
          tenantId: tenant.id,
          integrationId: row.id,
          destinationVersion: row.version,
          eventKey,
          eventType: event.kind,
          payload,
          createdAt: now,
          nextAttemptAt: now,
        })
        .onConflictDoNothing()
        .returning({ id: chatDeliveries.id });
      ids.push(...inserted.map((r) => r.id));
    }
    return ids;
  };
  return session ? enqueue(session) : withTenant(db, tenant.id, enqueue);
}

export async function dispatchChatEvent(
  tenant: TenantRow,
  event: ChatEvent,
  now = new Date(),
) {
  try {
    const ids = await enqueueChatEvent(tenant, event, now);
    await Promise.allSettled(
      ids.map((id) => processChatDelivery(tenant.id, id, now)),
    );
  } catch {
    await notifyOps(
      `Chat notification queue unavailable for workspace ${tenant.id}`,
      {
        key: `chatAlert:${tenant.id}:queue`,
        cooldownMs: 3_600_000,
      },
    ).catch(() => undefined);
  }
}
