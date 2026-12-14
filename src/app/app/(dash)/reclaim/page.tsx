import type { Metadata } from "next";
import Link from "next/link";

import { Card, Pill } from "~/components/ui";
import { PausedNotice } from "~/components/workspace/Downgrade";
import { ReclaimBatchPill } from "~/components/workspace/ReclaimStatus";
import { ReclaimUndoButton } from "~/components/workspace/ReclaimRequests";
import {
  FeatureLockPanel,
  PlanBadge,
} from "~/components/workspace/FeatureLock";
import {
  ReclaimApprovalModeForm,
  ReclaimByoForm,
  ReclaimConsentButton,
  ReclaimDisconnectButton,
  ReclaimVerifyButton,
} from "~/components/workspace/ReclaimSetup";
import { isComingSoon } from "~/components/billing/billingView";
import { byoConnectorEnabled } from "~/env";
import { fmtDate, fmtMoney } from "~/lib/format";
import { APPROVAL_MODES, RECLAIM_DOCS, RECLAIM_ROLE } from "~/lib/reclaim";
import { and, eq, inArray, isNotNull } from "drizzle-orm";

import { hasRole, requireAccess } from "~/server/access";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { memberships } from "~/server/db/schema";
import { hasFeature } from "~/server/entitlement";
import {
  loadReclaimConnection,
  reclaimReady,
  type ReclaimConnectionRow,
} from "~/server/reclaim/connection";
import { RECLAIM_ERRORS, reclaimConfigured } from "~/server/reclaim/graph";
import { listUndoable } from "~/server/reclaim/undo";
import {
  listBatches,
  loadSkuNames,
  reclaimNames,
  type BatchRow,
} from "~/server/reclaim/requests";

export const metadata: Metadata = { title: "One-click reclaim" };
// An undo runs in the same request: a token, two reads and one write.
export const maxDuration = 300;

const ERRORS: Record<string, string> = {
  ...RECLAIM_ERRORS,
  invalid_state:
    "This consent request expired or was already used. Start it again from this page.",
  owner_required:
    "Only a workspace Owner can grant LicenseMeter write access to licenses, in the same browser session that started it.",
  demo: "The sample workspace does not change licenses.",
  plan_required: "One-click reclaim is included in the Pro plan.",
  microsoft_first: "Connect Microsoft 365 to this workspace first.",
  byo_connected:
    "This workspace uses your own app registration. Disconnect it before switching to LicenseMeter's app.",
  consent_declined: "Microsoft consent was declined. Nothing was connected.",
  wrong_tenant:
    "Approve consent for the Microsoft tenant connected to this workspace.",
  rate_limited: "Please wait a moment before connecting again.",
};

/** What the reclaim app can and cannot do, shown before anyone connects it. */
const Scope = () => (
  <ul className="text-ink-soft list-disc space-y-1.5 pl-5 text-sm">
    <li>
      Uses a separate Microsoft app with one application permission,{" "}
      <code className="text-ink text-xs">{RECLAIM_ROLE}</code>. Your Microsoft
      365 connector keeps its read-only permissions.
    </li>
    <li>
      Removes only licenses assigned directly to a user. Licenses a user gets
      through a group stay as they are and are shown as not reclaimable.
    </li>
    <li>
      Never edits users, groups, mailboxes or files, and never changes anything
      without an approved request. Every change is written to the audit log.
    </li>
    <li>
      A removal can be undone for 14 days, with the same disabled service plans
      the user had before.
    </li>
  </ul>
);

type UndoRow = Awaited<ReturnType<typeof listUndoable>>[number];

/** Removals that can still be undone, with the days left. */
const Undoable = ({
  rows,
  canUndo,
  now,
  userName,
  skuName,
}: {
  rows: UndoRow[];
  canUndo: boolean;
  now: number;
  /** Looked up from the synced directory; never stored with the removal. */
  userName: (graphUserId: string) => string;
  skuName: (skuId: string, stored?: string) => string;
}) => (
  <ul className="divide-line -my-2 divide-y">
    {rows.map((a) => (
      <li
        key={a.id}
        className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-4"
      >
        <span className="min-w-0">
          <span className="text-ink block font-medium break-all">
            {userName(a.graphUserId)}
          </span>
          <span className="text-ink-faint block text-xs">
            {a.licenses.map((l) => skuName(l.skuId, l.name)).join(", ")},
            removed {fmtDate(a.executedAt)}
          </span>
        </span>
        {canUndo && a.undoUntil && (
          <ReclaimUndoButton
            actionId={a.id}
            daysLeft={Math.max(
              1,
              Math.ceil((a.undoUntil.getTime() - now) / 86_400_000),
            )}
          />
        )}
      </li>
    ))}
  </ul>
);

/** Pending requests first, then the latest decisions and runs. */
const Requests = ({
  batches,
  requester,
}: {
  batches: BatchRow[];
  requester: (oid: string) => string | null;
}) => {
  const sorted = [...batches].sort(
    (a, b) =>
      Number(b.status === "pending_approval") -
        Number(a.status === "pending_approval") ||
      b.createdAt.getTime() - a.createdAt.getTime(),
  );
  return (
    <ul className="divide-line -my-2 divide-y">
      {sorted.map((b) => (
        <li key={b.id}>
          <Link
            href={`/app/reclaim/requests/${b.id}`}
            className="hover:bg-subtle -mx-2 flex flex-col gap-1 rounded-lg px-2 py-3 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-4"
          >
            <span className="min-w-0">
              <span className="text-ink font-medium">
                {b.seats} license{b.seats === 1 ? "" : "s"},{" "}
                {fmtMoney(b.monthlyCents, b.currency)}/mo
              </span>
              <span className="text-ink-faint block text-xs">
                {requester(b.requestedByOid)}, {fmtDate(b.createdAt)}
              </span>
            </span>
            <ReclaimBatchPill status={b.status} />
          </Link>
        </li>
      ))}
    </ul>
  );
};

const StatusPill = ({
  connection,
  ready,
}: {
  connection: ReclaimConnectionRow | null;
  ready: boolean;
}) =>
  ready ? (
    <Pill tone="good">Connected</Pill>
  ) : connection ? (
    <Pill tone="gold">Consent pending</Pill>
  ) : (
    <Pill tone="slate">Not connected</Pill>
  );

export default async function ReclaimPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireAccess("viewer");
  const sp = await searchParams;
  const error =
    typeof sp.error === "string" && Object.hasOwn(ERRORS, sp.error)
      ? ERRORS[sp.error]
      : null;
  const connection = await loadReclaimConnection(ctx.tenant.id);
  const batches = await listBatches(ctx.tenant.id);
  const undoable = await listUndoable(ctx.tenant.id);
  // Undo needs working write access, on any plan.
  const undoReady = reclaimReady(connection, ctx.tenant.tid);
  const now = Date.now();
  const skuName = await loadSkuNames(ctx.tenant.id);
  const names = await reclaimNames(
    ctx.tenant.id,
    undoable.map((a) => a.graphUserId),
    batches.map((b) => b.requestedByOid),
  );
  // Two-person approval needs a second admin or owner who has signed in.
  const approvers = (
    await withTenant(db, ctx.tenant.id, (session) =>
      session
        .select({ id: memberships.id })
        .from(memberships)
        .where(
          and(
            eq(memberships.tenantId, ctx.tenant.id),
            inArray(memberships.role, ["owner", "admin"]),
            isNotNull(memberships.oid),
          ),
        ),
    )
  ).length;
  const isOwner = hasRole(ctx, "owner");
  const isAdmin = hasRole(ctx, "admin");
  const demo = ctx.tenant.isDemo || ctx.user.isDemo;

  if (!hasFeature(ctx.entitlement, "reclaim"))
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-6 pb-8">
        {(connection !== null || batches.length > 0 || undoable.length > 0) && (
          <PausedNotice>
            New reclaim requests and approvals pause. Requests waiting for
            approval are cancelled within a day; approved requests can still
            finish. Every removal stays undoable for 14 days, and write access
            can be disconnected at any time.
          </PausedNotice>
        )}
        <FeatureLockPanel
          feature="reclaim"
          overQuantity={ctx.entitlement.state === "overQuantity"}
        />
        {isComingSoon("reclaim") && (
          <p className="bg-gold-soft text-ink rounded-xl p-3 text-sm">
            Coming soon: connecting write access is available now. Requesting,
            approving and undoing removals arrive with the next release.
          </p>
        )}
        <Card title="How it works">
          <Scope />
        </Card>
        {undoable.length > 0 && (
          <Card title="Undo available">
            <p className="text-ink-soft mb-3 text-sm">
              {undoReady
                ? "Removals stay undoable for 14 days on every plan, as long as reclaim stays connected and a seat is free."
                : "Reclaim write access is not connected, so these removals cannot be undone here. Assign the licenses again in the Microsoft 365 admin center, or reconnect reclaim."}
            </p>
            <Undoable
              rows={undoable}
              canUndo={isAdmin && !demo && undoReady}
              now={now}
              userName={(id) => names.user(id).name}
              skuName={skuName}
            />
          </Card>
        )}
        {batches.length > 0 && (
          <Card title="Requests">
            <Requests batches={batches} requester={names.member} />
          </Card>
        )}
        {/* Write access from an earlier plan can always be taken away. */}
        {connection && isAdmin && !demo && (
          <Card title="Existing connection">
            <p className="text-ink-soft mb-2 text-sm">
              New requests and approvals pause while your plan does not include
              reclaim; requests already approved can still finish. You can
              remove write access at any time.
            </p>
            <ReclaimDisconnectButton />
          </Card>
        )}
      </div>
    );

  const ready = reclaimReady(connection, ctx.tenant.tid);
  const managed = reclaimConfigured();
  const byo = byoConnectorEnabled();
  const tid = ctx.tenant.tid;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 pb-8">
      <header className="flex flex-col gap-2">
        <h1 className="text-ink flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
          One-click reclaim <PlanBadge feature="reclaim" />
        </h1>
        <p className="text-ink-soft text-sm leading-relaxed">
          Remove unused Microsoft 365 licenses from LicenseMeter, with approval
          and a 14-day undo, instead of running PowerShell. Reclaim is opt-in
          and uses its own Microsoft app, so connecting it is a separate
          decision from connecting Microsoft 365.
        </p>
        <Link
          href="/app/reclaim/policies"
          className="text-brand-deep w-fit text-sm font-medium underline"
        >
          Reclaim policies
        </Link>
        {isComingSoon("reclaim") && (
          <p className="bg-gold-soft text-ink rounded-xl p-3 text-sm">
            Coming soon: you can connect write access now. Requesting, approving
            and undoing removals arrive with the next release.
          </p>
        )}
      </header>

      {error && (
        <p
          role="alert"
          className="bg-danger-soft text-danger-text rounded-xl p-4 text-sm"
        >
          {error}
        </p>
      )}
      {sp.connected === "1" && ready && (
        <p
          role="status"
          className="bg-good-soft text-good-text rounded-xl p-4 text-sm"
        >
          Reclaim is connected. Microsoft granted {RECLAIM_ROLE} and nothing
          else.
        </p>
      )}

      <Card
        title="Write access"
        badge={<StatusPill connection={connection} ready={ready} />}
      >
        {demo ? (
          <p className="text-ink-soft text-sm">
            The sample workspace does not change licenses. Connect your own
            tenant to set up reclaim.
          </p>
        ) : !tid ? (
          <p className="text-ink-soft text-sm">
            Connect Microsoft 365 first, then come back here.{" "}
            <Link className="underline" href="/app/connectors">
              Open connectors
            </Link>
          </p>
        ) : ready ? (
          <div className="flex flex-col gap-3 text-sm">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt className="text-ink-faint">App</dt>
              <dd className="text-ink">
                {connection.mode === "managed"
                  ? "LicenseMeter reclaim app"
                  : "Your own app registration"}
                {connection.mode === "byo" && connection.appClientId && (
                  <span className="text-ink-soft ml-2 font-mono text-xs">
                    {connection.appClientId}
                  </span>
                )}
              </dd>
              <dt className="text-ink-faint">Permission</dt>
              <dd className="text-ink font-mono text-xs leading-5">
                {RECLAIM_ROLE}
              </dd>
              <dt className="text-ink-faint">Connected</dt>
              <dd className="text-ink">{fmtDate(connection.consentedAt)}</dd>
              {connection.secretExpiresAt && (
                <>
                  <dt className="text-ink-faint">Credential expires</dt>
                  <dd className="text-ink">
                    {fmtDate(connection.secretExpiresAt)}
                  </dd>
                </>
              )}
            </dl>
          </div>
        ) : !isOwner ? (
          <p className="text-ink-soft text-sm">
            A workspace Owner connects reclaim. Ask an Owner to open this page.
          </p>
        ) : (
          <div className="flex flex-col gap-5 text-sm">
            {managed && (
              <section className="flex flex-col gap-2">
                <h3 className="text-ink font-medium">
                  Use LicenseMeter&rsquo;s reclaim app
                </h3>
                <p className="text-ink-soft">
                  A Global Administrator or Privileged Role Administrator
                  approves the app in Microsoft. It asks for {RECLAIM_ROLE}{" "}
                  only.
                </p>
                <div className="flex flex-wrap items-start gap-3">
                  <ReclaimConsentButton
                    label={
                      connection
                        ? "Approve again in Microsoft"
                        : "Approve in Microsoft"
                    }
                  />
                  {connection?.mode === "managed" && <ReclaimVerifyButton />}
                </div>
                {connection?.lastVerifyError &&
                  RECLAIM_ERRORS[connection.lastVerifyError] && (
                    <p className="text-ink-soft text-xs">
                      Last check: {RECLAIM_ERRORS[connection.lastVerifyError]}
                    </p>
                  )}
              </section>
            )}
            {byo && (
              <details
                className="border-line rounded-xl border p-4"
                open={!managed}
              >
                <summary className="text-ink cursor-pointer font-medium">
                  Use your own app registration
                </summary>
                <div className="mt-3 flex flex-col gap-3">
                  <ol className="text-ink-soft list-decimal space-y-1 pl-5">
                    <li>
                      In Microsoft Entra, register a new single-tenant app. Do
                      not reuse the app of your Microsoft 365 connector.
                    </li>
                    <li>
                      Add the Microsoft Graph application permission{" "}
                      <code className="text-ink text-xs">{RECLAIM_ROLE}</code>{" "}
                      and no other permission, then grant admin consent.
                    </li>
                    <li>
                      Assign the app no Microsoft Entra role, built-in, custom
                      or app-scoped.
                    </li>
                    <li>Create a client secret or upload a certificate.</li>
                  </ol>
                  <p className="text-ink-faint text-xs">
                    LicenseMeter refuses an app that holds any other Microsoft
                    Graph application permission or a built-in Entra
                    administrator role. Custom and app-scoped roles are not
                    visible to it, so you confirm them below. The secret or
                    private key is stored encrypted.{" "}
                    <a
                      className="underline"
                      href={RECLAIM_DOCS}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Microsoft&rsquo;s permission reference
                    </a>
                  </p>
                  <ReclaimByoForm tid={tid} />
                </div>
              </details>
            )}
            {!managed && !byo && (
              <p className="text-ink-soft">
                One-click reclaim is not configured on this installation yet.
              </p>
            )}
          </div>
        )}
      </Card>

      {undoable.length > 0 && (
        <Card title="Undo available">
          <p className="text-ink-soft mb-3 text-sm">
            {undoReady
              ? "Undo gives the user the same licenses back, with the same disabled service plans, if a seat is free."
              : "Reclaim write access needs attention (see above), so these removals cannot be undone until it is verified again."}
          </p>
          <Undoable
            rows={undoable}
            canUndo={isAdmin && !demo && undoReady}
            now={now}
            userName={(id) => names.user(id).name}
            skuName={skuName}
          />
        </Card>
      )}

      {(ready || batches.length > 0) && (
        <Card title="Requests">
          {batches.length > 0 ? (
            <Requests batches={batches} requester={names.member} />
          ) : (
            <p className="text-ink-soft text-sm">
              No requests yet. On the{" "}
              <Link className="underline" href="/app/findings">
                Findings page
              </Link>
              , tick the users whose licenses should go and choose Request
              reclaim.
            </p>
          )}
        </Card>
      )}

      {ready && (
        <Card title="Approval">
          <p className="text-ink-soft mb-3 text-sm">
            {isOwner
              ? "Choose who signs off a reclaim request before LicenseMeter removes any license."
              : `Current rule: ${APPROVAL_MODES[connection.approvalMode].label}. An Owner can change it.`}
          </p>
          {connection.approvalMode === "two_person" && approvers < 2 && (
            <p className="bg-gold-soft text-ink mb-3 rounded-xl p-3 text-sm">
              Only one admin or owner has signed in to this workspace, so nobody
              can approve a request yet. Invite a second admin, or choose One
              admin.
            </p>
          )}
          <ReclaimApprovalModeForm
            current={connection.approvalMode}
            canEdit={isOwner && !demo}
          />
        </Card>
      )}

      <Card title="What reclaim can do">
        <Scope />
      </Card>

      {connection && isAdmin && !demo && (
        <Card title="Disconnect">
          <div className="flex flex-col gap-2 text-sm">
            <p className="text-ink-soft">
              Disconnecting stops LicenseMeter from changing licenses right
              away. To remove the app from your tenant as well, delete{" "}
              {connection.mode === "managed"
                ? "the LicenseMeter reclaim app"
                : "your app registration"}{" "}
              under Enterprise applications in Microsoft Entra.
            </p>
            {undoable.length > 0 && (
              <p className="bg-gold-soft text-ink rounded-xl p-3">
                {undoable.length} removal
                {undoable.length === 1 ? " is" : "s are"} still undoable here.
                After disconnecting, restore licenses in the Microsoft 365 admin
                center instead.
              </p>
            )}
            <div>
              <ReclaimDisconnectButton />
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
