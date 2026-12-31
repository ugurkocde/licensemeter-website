"use client";

import { useActionState } from "react";

import { changePolicy } from "~/app/app/(dash)/reclaim/policies/actions";
import { Button } from "~/components/ui";
import { AD_SYNCED_GROUP } from "~/lib/reclaimPolicy";
import { RULE_META } from "~/lib/rules";
import type { ReclaimPolicy } from "~/server/reclaim/policyRuns";

type Props = {
  policyId: string | null;
  operation: "save" | "preview" | "activate" | "delete";
};

const fieldClass =
  "border-line bg-surface text-ink w-full rounded-lg border px-3 py-2";

export function PolicyForm({
  policyId,
  operation,
  label,
  policy,
  rules,
  maxUsers,
}: Props & {
  label: string;
  policy?: ReclaimPolicy;
  rules?: ReclaimPolicy["rule"][];
  maxUsers?: number;
}) {
  const [message, action, pending] = useActionState(
    changePolicy.bind(null, policyId),
    "",
  );
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="operation" value={operation} />
      {operation === "save" && (
        <div className="text-ink flex flex-col gap-4 text-sm">
          <label className="grid gap-1">
            Finding rule
            <select
              name="rule"
              defaultValue={policy?.rule}
              className={fieldClass}
            >
              {rules?.map((rule) => (
                <option key={rule} value={rule}>
                  {RULE_META[rule].label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            Maximum users per run
            <input
              name="maxUsers"
              type="number"
              min={1}
              max={maxUsers}
              required
              defaultValue={policy?.maxUsers ?? maxUsers}
              className={fieldClass}
            />
          </label>
          {(
            [
              ["skuIds", "SKU IDs", "Leave blank to include all licenses."],
              [
                "excludedUserIds",
                "Excluded user object IDs",
                "Users with these IDs will be skipped.",
              ],
              [
                "excludedGroupIds",
                "Excluded group object IDs",
                "Up to 10 groups. Members are skipped when the connector can verify every group.",
              ],
            ] as const
          ).map(([field, title, hint]) => (
            <label key={field} className="grid gap-1">
              {title}
              <span className="text-ink-soft text-xs">
                {hint} Separate IDs with a comma or a new line.
              </span>
              <textarea
                name={field}
                rows={2}
                defaultValue={policy?.[field]
                  .filter((id) => id !== AD_SYNCED_GROUP)
                  .join("\n")}
                className={fieldClass}
              />
            </label>
          ))}
          <label className="flex items-start gap-2">
            <input
              name="excludeAdSynced"
              type="checkbox"
              className="mt-1"
              defaultChecked={policy?.excludedGroupIds.includes(
                AD_SYNCED_GROUP,
              )}
            />
            <span>
              Skip accounts synced from on-premises Active Directory
              <span className="text-ink-soft block text-xs">
                Their sign-ins to a domain controller are not visible in
                Microsoft 365.
              </span>
            </span>
          </label>
          <label className="flex items-center gap-2">
            <input
              name="enabled"
              type="checkbox"
              defaultChecked={policy?.enabled ?? true}
            />
            Evaluate nightly
          </label>
          <p className="text-ink-soft">
            Saving starts the policy in dry-run mode.
          </p>
        </div>
      )}
      <Button
        type="submit"
        disabled={pending}
        variant={operation === "save" ? "primary" : "secondary"}
      >
        {pending ? "Working…" : label}
      </Button>
      {message && (
        <p role="status" className="text-danger-text text-sm">
          {message}
        </p>
      )}
    </form>
  );
}
