"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { AD_SYNCED_GROUP } from "~/lib/reclaimPolicy";
import { apiFeatureAccess } from "~/server/access";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { auditLog, reclaimPolicies } from "~/server/db/schema";
import { rateLimitDurable } from "~/server/rateLimit";
import { hasCurrentDryRun, policyConfig } from "~/server/reclaim/policy";
import { runReclaimPolicy } from "~/server/reclaim/policyRuns";
import { lockTenant } from "~/server/sync/lockTenant";

export async function changePolicy(
  policyId: string | null,
  _previous: string,
  data: FormData,
): Promise<string> {
  const { ctx } = await apiFeatureAccess("reclaim", "admin");
  if (!ctx || ctx.tenant.isDemo || ctx.user.isDemo)
    return "An admin or owner on Pro can manage reclaim policies.";
  if (policyId && !z.guid().safeParse(policyId).success)
    return "Policy not found.";
  const operation = data.get("operation");
  const tenantId = ctx.tenant.id;
  const actorOid = ctx.user.oid;
  if (operation === "preview" && policyId) {
    if (
      !(await rateLimitDurable(
        `reclaim-policy-preview:${tenantId}`,
        10,
        600_000,
      ))
    )
      return "Please wait before running another preview.";
    const run = await runReclaimPolicy(tenantId, policyId, { actorOid }).catch(
      () => undefined,
    );
    if (!run) return "The dry-run could not be completed.";
    revalidatePath("/app/reclaim/policies");
    revalidatePath(`/app/reclaim/policies/${policyId}`);
    return run.outcome === "dry_run"
      ? ""
      : "The dry-run was skipped. See run history.";
  }

  const scope = policyId
    ? and(
        eq(reclaimPolicies.tenantId, tenantId),
        eq(reclaimPolicies.id, policyId),
      )
    : undefined;
  const result = await withTenant(db, tenantId, async (tx) => {
    await lockTenant(tx, tenantId);
    const policy = scope
      ? await tx.query.reclaimPolicies.findFirst({ where: scope })
      : undefined;
    if (policyId && !policy) return { error: "Policy not found." };
    const audit = (
      action:
        | "reclaim_policy_created"
        | "reclaim_policy_updated"
        | "reclaim_policy_deleted",
      id: string,
    ) =>
      tx
        .insert(auditLog)
        .values({ tenantId, actorOid, action, detail: { policyId: id } });

    if (operation === "delete" && policy && scope) {
      await tx.delete(reclaimPolicies).where(scope);
      await audit("reclaim_policy_deleted", policy.id);
      return { id: null };
    }
    if (operation === "activate" && policy && scope) {
      if (ctx.membership.role !== "owner")
        return { error: "Only an owner can enable approval requests." };
      if (!hasCurrentDryRun(policy))
        return { error: "Run a dry-run for the current settings first." };
      await tx
        .update(reclaimPolicies)
        .set({ mode: "request", updatedByOid: actorOid })
        .where(scope);
      await audit("reclaim_policy_updated", policy.id);
      return { id: policy.id };
    }
    if (operation !== "save") return { error: "Unknown policy action." };
    const ids = (field: string) => {
      const value = data.get(field);
      return typeof value === "string"
        ? value
            .trim()
            .split(/[\s,]+/)
            .filter(Boolean)
        : [];
    };
    const parsed = policyConfig.safeParse({
      enabled: data.has("enabled"),
      rule: data.get("rule"),
      skuIds: ids("skuIds"),
      excludedUserIds: ids("excludedUserIds"),
      excludedGroupIds: ids("excludedGroupIds"),
      maxUsers: data.get("maxUsers"),
    });
    if (!parsed.success)
      return { error: "Check the finding rule, object IDs and maximum users." };
    const config = {
      ...parsed.data,
      excludedGroupIds: [
        ...parsed.data.excludedGroupIds,
        ...(data.has("excludeAdSynced") ? [AD_SYNCED_GROUP] : []),
      ],
    };
    if (policy && scope) {
      await tx
        .update(reclaimPolicies)
        .set({
          ...config,
          mode: "dry_run",
          updatedByOid: actorOid,
          updatedAt: new Date(
            Math.max(Date.now(), policy.updatedAt.getTime() + 1),
          ),
          lastDryRunAt: null,
        })
        .where(scope);
      await audit("reclaim_policy_updated", policy.id);
      return { id: policy.id };
    }
    const [created] = await tx
      .insert(reclaimPolicies)
      .values({
        ...config,
        tenantId,
        createdByOid: actorOid,
        updatedByOid: actorOid,
      })
      .returning({ id: reclaimPolicies.id });
    await audit("reclaim_policy_created", created!.id);
    return { id: created!.id };
  });
  if (result.error) return result.error;
  revalidatePath("/app/reclaim/policies");
  redirect(
    result.id ? `/app/reclaim/policies/${result.id}` : "/app/reclaim/policies",
  );
}
