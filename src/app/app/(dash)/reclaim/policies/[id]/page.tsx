import { and, desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { PolicyForm } from "~/components/workspace/ReclaimPolicyForm";
import { fmtDateTime, fmtMoney } from "~/lib/format";
import { AD_SYNCED_GROUP } from "~/lib/reclaimPolicy";
import { RULE_META } from "~/lib/rules";
import { hasRole, requireFeature } from "~/server/access";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { reclaimPolicies, reclaimPolicyRuns } from "~/server/db/schema";
import { MAX_RECLAIM_USERS, RECLAIM_RULES } from "~/server/reclaim/plan";
import { hasCurrentDryRun } from "~/server/reclaim/policy";
import { loadSkuNames, reclaimNames } from "~/server/reclaim/requests";

export const metadata = { title: "Reclaim policy" };

const OUTCOMES = {
  dry_run: "Dry-run",
  requested: "Request queued",
  nothing_to_do: "No eligible licenses",
  skipped: "Skipped",
  failed: "Failed",
};

const REASONS: Record<string, string> = {
  demo: "Read-only sample workspace",
  disabled: "Policy paused",
  feature_off: "Reclaim unavailable on this plan",
  directory_unavailable: "Microsoft directory was not refreshed",
  usage_report_unavailable: "Microsoft 365 usage report was not refreshed",
  copilot_report_unavailable: "Copilot usage report was not refreshed",
  batch_open: "A request from this policy is still open",
  connection_required: "Connect reclaim write access",
  dry_run_required: "Run a preview for the current settings",
  requester_unavailable: "The requester is no longer an admin or owner",
  group_exclusions_unavailable: "Group exclusions could not be checked",
  group_scope_missing:
    "Grant the connector permission to read group membership",
  group_member_limit: "Excluded groups exceed 20,000 members",
  group_limit: "A policy can exclude up to 10 groups",
  request_failed: "Could not file the request",
  evaluation_failed: "Could not evaluate the policy",
};

export default async function PolicyDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  const ctx = await requireFeature("reclaim");
  const { tenant } = ctx;
  const scope = and(
    eq(reclaimPolicyRuns.tenantId, tenant.id),
    eq(reclaimPolicyRuns.policyId, id),
  );
  const [policy, runs, dryRun, skuName] = await withTenant(
    db,
    tenant.id,
    (session) =>
      Promise.all([
        session.query.reclaimPolicies.findFirst({
          where: and(
            eq(reclaimPolicies.tenantId, tenant.id),
            eq(reclaimPolicies.id, id),
          ),
        }),
        session.query.reclaimPolicyRuns.findMany({
          where: scope,
          orderBy: [desc(reclaimPolicyRuns.finishedAt)],
          limit: 30,
        }),
        session.query.reclaimPolicyRuns.findFirst({
          where: and(scope, eq(reclaimPolicyRuns.outcome, "dry_run")),
          orderBy: [desc(reclaimPolicyRuns.finishedAt)],
        }),
        loadSkuNames(tenant.id, session),
      ]),
  );
  if (!policy) notFound();
  const names = await reclaimNames(
    tenant.id,
    dryRun?.preview.map((entry) => entry.graphUserId) ?? [],
    [],
    true,
  );
  const canEdit = hasRole(ctx, "admin") && !tenant.isDemo && !ctx.user.isDemo;
  const currentPreview = hasCurrentDryRun(policy);
  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-8">
      <Link
        href="/app/reclaim/policies"
        className="text-ink-soft text-sm underline"
      >
        Back to policies
      </Link>
      <header className="space-y-2">
        <h1 className="text-ink text-2xl font-medium tracking-tight text-balance">
          {RULE_META[policy.rule].label}
        </h1>
        <p className="text-ink-soft text-sm">
          {policy.enabled ? "Nightly evaluation" : "Paused"} ·{" "}
          {policy.mode === "request" ? "Approval queue" : "Dry-run"} · Up to{" "}
          {policy.maxUsers} users
          {policy.excludedGroupIds.includes(AD_SYNCED_GROUP) &&
            " · Skips AD-synced accounts"}
        </p>
      </header>
      {canEdit && (
        <div className="flex flex-wrap gap-3">
          <PolicyForm
            policyId={id}
            operation="preview"
            label="Run dry-run now"
          />
          {ctx.membership.role === "owner" &&
            policy.mode === "dry_run" &&
            currentPreview && (
              <PolicyForm
                policyId={id}
                operation="activate"
                label="Enable approval requests"
              />
            )}
        </div>
      )}
      <section className="border-line bg-card space-y-3 rounded-xl border p-4">
        <h2 className="text-ink text-lg font-medium tracking-tight text-balance">
          Latest dry-run
        </h2>
        {dryRun ? (
          <>
            <p className="text-ink-soft text-sm">
              {fmtDateTime(dryRun.finishedAt)} · {dryRun.matchedUsers} matched ·{" "}
              {dryRun.readyUsers} eligible · {dryRun.seats} seats
              {!currentPreview && " · Settings changed since this preview"}
            </p>
            {dryRun.preview.length ? (
              <ul className="divide-line divide-y">
                {dryRun.preview.map((entry) => (
                  <li
                    key={entry.graphUserId}
                    className="grid gap-1 py-2 text-sm wrap-anywhere sm:grid-cols-2"
                  >
                    <span className="text-ink">
                      {names.user(entry.graphUserId).name}
                    </span>
                    <span className="text-ink-soft">
                      {entry.skuIds.map((sku) => skuName(sku)).join(", ")}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-ink-soft text-sm">
                {dryRun.readyUsers
                  ? "This user preview has expired."
                  : "No users were eligible."}
              </p>
            )}
          </>
        ) : (
          <p className="text-ink-soft text-sm">
            Run a dry-run to review eligible users and licenses.
          </p>
        )}
      </section>
      <section className="border-line bg-card space-y-3 rounded-xl border p-4">
        <h2 className="text-ink text-lg font-medium tracking-tight text-balance">
          Run history
        </h2>
        {runs.length ? (
          <ul className="divide-line divide-y">
            {runs.map((run) => (
              <li
                key={run.id}
                className="flex flex-wrap justify-between gap-2 py-2 text-sm"
              >
                <div>
                  <p className="text-ink">
                    {run.batchId ? (
                      <Link
                        className="underline"
                        href={`/app/reclaim/requests/${run.batchId}`}
                      >
                        {OUTCOMES[run.outcome]}
                      </Link>
                    ) : (
                      OUTCOMES[run.outcome]
                    )}
                  </p>
                  <p className="text-ink-soft text-xs">
                    {run.reasonCode
                      ? REASONS[run.reasonCode]
                      : `${run.seats} seats · ${fmtMoney(run.monthlyCents, tenant.currency)}/mo`}
                  </p>
                </div>
                <time
                  dateTime={run.finishedAt.toISOString()}
                  className="text-ink-soft text-xs"
                >
                  {fmtDateTime(run.finishedAt)}
                </time>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-ink-soft text-sm">No runs yet.</p>
        )}
      </section>
      {canEdit && (
        <details className="border-line bg-card rounded-xl border p-4">
          <summary className="text-ink cursor-pointer text-sm font-medium">
            Edit policy
          </summary>
          <div className="mt-4 space-y-4">
            <PolicyForm
              policyId={id}
              policy={policy}
              operation="save"
              label="Save policy"
              rules={[...RECLAIM_RULES]}
              maxUsers={MAX_RECLAIM_USERS}
            />
            <PolicyForm
              policyId={id}
              operation="delete"
              label="Delete policy"
            />
          </div>
        </details>
      )}
    </div>
  );
}
