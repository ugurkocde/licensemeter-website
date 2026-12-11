"use server";

import { X509Certificate } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { after } from "next/server";

import { byoConnectorEnabled } from "~/env";
import { fmtMoney } from "~/lib/format";
import { GUID } from "~/lib/metering";
import type { ReclaimApprovalMode } from "~/lib/reclaim";
import {
  apiAccess,
  apiFeatureAccess,
  type AccessContext,
} from "~/server/access";
import { audit } from "~/server/audit";
import { dispatchChatEvent } from "~/server/chat/dispatch";
import { encryptSecret } from "~/server/crypto";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import {
  auditLog,
  msConnections,
  reclaimConnections,
  reclaimConsentStates,
  tenants,
} from "~/server/db/schema";
import { lockTenant } from "~/server/sync/lockTenant";
import { rateLimitDurable } from "~/server/rateLimit";
import {
  loadReclaimConnection,
  reclaimReady,
  reclaimSecretAad,
  type ReclaimConnectionRow,
} from "~/server/reclaim/connection";
import { runReclaimBatch } from "~/server/reclaim/execute";
import { undoReclaimAction } from "~/server/reclaim/undo";
import { MAX_SELECTED } from "~/server/reclaim/plan";
import {
  approveReclaimRequest,
  cancelOpenRequestsIn,
  closeReclaimRequest,
  createReclaimRequest,
  loadBatch,
  type BatchRow,
} from "~/server/reclaim/requests";
import { sendReclaimRequestNotice } from "~/server/workspaceEmail";
import {
  reclaimErrorText,
  ReclaimError,
  reservedClientIds,
  verifyReclaimCredential,
  type ReclaimCredential,
} from "~/server/reclaim/graph";

export type ReclaimActionResult = { ok: true } | { ok: false; error: string };

const PEM_MAX_LENGTH = 16384;
const DEMO_ERROR =
  "The sample workspace is read-only. Connect your own tenant to set up reclaim.";

const fail = (error: string): ReclaimActionResult => ({ ok: false, error });
const done = (): ReclaimActionResult => {
  revalidatePath("/app/reclaim");
  return { ok: true };
};

type Gate = { ctx: AccessContext } | { error: string };

/**
 * Granting or widening write access is an Owner decision on a plan that
 * includes reclaim. The page only hides the controls; this decides.
 */
const ownerGate = async (): Promise<Gate> => {
  const access = await apiFeatureAccess("reclaim", "owner");
  if (access.denied === "featureRequired")
    return { error: "One-click reclaim is included in the Pro plan." };
  if (!access.ctx)
    return { error: "Only a workspace Owner can change reclaim access." };
  if (access.ctx.tenant.isDemo || access.ctx.user.isDemo)
    return { error: DEMO_ERROR };
  return { ctx: access.ctx };
};

/** Managed consent granted directly in Entra, or still propagating. */
export async function verifyReclaimConsent(): Promise<ReclaimActionResult> {
  const gate = await ownerGate();
  if ("error" in gate) return fail(gate.error);
  const { ctx } = gate;
  if (!(await rateLimitDurable(`reclaim-verify:${ctx.tenant.id}`, 10, 600_000)))
    return fail("Please wait a moment before verifying again.");
  const connection = await loadReclaimConnection(ctx.tenant.id);
  const tid = ctx.tenant.tid?.toLowerCase();
  if (connection?.mode !== "managed" || connection.tid !== tid)
    return fail("Start the Microsoft consent from this page first.");
  try {
    await verifyReclaimCredential({ mode: "managed", tid }, []);
  } catch (err) {
    await withTenant(db, ctx.tenant.id, (session) =>
      session
        .update(reclaimConnections)
        .set({
          lastVerifyError:
            err instanceof ReclaimError ? err.code : "unavailable",
        })
        .where(eq(reclaimConnections.id, connection.id)),
    );
    return fail(reclaimErrorText(err));
  }
  const now = new Date();
  const [updated] = await withTenant(db, ctx.tenant.id, (session) =>
    session
      .update(reclaimConnections)
      .set({
        consentedAt: sql`coalesce(${reclaimConnections.consentedAt}, ${now.toISOString()}::timestamptz)`,
        lastVerifiedAt: now,
        lastVerifyError: null,
      })
      .where(
        and(
          eq(reclaimConnections.id, connection.id),
          eq(reclaimConnections.tid, tid),
        ),
      )
      .returning(),
  );
  if (!updated) return fail("The connection changed. Reload and try again.");
  if (!connection.consentedAt)
    await audit(ctx, "reclaim_connected", {
      mode: "managed",
      stage: "verified",
    });
  return done();
}

/** Connects the customer's own app registration that holds only the permission. */
export async function connectReclaimByo(
  formData: FormData,
): Promise<ReclaimActionResult> {
  const gate = await ownerGate();
  if ("error" in gate) return fail(gate.error);
  const { ctx } = gate;
  if (!byoConnectorEnabled())
    return fail(
      "Your own app registration is not enabled on this installation.",
    );
  const tid = ctx.tenant.tid?.toLowerCase();
  if (!tid) return fail("Connect Microsoft 365 to this workspace first.");
  if (!(await rateLimitDurable(`reclaim-byo:${ctx.tenant.id}`, 10, 600_000)))
    return fail("Please wait a moment before trying again.");

  const read = (name: string) => {
    const v = formData.get(name);
    return typeof v === "string" ? v.trim() : "";
  };
  const appClientId = read("appClientId").toLowerCase();
  const credType = read("credType");
  if (!GUID.test(appClientId))
    return fail("The application (client) ID must be a GUID.");
  if (credType !== "secret" && credType !== "cert")
    return fail("Choose a client secret or a certificate.");
  // Custom and app-scoped Entra roles never appear in the token, so the
  // Owner confirms there are none; the confirmation is audited below.
  if (formData.get("noRoles") !== "on")
    return fail(
      "Confirm that the app has no Microsoft Entra role assignments.",
    );
  // A separate app keeps the read-only promise of the base connector checkable.
  if (reservedClientIds().some((id) => id.toLowerCase() === appClientId))
    return fail(
      "Use a separate app registration, not the sign-in, connector or metering app.",
    );
  const ms = await withTenant(db, ctx.tenant.id, (session) =>
    session.query.msConnections.findFirst({
      where: eq(msConnections.tenantId, ctx.tenant.id),
    }),
  );
  if (ms?.appClientId?.toLowerCase() === appClientId)
    return fail(
      "Use a separate app registration, not the one your Microsoft 365 connector uses. The connector stays read-only.",
    );

  let cred: ReclaimCredential;
  let material: string;
  let certThumbprint: string | null = null;
  let secretExpiresAt: Date | null = null;
  if (credType === "secret") {
    material = read("secret");
    if (!material) return fail("The client secret is required.");
    if (material.length > 1000) return fail("The client secret is too long.");
    const expiry = read("secretExpiresAt");
    if (expiry) {
      const d = new Date(expiry);
      if (!Number.isNaN(d.getTime())) secretExpiresAt = d;
    }
    cred = {
      mode: "byo",
      credType: "secret",
      tid,
      clientId: appClientId,
      secret: material,
    };
  } else {
    material = read("privateKey");
    const certPem = read("cert");
    if (!material || !certPem)
      return fail("Both the private key and the certificate (PEM) are needed.");
    if (material.length > PEM_MAX_LENGTH || certPem.length > PEM_MAX_LENGTH)
      return fail(
        `The private key and certificate must each be under ${PEM_MAX_LENGTH} characters.`,
      );
    try {
      const x = new X509Certificate(certPem);
      certThumbprint = x.fingerprint.replace(/:/g, "").toLowerCase();
      const validTo = new Date(x.validTo);
      if (!Number.isNaN(validTo.getTime())) secretExpiresAt = validTo;
    } catch {
      return fail("The certificate (PEM) could not be read.");
    }
    cred = {
      mode: "byo",
      credType: "cert",
      tid,
      clientId: appClientId,
      privateKey: material,
      thumbprint: certThumbprint,
    };
  }

  const existing = await loadReclaimConnection(ctx.tenant.id);
  if (existing?.consentedAt && existing.mode === "managed")
    return fail(
      "LicenseMeter's reclaim app is connected. Disconnect it before using your own app.",
    );
  try {
    // The customer granted consent in Entra beforehand; answer now.
    await verifyReclaimCredential(cred, []);
  } catch (err) {
    return fail(reclaimErrorText(err));
  }
  const now = new Date();
  const values = {
    mode: "byo" as const,
    tid,
    appClientId,
    credType: cred.mode === "byo" ? cred.credType : null,
    secretEnc: encryptSecret(material, reclaimSecretAad(ctx.tenant.id)),
    certThumbprint,
    secretExpiresAt,
    consentedAt: now,
    lastVerifiedAt: now,
    lastVerifyError: null,
  };
  // Everything checked before the Microsoft round trip is checked again
  // under the workspace lock that Microsoft connect and disconnect take.
  const saved = await withTenant(db, ctx.tenant.id, (session) =>
    session.transaction(async (tx) => {
      await lockTenant(tx, ctx.tenant.id);
      const [bound] = await tx
        .select({ tid: tenants.tid })
        .from(tenants)
        .where(eq(tenants.id, ctx.tenant.id));
      if (bound?.tid?.toLowerCase() !== tid)
        return "Microsoft 365 was disconnected meanwhile. Nothing was saved.";
      const [connector] = await tx
        .select({ appClientId: msConnections.appClientId })
        .from(msConnections)
        .where(eq(msConnections.tenantId, ctx.tenant.id));
      if (connector?.appClientId?.toLowerCase() === appClientId)
        return "Use a separate app registration, not the one your Microsoft 365 connector uses. The connector stays read-only.";
      const [current] = await tx
        .select()
        .from(reclaimConnections)
        .where(eq(reclaimConnections.tenantId, ctx.tenant.id))
        .for("update");
      if (current?.consentedAt && current.mode === "managed")
        return "LicenseMeter's reclaim app is connected. Disconnect it before using your own app.";
      // Replacing a connection that someone disconnected meanwhile would give
      // write access back; that takes a new connect instead.
      if (existing && current?.id !== existing.id)
        return "Reclaim was changed or disconnected meanwhile. Reload and try again.";
      // Pending managed consent ends here: its states point at the old id,
      // which the new id below replaces.
      await tx
        .delete(reclaimConsentStates)
        .where(eq(reclaimConsentStates.tenantId, ctx.tenant.id));
      await tx
        .insert(reclaimConnections)
        .values({ tenantId: ctx.tenant.id, ...values })
        .onConflictDoUpdate({
          target: reclaimConnections.tenantId,
          set: { ...values, id: sql`gen_random_uuid()` },
        });
      // The Owner's no-roles confirmation is the only record of a check
      // LicenseMeter cannot make itself: written in the same transaction, so
      // the app is never connected without it.
      await tx.insert(auditLog).values({
        tenantId: ctx.tenant.id,
        actorOid: ctx.user.oid,
        actorEmail: ctx.membership.email,
        action: "reclaim_connected",
        detail: {
          mode: "byo",
          credType,
          appClientId,
          noRoleAssignmentsConfirmed: true,
        },
      });
      return null;
    }),
  ).catch((err: unknown) => {
    console.error(
      "[reclaim] saving the own app failed:",
      err instanceof Error ? err.message : String(err),
    );
    return "Could not save the app. Nothing was saved. Try again.";
  });
  if (saved) return fail(saved);
  return done();
}

export async function setReclaimApprovalMode(
  mode: ReclaimApprovalMode,
): Promise<ReclaimActionResult> {
  if (mode !== "two_person" && mode !== "single_admin")
    return fail("Choose an approval rule.");
  const gate = await ownerGate();
  if ("error" in gate) return fail(gate.error);
  const { ctx } = gate;
  const connection = await loadReclaimConnection(ctx.tenant.id);
  if (!reclaimReady(connection, ctx.tenant.tid))
    return fail("Connect reclaim first.");
  if (connection.approvalMode === mode) return done();
  const [changed] = await withTenant(db, ctx.tenant.id, (session) =>
    session
      .update(reclaimConnections)
      .set({ approvalMode: mode })
      .where(eq(reclaimConnections.id, connection.id))
      .returning({ id: reclaimConnections.id }),
  );
  if (!changed) return fail("The connection changed. Reload and try again.");
  await audit(ctx, "reclaim_approval_mode_changed", {
    from: connection.approvalMode,
    to: mode,
  });
  return done();
}

/**
 * Removing write access only takes power away, so any Admin may do it, and it
 * stays possible after a downgrade. Microsoft keeps the consent until it is
 * removed in Entra; the page says how.
 */
export async function disconnectReclaim(): Promise<ReclaimActionResult> {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Only a workspace Admin can disconnect reclaim.");
  if (ctx.tenant.isDemo || ctx.user.isDemo) return fail(DEMO_ERROR);
  // Under the workspace lock that filing a request takes: a request lands
  // either before this (and is cancelled here) or is refused after it.
  const removed = await withTenant(db, ctx.tenant.id, (session) =>
    session.transaction(async (tx) => {
      await lockTenant(tx, ctx.tenant.id);
      const [row] = await tx
        .delete(reclaimConnections)
        .where(eq(reclaimConnections.tenantId, ctx.tenant.id))
        .returning({ mode: reclaimConnections.mode });
      // Nothing approved under the old connection runs after a reconnect.
      await cancelOpenRequestsIn(tx, ctx.tenant.id);
      return row;
    }),
  );
  if (removed) await audit(ctx, "reclaim_disconnected", { mode: removed.mode });
  return done();
}

type ReadyGate =
  { ctx: AccessContext; connection: ReclaimConnectionRow } | { error: string };

/**
 * Requests and decisions: an admin or owner on a plan with reclaim, outside
 * the demo, with write access connected for this workspace's tenant.
 */
const readyGate = async (): Promise<ReadyGate> => {
  const access = await apiFeatureAccess("reclaim", "admin");
  if (access.denied === "featureRequired")
    return { error: "One-click reclaim is included in the Pro plan." };
  if (!access.ctx)
    return { error: "Only workspace admins and owners can reclaim licenses." };
  const { ctx } = access;
  if (ctx.tenant.isDemo || ctx.user.isDemo) return { error: DEMO_ERROR };
  const connection = await loadReclaimConnection(ctx.tenant.id);
  if (!reclaimReady(connection, ctx.tenant.tid))
    return { error: "Connect reclaim write access first." };
  return { ctx, connection };
};

/**
 * Finishing a request that was already approved: an admin or owner with
 * write access connected, on any plan. An approval given on Pro may finish
 * after the plan ends; new requests and approvals still need readyGate.
 */
const finishGate = async (): Promise<ReadyGate> => {
  const ctx = await apiAccess("admin");
  if (!ctx)
    return { error: "Only workspace admins and owners can reclaim licenses." };
  if (ctx.tenant.isDemo || ctx.user.isDemo) return { error: DEMO_ERROR };
  const connection = await loadReclaimConnection(ctx.tenant.id);
  if (!reclaimReady(connection, ctx.tenant.tid))
    return { error: "Connect reclaim write access first." };
  return { ctx, connection };
};

export type RequestReclaimResult =
  | { ok: true; batchId: string; runError?: string }
  | { ok: false; error: string };

export async function requestReclaim(
  formData: FormData,
): Promise<RequestReclaimResult> {
  const gate = await readyGate();
  if ("error" in gate) return { ok: false, error: gate.error };
  const { ctx, connection } = gate;
  if (
    !(await rateLimitDurable(`reclaim-request:${ctx.tenant.id}`, 20, 600_000))
  )
    return {
      ok: false,
      error: "Please wait a moment before filing another request.",
    };
  const findingIds = formData
    .getAll("id")
    .filter((v): v is string => typeof v === "string" && GUID.test(v))
    .slice(0, MAX_SELECTED);
  const confirm = formData.get("confirmSeats");
  const confirmSeats =
    typeof confirm === "string" && /^\d{1,4}$/.test(confirm.trim())
      ? Number(confirm.trim())
      : null;
  const result = await createReclaimRequest(ctx, connection, {
    findingIds,
    confirmSeats,
  });
  if (!result.ok) return result;
  const batch = await loadBatch(ctx.tenant.id, result.batchId);
  await audit(ctx, "reclaim_requested", {
    batchId: result.batchId,
    approvalMode: connection.approvalMode,
    users: result.users,
    seats: batch?.seats ?? 0,
    monthlyCents: batch?.monthlyCents ?? 0,
  });
  let runError: string | undefined;
  if (result.status === "approved" && batch) {
    await audit(ctx, "reclaim_approved", {
      batchId: result.batchId,
      approvalMode: "single_admin",
    });
    const run = await runSafely(ctx, connection, batch);
    if (!run.ok) runError = run.error;
  } else if (batch && result.status === "pending_approval") {
    after(async () => {
      const counts = {
        id: batch.id,
        users: result.users,
        seats: batch.seats,
        monthly: fmtMoney(batch.monthlyCents, batch.currency),
      };
      const [email] = await Promise.allSettled([
        sendReclaimRequestNotice(ctx.tenant, {
          ...counts,
          requesterEmail: ctx.membership.email,
        }),
        dispatchChatEvent(ctx.tenant, { kind: "reclaim", ...counts }),
      ]);
      if (email.status === "rejected") {
        throw email.reason instanceof Error
          ? email.reason
          : new Error("Reclaim request email failed");
      }
    });
  }
  revalidatePath("/app/reclaim");
  revalidatePath("/app/findings");
  return { ok: true, batchId: result.batchId, runError };
}

export async function approveReclaim(
  batchId: string,
  confirmSeats?: number,
): Promise<ReclaimActionResult> {
  if (!GUID.test(batchId)) return fail("Unknown request.");
  const gate = await readyGate();
  if ("error" in gate) return fail(gate.error);
  const { ctx } = gate;
  const result = await approveReclaimRequest(ctx, batchId, confirmSeats);
  if (!result.ok) return fail(result.error);
  await audit(ctx, "reclaim_approved", {
    batchId,
    approvalMode: result.batch.approvalMode,
  });
  const run = await runSafely(ctx, gate.connection, result.batch);
  revalidatePath(`/app/reclaim/requests/${batchId}`);
  revalidatePath("/app/findings");
  return run;
}

/**
 * Picks up the users a run did not reach before its time limit. Needs no
 * plan: the request was approved while the plan included reclaim.
 */
export async function continueReclaim(
  batchId: string,
): Promise<ReclaimActionResult> {
  if (!GUID.test(batchId)) return fail("Unknown request.");
  const gate = await finishGate();
  if ("error" in gate) return fail(gate.error);
  const batch = await loadBatch(gate.ctx.tenant.id, batchId);
  if (batch?.status !== "running" && batch?.status !== "approved")
    return fail("This request is not waiting to run.");
  const run = await runSafely(gate.ctx, gate.connection, batch);
  revalidatePath(`/app/reclaim/requests/${batchId}`);
  revalidatePath("/app/findings");
  return run;
}

/** Room for the run inside the page's maxDuration of 300 seconds. */
const RUN_BUDGET_MS = 240_000;

/**
 * Runs an approved request now. An error here never undoes the approval:
 * every finished user is saved, and Continue picks up the rest.
 */
async function runSafely(
  ctx: AccessContext,
  connection: ReclaimConnectionRow,
  batch: BatchRow,
): Promise<ReclaimActionResult> {
  try {
    const run = await runReclaimBatch(
      ctx,
      connection,
      batch,
      Date.now() + RUN_BUDGET_MS,
    );
    if (run.busy)
      return fail(
        "Another run of this request started less than 10 minutes ago. Reload the page; if nothing changes, Continue again after those 10 minutes.",
      );
    return done();
  } catch (err) {
    console.error(
      "[reclaim] run failed:",
      err instanceof Error ? err.message : String(err),
    );
    return fail(
      err instanceof ReclaimError
        ? `Approved, but nothing was removed yet: ${err.message}`
        : "Approved, but LicenseMeter could not reach Microsoft. Continue the request in a minute.",
    );
  }
}

/**
 * Rejecting or cancelling only stops a change, so it needs neither the plan
 * nor a working connection: it stays possible after a downgrade.
 */
export async function closeReclaim(
  batchId: string,
): Promise<ReclaimActionResult> {
  if (!GUID.test(batchId)) return fail("Unknown request.");
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Only workspace admins and owners can do this.");
  if (ctx.tenant.isDemo || ctx.user.isDemo) return fail(DEMO_ERROR);
  const result = await closeReclaimRequest(ctx, batchId);
  if (!result.ok) return fail(result.error);
  await audit(
    ctx,
    result.batch.status === "rejected"
      ? "reclaim_rejected"
      : "reclaim_cancelled",
    { batchId },
  );
  revalidatePath(`/app/reclaim/requests/${batchId}`);
  revalidatePath("/app/findings");
  return done();
}

/**
 * Restores a removal within its 14 days. Any admin, on any plan: a downgrade
 * must never trap a license that was taken away. The demo never changes
 * anything.
 */
export async function undoReclaim(
  actionId: string,
): Promise<ReclaimActionResult> {
  if (!GUID.test(actionId)) return fail("Unknown removal.");
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Only workspace admins and owners can undo a removal.");
  if (ctx.tenant.isDemo || ctx.user.isDemo) return fail(DEMO_ERROR);
  if (!(await rateLimitDurable(`reclaim-undo:${ctx.tenant.id}`, 30, 600_000)))
    return fail("Please wait a moment before trying again.");
  const result = await undoReclaimAction(ctx, actionId);
  revalidatePath("/app/reclaim", "layout");
  revalidatePath("/app/findings");
  return result.ok ? done() : fail(result.error);
}
