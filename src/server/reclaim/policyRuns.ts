import { fmtMoney } from "~/lib/format";
import { AD_SYNCED_GROUP } from "~/lib/reclaimPolicy";
import { drainChatDeliveries } from "~/server/chat/delivery";
import { sendReclaimRequestNotice } from "~/server/workspaceEmail";
import { and, eq, inArray } from "drizzle-orm";

import { readSourceTokens, withSourceLock } from "~/server/connectorPurge";
import { db, type Db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import {
  auditLog,
  findings,
  memberships,
  reclaimBatches,
  reclaimConnections,
  reclaimPolicies,
  reclaimPolicyRuns,
  tenants,
  tenantUsers,
} from "~/server/db/schema";
import { hasFeature } from "~/server/entitlement";
import { loadEntitlement } from "~/server/entitlementStore";
import { msGraphClientForTenant } from "~/server/graph/msConnection";
import { onPremisesSyncedUser } from "~/server/onPremisesLogons";
import { lockTenant } from "~/server/sync/lockTenant";
import { reclaimReady } from "./connection";
import {
  hasCurrentDryRun,
  MAX_EXCLUDED_GROUPS,
  selectPolicyFindings,
  summarizePolicyPlan,
} from "./policy";
import { insertReclaimRequest, planStoredFindings } from "./requests";

type Run = typeof reclaimPolicyRuns.$inferInsert;
export type ReclaimPolicy = typeof reclaimPolicies.$inferSelect;

// Directory-based rules can still run when one or both usage reports fail.
// Check the policy and its evidence again under the request transaction lock.
function missingReport(
  rule: ReclaimPolicy["rule"],
  tenant: Pick<
    typeof tenants.$inferSelect,
    "usageReportUnavailable" | "copilotReportUnavailable"
  >,
) {
  if (
    (rule === "never_active" || rule === "inactive_90d") &&
    tenant.usageReportUnavailable
  )
    return "usage_report_unavailable";
  if (rule === "copilot_unused" && tenant.copilotReportUnavailable)
    return "copilot_report_unavailable";
}

const policyKey = (tenantId: string, policyId: string) =>
  and(eq(reclaimPolicies.tenantId, tenantId), eq(reclaimPolicies.id, policyId));

export async function activePolicyBatch(
  tx: Db,
  tenantId: string,
  policyId: string,
) {
  return tx.query.reclaimBatches.findFirst({
    columns: { id: true },
    where: and(
      eq(reclaimBatches.tenantId, tenantId),
      eq(reclaimBatches.policyId, policyId),
      inArray(reclaimBatches.status, [
        "pending_approval",
        "approved",
        "running",
      ]),
    ),
  });
}

type Trigger =
  | {
      syncRunId: string;
      directoryFresh: boolean;
      source?: string | null;
      deadline?: number;
    }
  | { actorOid: string };

export async function runReclaimPolicy(
  tenantId: string,
  policyId: string,
  trigger: Trigger,
) {
  const startedAt = new Date();
  const nightly = "syncRunId" in trigger;
  const syncRunId = nightly ? trigger.syncRunId : null;
  const scope = policyKey(tenantId, policyId);
  const workspace = await withTenant(db, tenantId, (session) =>
    session.query.tenants.findFirst({ where: eq(tenants.id, tenantId) }),
  );
  if (!workspace) return;
  const entitled = hasFeature(await loadEntitlement(workspace), "reclaim");
  const before = await withTenant(db, tenantId, (session) =>
    session.query.reclaimPolicies.findFirst({ where: scope }),
  );
  if (!before) return;
  const groupIds = before.excludedGroupIds.filter(
    (id) => id !== AD_SYNCED_GROUP,
  );
  const checkGroups =
    entitled &&
    !workspace.isDemo &&
    groupIds.length > 0 &&
    (!nightly ||
      (before.enabled &&
        trigger.directoryFresh &&
        !missingReport(before.rule, workspace)));
  const source = checkGroups
    ? (
        await withTenant(db, tenantId, (session) =>
          readSourceTokens(session, tenantId),
        )
      ).microsoft
    : undefined;
  const groupDeadline = Math.min(
    Date.now() + 10_000,
    nightly ? (trigger.deadline ?? Infinity) : Infinity,
  );
  const groupResult = checkGroups
    ? groupIds.length > MAX_EXCLUDED_GROUPS
      ? { reason: "group_limit" }
      : await msGraphClientForTenant(workspace, groupDeadline, { waits: [] })
          .then((client) =>
            client.getExcludedGroupMembers(groupIds, groupDeadline),
          )
          .catch(() => ({ reason: "group_exclusions_unavailable" }))
    : undefined;

  // The run and the request commit together. The same lock serializes config
  // changes, other requests and finding reconciliation.
  const result = await withSourceLock(tenantId, async (tx) => {
    if (!(await lockTenant(tx, tenantId))) return;
    const tenant = await tx.query.tenants.findFirst({
      where: eq(tenants.id, tenantId),
    });
    const policy = await tx.query.reclaimPolicies.findFirst({ where: scope });
    if (!tenant || !policy) return;
    if (
      syncRunId &&
      (await tx.query.reclaimPolicyRuns.findFirst({
        columns: { id: true },
        where: and(
          eq(reclaimPolicyRuns.policyId, policy.id),
          eq(reclaimPolicyRuns.syncRunId, syncRunId),
        ),
      }))
    )
      return;

    const actorOid = nightly ? policy.updatedByOid : trigger.actorOid;
    const record = async (
      result: Pick<
        Run,
        | "outcome"
        | "reasonCode"
        | "batchId"
        | "matchedUsers"
        | "readyUsers"
        | "seats"
        | "monthlyCents"
        | "preview"
      >,
    ) => {
      const finishedAt = new Date(
        Math.max(Date.now(), policy.updatedAt.getTime() + 1),
      );
      const [run] = await tx
        .insert(reclaimPolicyRuns)
        .values({
          ...result,
          tenantId,
          policyId,
          syncRunId,
          startedAt,
          finishedAt,
        })
        .returning();
      await tx
        .update(reclaimPolicies)
        .set({
          lastRunAt: finishedAt,
          ...(result.outcome === "dry_run" && { lastDryRunAt: finishedAt }),
        })
        .where(scope);
      if (!nightly || result.batchId)
        await tx.insert(auditLog).values({
          tenantId,
          actorOid,
          action: result.batchId
            ? "reclaim_requested"
            : "reclaim_policy_dry_run",
          detail: {
            policyId,
            runId: run!.id,
            ...(result.batchId && { batchId: result.batchId }),
          },
        });
      return run;
    };
    const skip = (reasonCode: string) =>
      record({ outcome: "skipped", reasonCode });

    if (tenant.isDemo) return nightly ? skip("demo") : undefined;
    if (!entitled) return nightly ? skip("feature_off") : undefined;
    if (nightly && !policy.enabled) return skip("disabled");
    if (nightly && !trigger.directoryFresh)
      return skip("directory_unavailable");
    const report = nightly && missingReport(policy.rule, tenant);
    if (report) return skip(report);
    if (nightly && (await activePolicyBatch(tx, tenantId, policyId)))
      return skip("batch_open");

    const request = nightly && policy.mode === "request";
    const connection = request
      ? await tx.query.reclaimConnections.findFirst({
          where: eq(reclaimConnections.tenantId, tenantId),
        })
      : undefined;
    if (request) {
      if (!hasCurrentDryRun(policy)) return skip("dry_run_required");
      if (!reclaimReady(connection ?? null, tenant.tid))
        return skip("connection_required");
      const requester = await tx.query.memberships.findFirst({
        columns: { id: true },
        where: and(
          eq(memberships.tenantId, tenantId),
          eq(memberships.oid, actorOid),
          inArray(memberships.role, ["owner", "admin"]),
        ),
      });
      if (!requester) return skip("requester_unavailable");
    }
    const expectedSource = nightly ? (trigger.source ?? source) : source;
    if (
      expectedSource !== undefined &&
      (await readSourceTokens(tx, tenantId)).microsoft !== expectedSource
    )
      return skip("directory_unavailable");
    let excludedMembers = new Set<string>();
    const excludesAdSynced = policy.excludedGroupIds.includes(AD_SYNCED_GROUP);
    if (policy.excludedGroupIds.length > (excludesAdSynced ? 1 : 0)) {
      if (
        policy.updatedAt.getTime() !== before.updatedAt.getTime() ||
        JSON.stringify(policy.excludedGroupIds) !==
          JSON.stringify(before.excludedGroupIds) ||
        !groupResult
      )
        return skip("group_exclusions_unavailable");
      if ("users" in groupResult && groupResult.users)
        excludedMembers = groupResult.users;
      else return skip(groupResult.reason ?? "group_exclusions_unavailable");
    }
    if (excludesAdSynced) {
      const synced = await tx
        .select({ graphId: tenantUsers.graphId })
        .from(tenantUsers)
        .where(and(eq(tenantUsers.tenantId, tenantId), onPremisesSyncedUser));
      excludedMembers = new Set([
        ...excludedMembers,
        ...synced.map((user) => user.graphId.toLowerCase()),
      ]);
    }

    const rows = await tx.query.findings.findMany({
      columns: {
        id: true,
        rule: true,
        status: true,
        graphUserId: true,
        skuId: true,
        monthlyImpactCents: true,
        detail: true,
      },
      where: and(
        eq(findings.tenantId, tenantId),
        eq(findings.rule, policy.rule),
        inArray(findings.status, ["open", "acknowledged"]),
      ),
      orderBy: [findings.id],
    });
    const selected = selectPolicyFindings(policy, rows, excludedMembers);
    // A Copilot outage can leave just some users without fresh evidence.
    // Exclude them before applying the batch cap, after policy exclusions.
    let eligible = selected.findings;
    if (
      nightly &&
      (policy.rule === "inactive_90d" || policy.rule === "never_active")
    ) {
      eligible = selected.findings.filter(
        (f) => f.detail.carriedForward !== true,
      );
      if (selected.findings.length && !eligible.length)
        return skip("copilot_report_unavailable");
    }
    const plan = await planStoredFindings(
      tx,
      tenant,
      eligible,
      selected.skuIds,
    );
    const { ready, ...summary } = summarizePolicyPlan(plan, policy.maxUsers);
    if (!request) return record({ ...summary, outcome: "dry_run" });
    const counts = { ...summary, preview: [] };
    if (counts.readyUsers === 0)
      return record({ ...counts, outcome: "nothing_to_do" });
    const filed = await insertReclaimRequest(
      tx,
      { tenant, user: { oid: actorOid } },
      connection!,
      ready,
      null,
      policyId,
    );
    return filed.ok
      ? record({ ...counts, outcome: "requested", batchId: filed.batchId })
      : record({ ...counts, outcome: "failed", reasonCode: "request_failed" });
  });
  // Network I/O is outside the committed request transaction. Notification failures
  // must never turn a successfully filed policy run into a failed evaluation.
  if (result?.outcome === "requested" && result.batchId) {
    await Promise.allSettled([
      drainChatDeliveries(tenantId, 3),
      (async () => {
        const batch = await withTenant(db, tenantId, (session) =>
          session.query.reclaimBatches.findFirst({
            where: and(
              eq(reclaimBatches.tenantId, tenantId),
              eq(reclaimBatches.id, result.batchId!),
            ),
          }),
        );
        if (batch?.status !== "pending_approval") return;
        const requester = await withTenant(db, tenantId, (session) =>
          session.query.memberships.findFirst({
            where: and(
              eq(memberships.tenantId, tenantId),
              eq(memberships.oid, batch.requestedByOid),
            ),
          }),
        );
        await sendReclaimRequestNotice(workspace, {
          id: result.batchId!,
          requesterEmail:
            batch.approvalMode === "two_person" ? (requester?.email ?? "") : "",
          users: result.readyUsers,
          seats: result.seats,
          monthly: fmtMoney(batch.monthlyCents, batch.currency),
        });
      })(),
    ]);
  }
  return result;
}

export async function runNightlyReclaimPolicies(
  tenantId: string,
  syncRunId: string,
  directoryFresh: boolean,
  deadline?: number,
  source?: string | null,
) {
  const policies = await withTenant(db, tenantId, (session) =>
    session
      .select({ id: reclaimPolicies.id })
      .from(reclaimPolicies)
      .where(eq(reclaimPolicies.tenantId, tenantId)),
  );
  for (const { id } of policies) {
    if (deadline && Date.now() >= deadline) break;
    try {
      await runReclaimPolicy(tenantId, id, {
        syncRunId,
        directoryFresh,
        source,
        deadline,
      });
    } catch {
      // The request transaction rolled back. Persist a fixed code only.
      await withTenant(db, tenantId, async (tx) => {
        await lockTenant(tx, tenantId);
        if (
          !(await tx.query.reclaimPolicies.findFirst({
            where: policyKey(tenantId, id),
          }))
        )
          return;
        const now = new Date();
        const inserted = await tx
          .insert(reclaimPolicyRuns)
          .values({
            tenantId,
            policyId: id,
            syncRunId,
            startedAt: now,
            finishedAt: now,
            outcome: "failed",
            reasonCode: "evaluation_failed",
          })
          .onConflictDoNothing()
          .returning({ id: reclaimPolicyRuns.id });
        if (inserted.length)
          await tx
            .update(reclaimPolicies)
            .set({ lastRunAt: now })
            .where(policyKey(tenantId, id));
      });
    }
  }
}
