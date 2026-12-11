import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Card } from "~/components/ui";
import { ReclaimBatchPill } from "~/components/workspace/ReclaimStatus";
import { ReclaimGroupAssignment } from "~/components/workspace/ReclaimGroupAssignment";
import {
  ReclaimContinue,
  ReclaimDecision,
  ReclaimUndoButton,
  SwitchWorkspaceButton,
} from "~/components/workspace/ReclaimRequests";
import { fmtDateTime, fmtMoney } from "~/lib/format";
import { GUID } from "~/lib/metering";
import { APPROVAL_MODES } from "~/lib/reclaim";
import { hasRole, requireAccess } from "~/server/access";
import { hasFeature } from "~/server/entitlement";
import {
  loadReclaimConnection,
  reclaimReady,
} from "~/server/reclaim/connection";
import {
  loadBatch,
  loadBatchActions,
  loadRequestGroupAssignments,
  loadSkuNames,
  reclaimNames,
} from "~/server/reclaim/requests";
import { RECLAIM_ACTION_LABELS } from "~/lib/reclaimStatus";

export const metadata: Metadata = { title: "Reclaim request" };
// Approving runs the removal in the same request.
export const maxDuration = 300;

export default async function ReclaimRequestPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const stalled = (await searchParams).run === "stalled";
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
  const skuName = await loadSkuNames(ctx.tenant.id);
  const assignments = await loadRequestGroupAssignments(
    ctx.tenant.id,
    actions.map((action) => action.graphUserId),
  );
  const isAdmin = hasRole(ctx, "admin");
  const demo = ctx.tenant.isDemo || ctx.user.isDemo;
  const isRequester = batch.requestedByOid === ctx.user.oid;
  const planIncludesReclaim = hasFeature(ctx.entitlement, "reclaim");
  const pending = batch.status === "pending_approval";
  const needsDifferentApprover = batch.approvalMode === "two_person";
  const now = Date.now();
  const undoReady = reclaimReady(
    await loadReclaimConnection(ctx.tenant.id),
    ctx.tenant.tid,
  );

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

      {stalled && batch.status !== "done" && (
        <p
          role="alert"
          className="bg-gold-soft text-ink rounded-xl p-4 text-sm"
        >
          The request is approved, but LicenseMeter could not start removing
          licenses. Check that reclaim is still connected, then Continue.
        </p>
      )}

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
        {(pending ||
          batch.status === "approved" ||
          batch.status === "running") &&
          isAdmin &&
          !demo && (
            <div className="border-line mt-4 border-t pt-4">
              <p className="text-ink-soft mb-3 text-sm">
                {batch.status === "running"
                  ? "Removal has started. Stopping leaves the users not reached yet as they are; removals already done stay undoable."
                  : !pending
                    ? "Approved, but no license has been removed yet. You can still stop it, or continue below."
                    : !planIncludesReclaim
                      ? "Paused on Free: this request can no longer be approved and is cancelled within a day. You can cancel it now."
                      : isRequester && needsDifferentApprover
                        ? "A different admin or owner approves this request. You can cancel it until then."
                        : "Approving removes the licenses below right away. LicenseMeter checks each user in Microsoft again first and skips anyone whose licenses changed. Each removal can be undone for 14 days."}
              </p>
              <ReclaimDecision
                batchId={batch.id}
                isRequester={isRequester || !pending}
                cancelLabel={
                  batch.status === "running" ? "Stop the rest" : undefined
                }
                canApprove={
                  pending &&
                  planIncludesReclaim &&
                  (!needsDifferentApprover || !isRequester)
                }
                confirmSeats={needsDifferentApprover ? undefined : batch.seats}
              />
            </div>
          )}
      </Card>

      {(batch.status === "approved" || batch.status === "running") && (
        <Card title="Removal">
          <div className="flex flex-col gap-3 text-sm">
            <p className="text-ink-soft">
              {actions.some((a) => a.status === "queued")
                ? "Some users were not reached yet, for example because Microsoft was busy or the run hit its time limit. Continue to remove the rest."
                : "LicenseMeter is removing the licenses. Reload this page in a minute. If a run was cut off, Continue works again 10 minutes after it started."}
            </p>
            {/* An approved request may finish after the plan ends. */}
            {isAdmin && !demo && <ReclaimContinue batchId={batch.id} />}
          </div>
        </Card>
      )}

      {batch.status === "done" && (
        <p className="text-ink-soft -mt-2 text-sm">
          {[
            ["removed", "removed"],
            ["skipped", "skipped"],
            ["failed", "failed"],
          ]
            .map(([status, label]) => {
              const n = actions.filter((a) => a.status === status).length;
              return n > 0 ? `${n} ${label}` : null;
            })
            .filter(Boolean)
            .join(", ")}
          . Savings from removed licenses are in the savings ledger.
        </p>
      )}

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
                  {(a.removed
                    ? a.licenses.filter((l) =>
                        a.removed!.some(
                          (r) =>
                            r.skuId.toLowerCase() === l.skuId.toLowerCase(),
                        ),
                      )
                    : a.licenses
                  )
                    .map((l) => skuName(l.skuId, l.name))
                    .join(", ")}
                </p>
                {assignments.get(a.graphUserId)?.map((license) => (
                  <div key={license.skuId} className="mt-2 space-y-1">
                    <p className="text-ink-soft text-xs">
                      {skuName(license.skuId)} · Current group assignment
                    </p>
                    <ReclaimGroupAssignment
                      groupKinds={license.groupKinds}
                      directAndGroup={license.directAndGroup}
                    />
                  </div>
                ))}
                {a.error && (
                  <p
                    className={`mt-1 text-xs ${a.status === "failed" || a.status === "restore_failed" ? "text-danger-text" : "text-ink-soft"}`}
                  >
                    {a.error}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 flex-col gap-1 sm:items-end">
                <span className="tnum text-ink">
                  {fmtMoney(a.monthlyCents, batch.currency)}/mo
                </span>
                <span
                  className={`text-xs ${a.status === "removed" ? "text-good-text font-medium" : a.status === "failed" ? "text-danger-text font-medium" : "text-ink-faint"}`}
                >
                  {RECLAIM_ACTION_LABELS[a.status]}
                  {a.executedAt && a.status === "removed"
                    ? ` ${fmtDateTime(a.executedAt)}`
                    : ""}
                </span>
                {a.status === "removed" &&
                  a.undoUntil &&
                  a.undoUntil.getTime() > now &&
                  isAdmin &&
                  !demo &&
                  undoReady && (
                    <ReclaimUndoButton
                      actionId={a.id}
                      daysLeft={Math.max(
                        1,
                        Math.ceil((a.undoUntil.getTime() - now) / 86_400_000),
                      )}
                    />
                  )}
                {a.status === "restored" && a.undoneAt && (
                  <span className="text-ink-faint text-xs">
                    Restored {fmtDateTime(a.undoneAt)}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
