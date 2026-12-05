import { and, eq, inArray, sql } from "drizzle-orm";

import { CONSENT_MISSING_PATTERN } from "~/lib/msAuthError";
import { audit } from "~/server/audit";
import { purgeMicrosoftSource, type Tx } from "~/server/connectorPurge";
import { syncRuns, tenants } from "~/server/db/schema";
import { notifyOps } from "~/server/ops";
import { opsErrorText } from "~/server/opsError";

export const AUTO_DISCONNECT_FAILED_DAYS = 5;

const countConsentFailureDays = async (tx: Tx, tenantId: string) => {
  const lastSynced = tx
    .select({ startedAt: sql`max(${syncRuns.startedAt})` })
    .from(syncRuns)
    .where(
      and(
        eq(syncRuns.tenantId, tenantId),
        inArray(syncRuns.status, ["success", "partial"]),
      ),
    );
  const [result] = await tx
    .select({
      days: sql<number>`count(distinct (${syncRuns.startedAt} at time zone 'UTC')::date)`.mapWith(
        Number,
      ),
    })
    .from(syncRuns)
    .where(
      and(
        eq(syncRuns.tenantId, tenantId),
        eq(syncRuns.status, "failed"),
        sql`${syncRuns.error} ~* ${CONSENT_MISSING_PATTERN}`,
        sql`${syncRuns.startedAt} > coalesce((${lastSynced}), '-infinity'::timestamptz)`,
      ),
    );
  return result!.days;
};

export const maybeAutoDisconnectMicrosoft = async ({
  tenantId,
  generation,
}: {
  tenantId: string;
  generation: string;
}): Promise<void> => {
  let failedDays = 0;
  const purged = await purgeMicrosoftSource(tenantId, {
    expectedGeneration: generation,
    beforePurge: async (transaction) => {
      const workspace = await transaction.query.tenants.findFirst({
        where: eq(tenants.id, tenantId),
        columns: { isDemo: true },
      });
      if (!workspace || workspace.isDemo) return false;

      failedDays = await countConsentFailureDays(transaction, tenantId);
      if (failedDays < AUTO_DISCONNECT_FAILED_DAYS) return false;
      await audit(
        { tenantId, actorOid: "system:auto-disconnect", transaction },
        "microsoft_auto_disconnected",
        { failedDays },
      );
      return true;
    },
  });
  if (!purged) return;

  void notifyOps(
    `Microsoft disconnected automatically for workspace ${tenantId} after ${failedDays} days of failed syncs (admin consent missing).`,
    { key: `sync:auto-disconnect:${tenantId}` },
  );
  try {
    const { runAnalysis } = await import("./runSync");
    await runAnalysis(tenantId);
  } catch (error) {
    void notifyOps(
      `Analysis refresh after the automatic Microsoft disconnect failed for workspace ${tenantId}: ${opsErrorText(error)}`,
      {
        key: `sync:auto-disconnect-analysis:${tenantId}`,
        cooldownMs: 30 * 60 * 1000,
      },
    );
  }
};
