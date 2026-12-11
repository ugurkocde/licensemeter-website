import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Card, Pill } from "~/components/ui";
import { ReclaimRequestForm } from "~/components/workspace/ReclaimRequests";
import { ReclaimGroupAssignment } from "~/components/workspace/ReclaimGroupAssignment";
import { fmtMoney } from "~/lib/format";
import { GUID } from "~/lib/metering";
import { APPROVAL_MODES } from "~/lib/reclaim";
import { requireAccess } from "~/server/access";
import { hasFeature } from "~/server/entitlement";
import {
  loadReclaimConnection,
  reclaimReady,
} from "~/server/reclaim/connection";
import {
  BLOCK_REASONS,
  MAX_RECLAIM_USERS,
  MAX_SELECTED,
  planLicenseCounts,
  planTotals,
  type LicenseCheck,
} from "~/server/reclaim/plan";
import { loadReclaimPlan } from "~/server/reclaim/requests";

export const metadata: Metadata = { title: "Request reclaim" };
// Under one-admin approval, filing the request runs the removal.
export const maxDuration = 300;

const LicenseLine = ({ license }: { license: LicenseCheck }) => (
  <li className="flex flex-wrap items-baseline gap-x-2">
    <span
      className={
        license.state === "direct" ? "text-ink" : "text-ink-faint line-through"
      }
    >
      {license.name}
    </span>
    {license.state === "group" && (
      <div className="basis-full py-1">
        <ReclaimGroupAssignment
          groupKinds={license.groupKinds}
          directAndGroup={license.directAndGroup}
        />
      </div>
    )}
    {license.state === "gone" && (
      <span className="text-ink-soft text-xs">no longer assigned</span>
    )}
    {license.state === "unknown" && (
      <span className="text-ink-soft text-xs">
        assignment not known yet, not reclaimable here
      </span>
    )}
  </li>
);

export default async function NewReclaimPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireAccess("admin");
  if (!hasFeature(ctx.entitlement, "reclaim") || ctx.tenant.isDemo)
    redirect("/app/reclaim");
  const connection = await loadReclaimConnection(ctx.tenant.id);
  if (!reclaimReady(connection, ctx.tenant.tid)) redirect("/app/reclaim");
  const sp = await searchParams;
  const raw = Array.isArray(sp.id) ? sp.id : sp.id ? [sp.id] : [];
  const valid = raw.filter((id) => GUID.test(id));
  const ids = valid.slice(0, MAX_SELECTED);
  const cut = valid.length - ids.length;
  const plan = await loadReclaimPlan(ctx.tenant, ids);
  const totals = planTotals(plan);
  const licenseCounts = planLicenseCounts(plan);
  const otherRule = plan.rejected.filter((r) => r.reason === "rule").length;
  const closed = plan.rejected.filter((r) => r.reason === "closed").length;
  const currency = ctx.tenant.currency;
  const singleAdmin = connection.approvalMode === "single_admin";
  const tooMany = totals.users > MAX_RECLAIM_USERS;

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 pb-8">
      <header className="flex flex-col gap-2">
        <Link href="/app/findings" className="text-ink-soft text-sm underline">
          Back to findings
        </Link>
        <h1 className="text-ink text-2xl font-semibold tracking-tight">
          Request reclaim
        </h1>
        <p className="text-ink-soft text-sm leading-relaxed">
          LicenseMeter removes only licenses assigned directly to these users.
          Right before removing, it checks each user again in Microsoft and
          skips anyone whose licenses changed. Every removal can be undone for
          14 days.
        </p>
      </header>

      {plan.candidates.length === 0 ? (
        <Card title="Nothing to reclaim">
          <p className="text-ink-soft text-sm">
            {ids.length === 0
              ? "Select findings on the Findings page first."
              : plan.rejected.every((r) => r.reason === "closed")
                ? "The selected findings are no longer open."
                : "None of the selected findings is an open, per-user Microsoft 365 license finding."}
          </p>
        </Card>
      ) : (
        <>
          <section
            aria-label="Summary"
            className="grid grid-cols-1 gap-3 sm:grid-cols-3"
          >
            {[
              ["Users", String(totals.users)],
              ["Licenses to remove", String(totals.seats)],
              ["Monthly savings", fmtMoney(totals.monthlyCents, currency)],
            ].map(([label, value]) => (
              <div
                key={label}
                className="border-line bg-card shadow-card rounded-2xl border px-5 py-4"
              >
                <p className="text-ink-faint text-xs tracking-[0.14em] uppercase">
                  {label}
                </p>
                <p className="tnum text-ink mt-1 text-2xl font-semibold">
                  {value}
                </p>
              </div>
            ))}
          </section>

          <Card title="Users">
            <ul className="divide-line -my-2 divide-y">
              {plan.candidates.map((c) => (
                <li
                  key={c.graphUserId}
                  className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-6"
                >
                  <div className="min-w-0">
                    <p className="text-ink font-medium break-all">
                      {c.displayName ?? c.upn}
                    </p>
                    {c.displayName && (
                      <p className="text-ink-faint text-xs break-all">
                        {c.upn}
                      </p>
                    )}
                    <ul className="mt-1 flex flex-col gap-0.5">
                      {c.licenses.map((l) => (
                        <LicenseLine key={l.skuId} license={l} />
                      ))}
                    </ul>
                    {c.blocked && (
                      <p className="text-ink-soft mt-1 text-xs">
                        {BLOCK_REASONS[c.blocked]}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 sm:text-right">
                    {c.blocked ? (
                      <Pill tone="slate">Not reclaimable</Pill>
                    ) : (
                      <span className="tnum text-ink">
                        {fmtMoney(c.monthlyCents, currency)}/mo
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {otherRule > 0 && (
              <p className="text-ink-soft border-line mt-3 border-t pt-3 text-xs">
                {otherRule === 1
                  ? "1 selected finding is"
                  : `${otherRule} selected findings are`}{" "}
                not about a user&rsquo;s Microsoft 365 license (for example
                unused purchased seats or other vendors) and{" "}
                {otherRule === 1 ? "stays" : "stay"} as{" "}
                {otherRule === 1 ? "it is" : "they are"}.
              </p>
            )}
            {closed > 0 && (
              <p className="text-ink-soft border-line mt-3 border-t pt-3 text-xs">
                {closed === 1
                  ? "1 selected finding is"
                  : `${closed} selected findings are`}{" "}
                no longer open and {closed === 1 ? "is" : "are"} left out.
              </p>
            )}
            {cut > 0 && (
              <p className="text-ink-soft border-line mt-3 border-t pt-3 text-xs">
                Only the first {MAX_SELECTED} selected findings are included.
              </p>
            )}
          </Card>

          {totals.users > 0 && (
            <Card title="Confirm">
              <div className="flex flex-col gap-4 text-sm">
                <p className="bg-gold-soft text-ink rounded-xl p-3">
                  Removing an Exchange Online license starts Microsoft&rsquo;s
                  30-day countdown before the mailbox is deleted. Undo here
                  within 14 days restores the license and the mailbox with it.
                </p>
                <p className="text-ink">
                  Licenses to remove:{" "}
                  <strong className="font-medium">
                    {licenseCounts
                      .map(({ name, count }) => `${count} ${name}`)
                      .join(", ")}
                  </strong>
                  .
                </p>
                <p className="text-ink-soft">
                  Approval rule: {APPROVAL_MODES[connection.approvalMode].label}
                  .{" "}
                  {singleAdmin
                    ? "You confirm the removal yourself."
                    : "A different admin or owner approves the request before anything changes. They get an email."}
                </p>
                {tooMany ? (
                  <p role="alert" className="text-danger-text">
                    Select at most {MAX_RECLAIM_USERS} users per request.
                  </p>
                ) : (
                  <ReclaimRequestForm
                    findingIds={ids}
                    seats={totals.seats}
                    singleAdmin={singleAdmin}
                  />
                )}
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
