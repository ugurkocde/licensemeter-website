import Link from "next/link";
import { redirect } from "next/navigation";

import { PolicyForm } from "~/components/workspace/ReclaimPolicyForm";
import { requireFeature } from "~/server/access";
import { MAX_RECLAIM_USERS, RECLAIM_RULES } from "~/server/reclaim/plan";

export const metadata = { title: "New reclaim policy" };

export default async function NewPolicy() {
  const ctx = await requireFeature("reclaim", "admin");
  if (ctx.tenant.isDemo || ctx.user.isDemo) redirect("/app/reclaim/policies");
  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-8">
      <Link
        href="/app/reclaim/policies"
        className="text-ink-soft text-sm underline"
      >
        Back to policies
      </Link>
      <h1 className="text-ink text-2xl font-medium tracking-tight text-balance">
        New reclaim policy
      </h1>
      <PolicyForm
        policyId={null}
        operation="save"
        label="Create policy"
        rules={[...RECLAIM_RULES]}
        maxUsers={MAX_RECLAIM_USERS}
      />
    </div>
  );
}
