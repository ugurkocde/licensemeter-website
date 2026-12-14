import { desc, eq } from "drizzle-orm";
import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { ButtonLink } from "~/components/ui";
import { fmtDateTime, fmtMoney } from "~/lib/format";
import { RULE_META } from "~/lib/rules";
import { hasRole, requireFeature } from "~/server/access";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { reclaimPolicies, reclaimPolicyRuns } from "~/server/db/schema";
import { loadSkuNames } from "~/server/reclaim/requests";
import styles from "./policy.module.css";

export const metadata = { title: "Reclaim policies" };

export default async function PolicyList() {
  const ctx = await requireFeature("reclaim");
  const { tenant } = ctx;
  const [policies, runs, skuName] = await withTenant(db, tenant.id, (session) =>
    Promise.all([
      session.query.reclaimPolicies.findMany({
        where: eq(reclaimPolicies.tenantId, tenant.id),
        orderBy: [desc(reclaimPolicies.createdAt)],
      }),
      session
        .selectDistinctOn([reclaimPolicyRuns.policyId], {
          policyId: reclaimPolicyRuns.policyId,
          finishedAt: reclaimPolicyRuns.finishedAt,
          seats: reclaimPolicyRuns.seats,
          monthlyCents: reclaimPolicyRuns.monthlyCents,
        })
        .from(reclaimPolicyRuns)
        .where(eq(reclaimPolicyRuns.tenantId, tenant.id))
        .orderBy(
          reclaimPolicyRuns.policyId,
          desc(reclaimPolicyRuns.finishedAt),
        ),
      loadSkuNames(tenant.id, session),
    ]),
  );
  const latest = new Map(runs.map((run) => [run.policyId, run]));
  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-8">
      <Link href="/app/reclaim" className="text-ink-soft text-sm underline">
        Back to reclaim
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-ink text-2xl font-medium tracking-tight text-balance">
          Reclaim policies
        </h1>
        {hasRole(ctx, "admin") && !tenant.isDemo && !ctx.user.isDemo && (
          <ButtonLink href="/app/reclaim/policies/new" variant="primary">
            New policy
          </ButtonLink>
        )}
      </div>
      {policies.length ? (
        <ul className="grid gap-2">
          {policies.map((policy) => {
            const run = latest.get(policy.id);
            return (
              <li key={policy.id}>
                <Link
                  href={`/app/reclaim/policies/${policy.id}`}
                  className={`${styles.row} bg-subtle text-ink rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2`}
                >
                  <span className="bg-brand-soft text-brand-deep w-fit rounded-full px-2.5 py-1 text-xs font-medium">
                    {!policy.enabled
                      ? "Paused"
                      : policy.mode === "dry_run"
                        ? "Dry-run"
                        : "Approval queue"}
                  </span>
                  <span className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-sm font-medium">
                      {RULE_META[policy.rule].label}
                    </span>
                    <span className="text-ink-soft text-sm wrap-anywhere">
                      {policy.skuIds.length
                        ? policy.skuIds
                            .slice(0, 3)
                            .map((sku) => skuName(sku))
                            .join(", ")
                        : "All licenses"}
                      {policy.skuIds.length > 3 &&
                        ` +${policy.skuIds.length - 3}`}
                    </span>
                  </span>
                  <span className="text-ink-soft text-xs">
                    {run ? (
                      <>
                        <span className="block">
                          {fmtDateTime(run.finishedAt)}
                        </span>
                        <span className="text-ink text-sm">
                          {run.seats} seats ·{" "}
                          {fmtMoney(run.monthlyCents, tenant.currency)}/mo
                        </span>
                      </>
                    ) : (
                      "No runs yet"
                    )}
                  </span>
                  <span
                    aria-hidden
                    className={`${styles.arrow} bg-brand-strong text-white`}
                  >
                    <ArrowRight size={16} />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="bg-subtle text-ink-soft rounded-xl p-5 text-sm text-pretty">
          A policy starts with a dry-run so you can review its matches. After an
          owner enables requests, matching licenses go to the approval queue.
        </p>
      )}
    </div>
  );
}
