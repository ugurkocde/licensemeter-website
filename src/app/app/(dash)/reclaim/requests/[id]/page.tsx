import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Card } from "~/components/ui";
import { ReclaimBatchPill } from "~/components/workspace/ReclaimStatus";
import {
  ReclaimDecision,
  SwitchWorkspaceButton,
} from "~/components/workspace/ReclaimRequests";
import { fmtDateTime, fmtMoney } from "~/lib/format";
import { GUID } from "~/lib/metering";
import { APPROVAL_MODES } from "~/lib/reclaim";
import { hasRole, requireAccess } from "~/server/access";
import { hasFeature } from "~/server/entitlement";
import {
  loadBatch,
  loadBatchActions,
  reclaimNames,
} from "~/server/reclaim/requests";
import { RECLAIM_ACTION_LABELS } from "~/lib/reclaimStatus";

export const metadata: Metadata = { title: "Reclaim request" };

export default async function ReclaimRequestPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireAccess("viewer");
  const { id } = await params;
  if (!GUID.test(id)) notFound();
  const batch = await loadBatch(ctx.tenant.id, id);
  if (!batch) {
    // The approval email names its workspace. When another workspace is
    // active, offer to switch, if this person belongs to that workspace.
    const wanted = (await searchParams).workspace;
    const other = ctx.workspaces.find(
      (w) => w.id === wanted && w.id !== ctx.tenant.id,
    );
    if (!other) notFound();
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-4 pb-8">
        <Card title="Reclaim request">
          <div className="flex flex-col gap-3 text-sm">
            <p className="text-ink-soft">
              This request belongs to the workspace{" "}
              <strong className="text-ink">{other.name}</strong>.
            </p>
            <div>
              <SwitchWorkspaceButton tenantId={other.id} name={other.name} />
            </div>
          </div>
        </Card>
      </div>
    );
  }
  const actions = await loadBatchActions(ctx.tenant.id, id);
  const names = await reclaimNames(
    ctx.tenant.id,
    actions.map((a) => a.graphUserId),
    [batch.requestedByOid, batch.decidedByOid ?? ""].filter(Boolean),
  );
  const isAdmin = hasRole(ctx, "admin");
  const demo = ctx.tenant.isDemo || ctx.user.isDemo;
  const isRequester = batch.requestedByOid === ctx.user.oid;
  const pending = batch.status === "pending_approval";

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 pb-8">
      <header className="flex flex-col gap-2">
        <Link href="/app/reclaim" className="text-ink-soft text-sm underline">
          Back to reclaim
        </Link>
        <h1 className="text-ink flex flex-wrap items-center gap-3 text-2xl font-semibold tracking-tight">
          Reclaim request <ReclaimBatchPill status={batch.status} />
        </h1>
        <p className="text-ink-soft text-sm">
          {batch.seats} license{batch.seats === 1 ? "" : "s"} from{" "}
          {actions.length} user{actions.length === 1 ? "" : "s"},{" "}
          {fmtMoney(batch.monthlyCents, batch.currency)} a month. Requested by{" "}
          {names.member(batch.requestedByOid)} on {fmtDateTime(batch.createdAt)}
          .
        </p>
      </header>

      <Card title="Decision">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-ink-faint">Approval rule</dt>
          <dd className="text-ink">
            {APPROVAL_MODES[batch.approvalMode].label}
          </dd>
          {batch.decidedAt && (
            <>
              <dt className="text-ink-faint">
                {batch.status === "rejected"
                  ? "Rejected by"
                  : batch.status === "cancelled"
                    ? "Cancelled"
                    : "Approved by"}
              </dt>
              <dd className="text-ink">
                {batch.decidedByOid
                  ? `${names.member(batch.decidedByOid)}, `
                  : // Expired, or reclaim was disconnected.
                    "Automatically, "}
                {fmtDateTime(batch.decidedAt)}
              </dd>
            </>
          )}
        </dl>
        {(pending || batch.status === "approved") && isAdmin && !demo && (
          <div className="border-line mt-4 border-t pt-4">
            <p className="text-ink-soft mb-3 text-sm">
              {!pending
                ? "Approved, but no license has been removed yet. You can still stop it."
                : isRequester
                  ? "A different admin or owner approves this request. You can cancel it until then."
                  : "Approving lets LicenseMeter remove the licenses below. It checks each user in Microsoft again first."}
            </p>
            <ReclaimDecision
              batchId={batch.id}
              isRequester={isRequester || !pending}
              canApprove={pending && hasFeature(ctx.entitlement, "reclaim")}
            />
          </div>
        )}
      </Card>

      <Card title="Users">
        <ul className="divide-line -my-2 divide-y">
          {actions.map((a) => (
            <li
              key={a.id}
              className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-6"
            >
              <div className="min-w-0">
                <p className="text-ink font-medium break-all">
                  {names.user(a.graphUserId).name}
                </p>
                {names.user(a.graphUserId).upn && (
                  <p className="text-ink-faint text-xs break-all">
                    {names.user(a.graphUserId).upn}
                  </p>
                )}
                <p className="text-ink-soft mt-1">
                  {a.licenses.map((l) => l.name).join(", ")}
                </p>
                {a.error && (
                  <p className="text-danger-text mt-1 text-xs">{a.error}</p>
                )}
              </div>
              <div className="flex shrink-0 flex-col gap-1 sm:items-end">
                <span className="tnum text-ink">
                  {fmtMoney(a.monthlyCents, batch.currency)}/mo
                </span>
                <span className="text-ink-faint text-xs">
                  {RECLAIM_ACTION_LABELS[a.status]}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
