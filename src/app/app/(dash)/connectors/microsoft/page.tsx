import { and, desc, eq, inArray, sql } from "drizzle-orm";
import Link from "next/link";

import { ConsentApprovalPanel } from "~/components/workspace/ConsentApprovalPanel";
import { ConnectPoller } from "~/components/workspace/ConnectPoller";
import {
  MicrosoftByoForm,
  MicrosoftDisconnectButton,
} from "~/components/workspace/MicrosoftConnectForm";
import { byoConnectorEnabled, env } from "~/env";
import { ButtonAnchor, ButtonLink, Card } from "~/components/ui";
import { connectErrorText } from "~/lib/connectErrors";
import { MICROSOFT_CONNECTOR } from "~/lib/connectors";
import { CONNECTOR_SCOPES } from "~/lib/scopes";
import { GROUP_READ_MISSING, GROUP_READ_SCOPE } from "~/lib/licenseGroups";
import { fmtDate } from "~/lib/format";
import { hasRole, requireAccess } from "~/server/access";
import {
  approvalLink,
  detectConsentStalls,
  findApprovalLinkToken,
  handoffConfigured,
} from "~/server/consentState";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { auditLog, msConnections, syncRuns } from "~/server/db/schema";
import { loadAccessLoss, type AccessLossCause } from "~/server/msAccessLoss";

import { requestApprovalLink, revokeApprovalLink } from "./approvalAction";

export const metadata = { title: "Microsoft 365 connector" };
// BYO connect action syncs in after(); same 300s budget as other sync paths.
export const maxDuration = 300;

/** Required application permissions, the single source of truth for both paths. */
const ScopeList = () => (
  <ul className="border-line bg-card border">
    {CONNECTOR_SCOPES.map((s) => (
      <li
        key={s.scope}
        className="border-line flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b px-4 py-2.5 last:border-b-0"
      >
        <code className="font-mono text-xs">{s.scope}</code>
        <span className="text-ink-soft text-xs">{s.why}</span>
      </li>
    ))}
  </ul>
);

/**
 * Managed one-click (default) + BYO (Advanced) + the two no-consent fallbacks
 * (instant scan, CSV). Managed needs the central connector app; the scan needs
 * the Entra sign-in app; each is shown only when its env is configured so no
 * option dead-ends.
 */
const SetupOptions = ({
  byoEnabled,
  connectorConfigured,
  scanConfigured,
}: {
  byoEnabled: boolean;
  connectorConfigured: boolean;
  scanConfigured: boolean;
}) => (
  <div className="flex flex-col gap-4">
    <div className="flex flex-col gap-3">
      <p className="text-ink-soft text-sm">{MICROSOFT_CONNECTOR.managedHint}</p>
      <ScopeList />
      {connectorConfigured ? (
        <div>
          <ButtonAnchor href="/api/connect/start" variant="primary">
            Grant admin consent
          </ButtonAnchor>
        </div>
      ) : (
        <p className="text-ink-soft text-sm">
          One-click managed consent is not enabled on this deployment. Use the
          instant scan or CSV import below.
        </p>
      )}
      <p className="text-ink-faint text-xs">
        Not a Global Administrator or Privileged Role Administrator? Invite one
        to this workspace as Admin under{" "}
        <Link
          href="/app/settings"
          className="hover:text-ink underline underline-offset-4"
        >
          Settings
        </Link>
        . They sign in with their own account and grant the consent from this
        page.
      </p>
    </div>

    {byoEnabled && (
      <details className="group border-line border-t pt-4">
        <summary className="text-ink-soft hover:text-ink cursor-pointer text-sm font-medium select-none">
          Advanced: bring your own app registration
        </summary>
        <div className="mt-3 flex flex-col gap-3">
          <p className="text-ink-soft text-sm">
            {MICROSOFT_CONNECTOR.byoHint}{" "}
            <Link
              href="/connectors/microsoft"
              className="hover:text-ink underline underline-offset-4"
            >
              Setup guide and script
            </Link>
            .
          </p>
          <MicrosoftByoForm />
        </div>
      </details>
    )}

    {scanConfigured && (
      <div className="border-line border-t pt-4">
        <p className="text-ink text-sm font-medium">Run an instant scan</p>
        <p className="text-ink-soft mt-1 text-sm">
          One-time scan with the same read-only scopes, running with{" "}
          <strong className="text-ink">your</strong> permissions while you are
          signed in. No standing access, no stored tokens. Works for Application
          and Cloud Application Administrators, who cannot grant the consent
          above.
        </p>
        <div className="mt-3">
          <ButtonAnchor href="/api/scan/start">
            Run an instant scan
          </ButtonAnchor>
        </div>
      </div>
    )}

    <div className="border-line border-t pt-4">
      <p className="text-ink-soft text-sm">
        No admin with consent rights at hand? Start with the CSV import: two
        admin-center exports, no consent at all.
      </p>
      <div className="mt-3">
        <ButtonLink href="/app/connect/csv">Try it with CSV exports</ButtonLink>
      </div>
    </div>
  </div>
);

const SupportLink = () => (
  <Link
    href="/app/support"
    className="hover:text-ink underline underline-offset-4"
  >
    contact support
  </Link>
);

/** Heading and explanation per cause; see loadAccessLoss for the causes. */
const ACCESS_LOST_COPY: Record<
  AccessLossCause,
  { title: string; syncStatus: string; why: string }
> = {
  consent: {
    title:
      "Admin consent for LicenseMeter is missing or was removed in your tenant",
    syncStatus:
      "Nightly sync is paused until consent is granted again. LicenseMeter checks once a week. If syncs fail on five separate days because admin consent is missing, LicenseMeter disconnects Microsoft 365. A successful or partial sync resets the count. The disconnect deletes synced Microsoft data and removes the Software Metering and one-click reclaim settings that depend on the Microsoft connection.",
    why: "This usually means the LicenseMeter Connector app was removed from Enterprise applications in Microsoft Entra, or its admin consent was revoked.",
  },
  connector: {
    title: "LicenseMeter could not sign in to Microsoft for this workspace",
    syncStatus: "The nightly sync is failing until this is fixed.",
    why: "The problem is with LicenseMeter\u2019s own connector credential, not your tenant, so nothing needs to change in Microsoft Entra.",
  },
  unknown: {
    title: "LicenseMeter could not sign in to Microsoft for this workspace",
    syncStatus: "The nightly sync is failing until this is fixed.",
    why: "Microsoft rejected the sign-in, and the recent sync history does not show why.",
  },
};

/**
 * A managed connection whose syncs fail app-only authentication. There is no
 * stored credential to re-enter: LicenseMeter's own connector app signs in.
 * Only a lost consent offers the button: granting admin consent again fixes
 * it, and the consent callback updates this connection in place, so data and
 * settings stay. A rejected LicenseMeter credential, or a cause the history
 * no longer shows, points to support instead.
 */
const AccessLostNotice = ({
  cause,
  canGrant,
  lastSyncedAt,
}: {
  cause: AccessLossCause;
  canGrant: boolean;
  lastSyncedAt: Date | null;
}) => {
  const copy = ACCESS_LOST_COPY[cause];
  return (
    <div
      role="alert"
      className="border-danger-soft bg-danger-soft/50 flex flex-col gap-3 border p-4 text-sm"
    >
      <div className="flex flex-col gap-1">
        <p className="text-danger-text font-medium">{copy.title}</p>
        <p className="text-ink-soft">
          {copy.syncStatus}
          {lastSyncedAt ? (
            <>
              {" "}
              The figures shown are from the last successful sync on{" "}
              {fmtDate(lastSyncedAt)}.
            </>
          ) : null}{" "}
          {copy.why}
        </p>
      </div>
      {cause !== "consent" ? (
        <p className="text-ink-soft">
          {cause === "connector"
            ? "If the sync has not resumed by tomorrow, "
            : "Please "}
          <SupportLink />.
        </p>
      ) : canGrant ? (
        <div className="flex flex-col gap-2">
          <div>
            <ButtonAnchor href="/api/connect/start" variant="primary">
              Grant admin consent again
            </ButtonAnchor>
          </div>
          <p className="text-ink-faint text-xs">
            A Global Administrator or Privileged Role Administrator can grant it
            again here. Your workspace, prices and settings stay as they are,
            and a fresh sync starts right after. If the consent fails or the
            sync still does not resume, <SupportLink />.
          </p>
        </div>
      ) : (
        <p className="text-ink-soft">
          Ask a workspace admin who is a Global Administrator or Privileged Role
          Administrator of this tenant to grant admin consent again on this
          page.
        </p>
      )}
    </div>
  );
};

export default async function MicrosoftConnectorPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireAccess("viewer");
  const isAdmin = hasRole(ctx, "admin");
  const sp = await searchParams;
  // Post-consent / post-scan redirects land here with ?status=syncing (poll the
  // first sync) or ?error=<code>.
  const status = typeof sp.status === "string" ? sp.status : null;
  const error = typeof sp.error === "string" ? sp.error : null;

  const conn = await withTenant(db, ctx.tenant.id, (session) =>
    session.query.msConnections.findFirst({
      where: eq(msConnections.tenantId, ctx.tenant.id),
    }),
  );
  const consentCheck =
    ctx.tenant.consentedAt && !ctx.tenant.isDemo
      ? await withTenant(db, ctx.tenant.id, (session) =>
          session.query.syncRuns.findFirst({
            columns: { steps: true },
            where: and(
              eq(syncRuns.tenantId, ctx.tenant.id),
              sql`jsonb_path_exists(${syncRuns.steps}, '$[*] ? (@.step == "groupClassification" && (@.status == "ok" || @.status == "skipped"))')`,
            ),
            orderBy: desc(syncRuns.startedAt),
          }),
        )
      : undefined;
  const groupReadNeedsConsent =
    ctx.tenant.consentedAt &&
    !ctx.tenant.isDemo &&
    (!consentCheck ||
      consentCheck.steps.some(
        (step) =>
          step.step === "groupClassification" &&
          step.message === GROUP_READ_MISSING,
      ));
  const latestDisconnect =
    !conn && !ctx.tenant.isDemo
      ? await withTenant(db, ctx.tenant.id, (session) =>
          session.query.auditLog.findFirst({
            where: and(
              eq(auditLog.tenantId, ctx.tenant.id),
              inArray(auditLog.action, [
                "microsoft_auto_disconnected",
                "microsoft_disconnected",
              ]),
            ),
            orderBy: desc(auditLog.createdAt),
            columns: { action: true, createdAt: true },
          }),
        )
      : undefined;
  const usageReportUnavailable =
    ctx.tenant.usageReportUnavailable ??
    ctx.tenant.activitySignal === "unknown";
  const lostAccess =
    conn?.mode === "managed" && conn.lastVerifyError
      ? await loadAccessLoss(ctx.tenant.id)
      : null;
  const byoEnabled = byoConnectorEnabled();
  const showApproval =
    !conn &&
    !ctx.tenant.tid &&
    !ctx.tenant.isDemo &&
    isAdmin &&
    handoffConfigured();
  const approvalToken = showApproval
    ? await findApprovalLinkToken(ctx.tenant.id)
    : undefined;
  const stalled =
    showApproval &&
    ((error === "approval_required" &&
      sp.approvalWorkspace === ctx.tenant.id) ||
      (await detectConsentStalls(ctx.tenant.id)).length > 0);
  const connectorConfigured = Boolean(env.CONNECTOR_CLIENT_ID);
  const scanConfigured = Boolean(env.AUTH_MICROSOFT_ENTRA_ID_ID);
  // Why a failed first sync cannot be retried from the poller, if it cannot.
  // Without a stored credential (instant scan, or disconnected since) there
  // is nothing to re-sync with; viewers cannot start a sync at all.
  const retryUnavailable = ctx.tenant.isDemo
    ? "The demo workspace is read-only."
    : !isAdmin
      ? conn
        ? "Ask a workspace admin to run the sync again."
        : "Ask a workspace admin to connect Microsoft 365 again."
      : conn
        ? undefined
        : "To try again, connect Microsoft 365 below.";

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 pb-8">
      <header className="rise rise-1">
        <nav
          aria-label="Breadcrumb"
          className="text-ink-faint text-xs font-medium tracking-[0.2em] uppercase"
        >
          <Link
            href="/app/connectors"
            className="hover:text-ink underline-offset-4 hover:underline"
          >
            Connectors
          </Link>{" "}
          /{" "}
          <span aria-current="page" className="text-ink-soft">
            Microsoft 365
          </span>
        </nav>
        <h1 className="font-display mt-2 text-3xl tracking-tight">
          Microsoft 365 connector
        </h1>
      </header>

      {error && (
        <div
          role="alert"
          className="rise rise-2 border-danger-soft bg-danger-soft/50 text-danger-text flex flex-wrap items-center justify-between gap-3 border p-4 text-sm"
        >
          <span>{connectErrorText(error)}</span>
          <Link
            href="/app/connectors/microsoft"
            className="hover:text-ink shrink-0 text-xs font-medium underline underline-offset-4"
          >
            Dismiss
          </Link>
        </div>
      )}

      {status === "syncing" && (
        <div className="rise rise-2">
          <Card title="Tenant connected">
            {/* Without a stored credential (instant scan, or disconnected
                since) there is nothing to re-sync with. */}
            <ConnectPoller retryUnavailable={retryUnavailable} />
          </Card>
        </div>
      )}

      <div className="rise rise-3 flex flex-col gap-6">
        {groupReadNeedsConsent && !lostAccess && (
          <Card title="Update admin consent for license groups">
            <div className="text-ink-soft space-y-3 text-sm">
              <p>
                Grant <code>{GROUP_READ_SCOPE}</code> to the read-only connector
                to identify license-assigning groups and check group exclusions
                in reclaim policies. Sync continues with group types shown as
                unknown until consent is granted.
              </p>
              {conn?.mode === "byo" ? (
                <p>
                  Add the application permission to your app registration, then
                  grant admin consent in Microsoft Entra.
                </p>
              ) : isAdmin && connectorConfigured ? (
                <ButtonAnchor href="/api/connect/start">
                  Grant admin consent again
                </ButtonAnchor>
              ) : (
                <p>
                  Ask a Microsoft tenant administrator to grant the updated
                  connector consent.
                </p>
              )}
            </div>
          </Card>
        )}
        {showApproval && (stalled || approvalToken) && (
          <ConsentApprovalPanel
            initialLink={
              approvalToken
                ? {
                    token: approvalToken,
                    link: approvalLink(approvalToken),
                  }
                : null
            }
            createLink={requestApprovalLink.bind(null, ctx.tenant.id)}
            revokeLink={revokeApprovalLink.bind(null, ctx.tenant.id)}
          />
        )}
        {ctx.tenant.concealedNames && (
          <Card title="Microsoft 365 conceals names in usage reports">
            <div className="text-ink-soft flex flex-col gap-2 text-sm">
              <p>
                {ctx.tenant.hasP1
                  ? "Sign-in activity still supports per-user inactivity findings. Concealed names hide each user’s workload activity."
                  : "LicenseMeter can’t match report activity to individual users while names are concealed."}
              </p>
              <p>
                A Global Administrator can open the Microsoft 365 admin center
                and go to{" "}
                <strong>
                  Settings &gt; Org settings &gt; Services &gt; Reports
                </strong>
                . Clear{" "}
                <strong>
                  Display concealed user, group, and site names in all reports
                </strong>{" "}
                and save. The next nightly or manual sync picks up the change.
              </p>
            </div>
          </Card>
        )}
        {usageReportUnavailable && (
          <Card title="Microsoft 365 usage data is unavailable">
            <p className="text-ink-soft text-sm">
              LicenseMeter keeps the last known workload activity when
              available.{" "}
              {ctx.tenant.hasP1
                ? "Per-user inactivity findings continue to update using sign-in activity."
                : "Inactivity findings are carried forward until report data is available again."}
            </p>
          </Card>
        )}
        <Card title="Connection">
          {latestDisconnect?.action === "microsoft_auto_disconnected" && (
            <div
              role="status"
              className="border-waste-soft bg-waste-soft/50 mb-4 flex flex-col gap-1 border p-3 text-sm"
            >
              <p className="text-waste-text font-medium">
                Microsoft 365 was disconnected automatically
              </p>
              <p className="text-ink-soft">
                On {fmtDate(latestDisconnect.createdAt)}, LicenseMeter
                disconnected Microsoft 365 after syncs failed on five separate
                days due to missing admin consent. A successful or partial sync
                resets the count. The disconnect deleted the synced Microsoft
                users, licenses, history and findings. It also removed the
                Software Metering and one-click reclaim settings that depended
                on the Microsoft connection. Prices, other connectors and other
                workspace settings stayed. To use Microsoft data again, connect
                Microsoft 365 below.
              </p>
            </div>
          )}
          {ctx.tenant.isDemo ? (
            <div className="flex flex-col gap-4">
              <p className="text-ink-soft text-sm">
                Connected with demo data. On a real workspace, a Global
                Administrator grants read-only access in one click, or you bring
                your own Entra app registration.
              </p>
              <details className="border-line border-t pt-3">
                <summary className="text-ink-soft hover:text-ink inline-flex min-h-11 cursor-pointer touch-manipulation items-center text-sm font-medium">
                  Preview consent and required permissions
                </summary>
                <div className="mt-2 flex flex-col gap-3">
                  <p className="text-ink-soft text-sm">
                    The managed flow opens Microsoft&rsquo;s consent screen. No
                    password or delegated user token is stored.
                  </p>
                  <ScopeList />
                  <Link
                    href="/connectors/microsoft"
                    className="text-ink hover:text-brand-text inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4"
                  >
                    Open the Microsoft setup guide
                  </Link>
                </div>
              </details>
            </div>
          ) : conn ? (
            <div className="flex flex-col gap-4">
              {(() => {
                // Credential health: a hard auth error takes priority, then a
                // near/past expiry warning (BYO only). Managed has no stored
                // credential to expire.
                const DAY = 24 * 60 * 60 * 1000;
                const expMs = conn.secretExpiresAt
                  ? new Date(conn.secretExpiresAt).getTime() - Date.now()
                  : null;
                if (lostAccess) {
                  return (
                    <AccessLostNotice
                      cause={lostAccess.cause}
                      canGrant={isAdmin && connectorConfigured}
                      lastSyncedAt={lostAccess.lastSyncedAt}
                    />
                  );
                }
                if (conn.lastVerifyError) {
                  return (
                    <div className="border-danger-soft bg-danger-soft/50 text-danger-text border p-3 text-sm">
                      {conn.lastVerifyError}
                    </div>
                  );
                }
                if (conn.mode === "byo" && expMs !== null && expMs <= 0) {
                  return (
                    <div className="border-danger-soft bg-danger-soft/50 text-danger-text border p-3 text-sm">
                      The stored credential expired on{" "}
                      {fmtDate(conn.secretExpiresAt)}. Re-enter it below to
                      resume the nightly sync.
                    </div>
                  );
                }
                if (
                  conn.mode === "byo" &&
                  expMs !== null &&
                  expMs <= 14 * DAY
                ) {
                  return (
                    <div className="border-waste-soft bg-waste-soft/50 text-waste-text border p-3 text-sm">
                      The stored credential expires on{" "}
                      {fmtDate(conn.secretExpiresAt)}. Renew it in Entra and
                      re-enter it below before then to avoid a sync gap.
                    </div>
                  );
                }
                return null;
              })()}
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="text-sm">
                  <div className="font-medium">
                    Connected
                    {conn.mode === "managed"
                      ? ": Managed (one-click)"
                      : conn.credType === "cert"
                        ? ": Bring your own app (certificate)"
                        : ": Bring your own app (client secret)"}
                  </div>
                  <div className="text-ink-soft mt-0.5 text-xs">
                    Tenant <span className="font-mono">{conn.tid}</span>
                    {conn.appClientId && (
                      <>
                        {" "}
                        · app{" "}
                        <span className="font-mono">{conn.appClientId}</span>
                      </>
                    )}
                  </div>
                  {conn.mode === "byo" && (
                    <div className="text-ink-soft mt-0.5 text-xs">
                      {conn.credType === "cert" && conn.certThumbprint && (
                        <>
                          thumbprint{" "}
                          <span className="font-mono">
                            {conn.certThumbprint.slice(0, 16)}…
                          </span>{" "}
                          ·{" "}
                        </>
                      )}
                      {conn.secretExpiresAt
                        ? `expires ${fmtDate(conn.secretExpiresAt)}`
                        : "no expiry on file"}
                      {conn.lastVerifiedAt && (
                        <> · verified {fmtDate(conn.lastVerifiedAt)}</>
                      )}
                    </div>
                  )}
                </div>
                {isAdmin && <MicrosoftDisconnectButton />}
              </div>

              {isAdmin && byoEnabled && (
                <details className="group border-line border-t pt-4">
                  <summary className="text-ink-soft hover:text-ink cursor-pointer text-sm font-medium select-none">
                    {conn.mode === "managed"
                      ? "Switch to your own app registration (Advanced)"
                      : "Update credentials"}
                  </summary>
                  <div className="mt-3 flex flex-col gap-3">
                    {conn.mode === "managed" && (
                      <p className="text-ink-soft text-sm">
                        {MICROSOFT_CONNECTOR.byoHint}
                      </p>
                    )}
                    <MicrosoftByoForm />
                  </div>
                </details>
              )}
            </div>
          ) : isAdmin ? (
            <SetupOptions
              byoEnabled={byoEnabled}
              connectorConfigured={connectorConfigured}
              scanConfigured={scanConfigured}
            />
          ) : (
            <p className="text-ink-soft text-sm">
              Not connected. A workspace admin can connect Microsoft 365 here.
            </p>
          )}
        </Card>

        <Card title="What it detects">
          <ul className="text-ink-soft flex flex-col gap-2 text-sm">
            {MICROSOFT_CONNECTOR.detects.map((line) => (
              <li key={line} className="flex gap-3">
                <span aria-hidden="true" className="text-brand-text mt-0.5">
                  ·
                </span>
                {line}
              </li>
            ))}
          </ul>
          <p className="text-ink-faint mt-3 text-xs">
            Read-only application permissions only. This connector never writes
            to your tenant, and mailbox or file contents are never readable.
            Full details for your security team:{" "}
            <Link
              href="/security"
              className="hover:text-ink underline underline-offset-4"
            >
              security overview
            </Link>
            .
          </p>
        </Card>
      </div>
    </div>
  );
}
