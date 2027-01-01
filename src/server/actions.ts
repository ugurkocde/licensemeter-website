"use server";

import { X509Certificate } from "node:crypto";

import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";

import {
  apiAccess,
  WORKSPACE_COOKIE,
  workspaceCookieOptions,
  type AccessContext,
} from "~/server/access";
import { audit } from "~/server/audit";
import { hasFeature } from "~/server/entitlement";
import {
  purgeAdobeSource,
  purgeMicrosoftSource,
  purgeSaasSource,
  withSourceLock,
} from "~/server/connectorPurge";
import {
  approveJoinRequestRow,
  declineJoinRequestRow,
  holdsJoinableDomain,
} from "~/server/domainJoin";
import { pendingApprovalLinks } from "~/server/consentState";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import {
  adobeConnections,
  emailBlocks,
  emailSignups,
  consentStates,
  findings,
  memberships,
  reclaimConnections,
  msConnections,
  priceBook,
  saasConnections,
  saasSeats,
  savingsLedger,
  snapshots,
  syncRuns,
  tenants,
  tenantSkus,
  vendorRenewals,
} from "~/server/db/schema";
import {
  parsePrices,
  parsePriceValue,
} from "~/app/app/(dash)/licenses/parsePrices";
import { UmapiClient } from "~/server/adobe/client";
import { verifyMsCredential, type MsCredential } from "~/server/graph/msGraph";
import { GROUP_READ_SCOPE } from "~/lib/licenseGroups";
import {
  buildSaasClient,
  isImportProvider,
  isSaasProvider,
} from "~/server/saas/registry";
import { parseMembers } from "~/server/saas/parseMembers";
import { normalizeSalesforceOrgRef } from "~/server/saas/salesforce";
import { connectorSpec } from "~/lib/connectors";
import { isSupportedCurrency } from "~/lib/currency";
import { isValidEmailAddress } from "~/lib/emailAddress";
import {
  MAX_EXCLUSION_LENGTH,
  MAX_EXCLUSIONS,
  parseExclusions,
} from "~/lib/findingExclusions";
import {
  isRightSizeCapabilityGroup,
  RIGHT_SIZE_CAPABILITY_KEYS,
} from "~/server/waste/rightSize";
import type { RightSizeCapabilityGroup } from "~/server/types";
import { rateBetween } from "~/lib/exchangeRates";
import { workspaceLabel } from "~/lib/format";
import { isValidIsoDate } from "~/lib/isoDate";
import { encryptSecret, secretAad } from "~/server/crypto";
import {
  sendCurrentFindings,
  type CurrentFindingsResult,
} from "~/server/currentFindings";
import { emailEnabled, inviteHtml, sendEmail } from "~/server/email";
import {
  loadSharedAddress,
  removeSharedAddress,
  requestVerification,
  setSharedJob,
  sharedAddressSchema,
  type SharedEmailJob,
} from "~/server/notificationAddress";
import {
  parseOnPremisesLogons,
  saveOnPremisesLogons,
} from "~/server/onPremisesLogons";
import { notifyOps } from "~/server/ops";
import { clientIp, rateLimitDurable } from "~/server/rateLimit";
import { maybeSendWelcome } from "~/server/welcome";
import {
  sendJoinApproved,
  sendJoinDeclined,
  sendWorkspaceDeleted,
  workspaceAdminEmails,
} from "~/server/workspaceEmail";
import { byoConnectorEnabled, env, siteUrl } from "~/env";
import { importEarnsCredits } from "~/server/savings/importTrust";
import { reverseDisconnectedSavings } from "~/server/savings/ledger";
import { WorkspaceUpdateInProgressError } from "~/server/sync/lockTenant";
import {
  AnalysisCurrencyChanged,
  runAnalysis,
  runSync,
  type AnalysisChanges,
} from "~/server/sync/runSync";
import { requestDeadline } from "~/server/sync/deadline";
import { fetchEcbReferenceRates } from "~/server/exchangeRates";
import type {
  DomainJoinMode,
  MembershipRole,
  RemediationStatus,
} from "~/server/types";
import { withoutQueryParams } from "~/server/opsError";

export type ActionResult = { ok: boolean; error?: string };

const fail = (error: string): ActionResult => ({ ok: false, error });
const ok = (): ActionResult => ({ ok: true });

const revalidateApp = () => revalidatePath("/app", "layout");

/** The mutation is already saved even if the findings refresh must be retried. */
async function refreshAnalysis(
  tenantId: string,
  changes?: AnalysisChanges,
): Promise<ActionResult> {
  try {
    await runAnalysis(tenantId, changes);
    return ok();
  } catch (error) {
    if (error instanceof WorkspaceUpdateInProgressError)
      return fail(error.message);
    throw error;
  } finally {
    revalidateApp();
  }
}

const chunk = <T>(arr: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};

/**
 * Shared refusal for the public demo workspace: every anonymous visitor is an
 * owner of one shared demo tenant, so the mutating settings/price/finding/sync
 * actions below must not let a visitor vandalize shared state (member/connector
 * actions already refuse this way).
 */
const DEMO_READONLY =
  "The demo workspace is read-only. Connect your own workspace to change this.";

/** Acknowledge / reopen a finding. */
export const setFindingStatus = async (
  findingId: string,
  status: "open" | "acknowledged",
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);

  const updated = await withTenant(db, ctx.tenant.id, (session) =>
    session
      .update(findings)
      .set({ status })
      .where(
        and(
          eq(findings.id, findingId),
          eq(findings.tenantId, ctx.tenant.id),
          inArray(findings.status, ["open", "acknowledged"]),
        ),
      )
      .returning({ id: findings.id }),
  );
  if (updated.length === 0) return fail("Finding not found");
  await audit(ctx, "finding_status_changed", { findingId, status });
  revalidateApp();
  return ok();
};

/** Bulk acknowledge/reopen from the findings table checkboxes. */
export const bulkSetFindingStatus = async (
  formData: FormData,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);

  const status = formData.get("status") === "open" ? "open" : "acknowledged";
  const ids = formData
    .getAll("id")
    .filter((v): v is string => typeof v === "string")
    .slice(0, 500);
  if (ids.length === 0) return fail("Nothing selected");

  const updated = await withTenant(db, ctx.tenant.id, (session) =>
    session
      .update(findings)
      .set({ status })
      .where(
        and(
          inArray(findings.id, ids),
          eq(findings.tenantId, ctx.tenant.id),
          inArray(findings.status, ["open", "acknowledged"]),
        ),
      )
      .returning({ id: findings.id }),
  );
  if (updated.length === 0) return fail("No selected findings can be updated");
  await audit(ctx, "findings_bulk_updated", { count: updated.length, status });
  revalidateApp();
  return ok();
};

const field = (formData: FormData, name: string, max: number): string => {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim().slice(0, max) : "";
};

const parseAnnualValue = (raw: string): number | null => {
  const normalized = raw.replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const cents = Math.round(Number(normalized) * 100);
  return Number.isSafeInteger(cents) && cents >= 0 && cents <= 2_000_000_000
    ? cents
    : null;
};

/** Assign and track a finding without changing its detection lifecycle. */
export const updateFindingWorkflow = async (
  findingId: string,
  formData: FormData,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);

  const remediationStatus = field(formData, "remediationStatus", 30);
  const allowed: RemediationStatus[] = [
    "unassigned",
    "planned",
    "requested",
    "in_progress",
  ];
  if (!allowed.includes(remediationStatus as RemediationStatus)) {
    return fail("Choose a valid remediation status");
  }
  const assigneeMembershipId = field(formData, "assigneeMembershipId", 60);
  const dueDate = field(formData, "dueDate", 10);
  const workflowNote = field(formData, "workflowNote", 2_000);
  const ticketUrl = field(formData, "ticketUrl", 500);
  if (dueDate && !isValidIsoDate(dueDate))
    return fail("Enter a valid due date");
  if (ticketUrl) {
    try {
      const parsed = new URL(ticketUrl);
      if (!["http:", "https:"].includes(parsed.protocol)) throw new Error();
    } catch {
      return fail("Enter a complete http:// or https:// ticket URL");
    }
  }
  if (assigneeMembershipId) {
    const assignee = await withTenant(db, ctx.tenant.id, (session) =>
      session.query.memberships.findFirst({
        where: and(
          eq(memberships.id, assigneeMembershipId),
          eq(memberships.tenantId, ctx.tenant.id),
        ),
        columns: { id: true },
      }),
    );
    if (!assignee) return fail("Choose a member of this workspace");
  }

  const updated = await withTenant(db, ctx.tenant.id, (session) =>
    session
      .update(findings)
      .set({
        remediationStatus: remediationStatus as RemediationStatus,
        assigneeMembershipId: assigneeMembershipId || null,
        dueDate: dueDate || null,
        workflowNote: workflowNote || null,
        ticketUrl: ticketUrl || null,
        remediationRequestedAt:
          remediationStatus === "requested" ? new Date() : null,
      })
      .where(
        and(eq(findings.id, findingId), eq(findings.tenantId, ctx.tenant.id)),
      )
      .returning({ id: findings.id }),
  );
  if (!updated[0]) return fail("Finding not found");
  await audit(ctx, "finding_workflow_updated", {
    findingId,
    remediationStatus,
    assigneeMembershipId: assigneeMembershipId || null,
    dueDate: dueDate || null,
    ticketUrl: ticketUrl || null,
  });
  revalidateApp();
  return ok();
};

/** Create or update one vendor contract renewal. */
export const saveVendorRenewal = async (
  formData: FormData,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);

  const id = field(formData, "id", 60);
  const vendor = field(formData, "vendor", 100);
  const contractName = field(formData, "contractName", 160);
  const renewalDate = field(formData, "renewalDate", 10);
  const noticeDaysRaw = field(formData, "noticeDays", 3);
  const annualValue = field(formData, "annualValue", 30);
  const ownerMembershipId = field(formData, "ownerMembershipId", 60);
  const notes = field(formData, "notes", 2_000);
  if (!vendor) return fail("Enter a vendor");
  if (!contractName) return fail("Enter a contract name");
  if (!isValidIsoDate(renewalDate)) return fail("Enter a valid renewal date");
  const noticeDays = Number.parseInt(noticeDaysRaw || "30", 10);
  if (!Number.isInteger(noticeDays) || noticeDays < 0 || noticeDays > 365) {
    return fail("Notice period must be between 0 and 365 days");
  }
  const annualValueCents = parseAnnualValue(annualValue || "0");
  if (annualValueCents === null)
    return fail("Enter an annual value like 12000");
  if (ownerMembershipId) {
    const owner = await withTenant(db, ctx.tenant.id, (session) =>
      session.query.memberships.findFirst({
        where: and(
          eq(memberships.id, ownerMembershipId),
          eq(memberships.tenantId, ctx.tenant.id),
        ),
        columns: { id: true },
      }),
    );
    if (!owner) return fail("Choose a member of this workspace");
  }
  // The plan fields belong to the Pro renewal savings plan. Without it the
  // form does not show them and a save keeps whatever is stored.
  const planFields: { skuIds?: string[]; targetSeats?: number | null } = {};
  if (hasFeature(ctx.entitlement, "renewalPlans")) {
    const requested = [
      ...new Set(
        formData
          .getAll("skuIds")
          .filter((v): v is string => typeof v === "string" && v.length > 0),
      ),
    ];
    if (requested.length > 200) return fail("Choose fewer subscriptions");
    const known = requested.length
      ? await withTenant(db, ctx.tenant.id, (session) =>
          session.query.tenantSkus.findMany({
            where: and(
              eq(tenantSkus.tenantId, ctx.tenant.id),
              inArray(tenantSkus.skuId, requested),
            ),
            columns: { skuId: true },
          }),
        )
      : [];
    if (known.length !== requested.length)
      return fail("Choose subscriptions from this workspace");
    const targetRaw = field(formData, "targetSeats", 32);
    if (targetRaw !== "" && !/^\d{1,7}$/.test(targetRaw))
      return fail("Target seats must be a whole number from 0 to 1,000,000");
    const targetSeats = targetRaw === "" ? null : Number(targetRaw);
    if (targetSeats !== null && targetSeats > 1_000_000)
      return fail("Target seats must be a whole number from 0 to 1,000,000");
    planFields.skuIds = requested;
    planFields.targetSeats = targetSeats;
  }
  const values = {
    vendor,
    contractName,
    renewalDate,
    noticeDays,
    annualValueCents,
    ownerMembershipId: ownerMembershipId || null,
    notes: notes || null,
    ...planFields,
    updatedAt: new Date(),
  };
  if (id) {
    const changed = await withTenant(db, ctx.tenant.id, (session) =>
      session
        .update(vendorRenewals)
        .set(values)
        .where(
          and(
            eq(vendorRenewals.id, id),
            eq(vendorRenewals.tenantId, ctx.tenant.id),
          ),
        )
        .returning({ id: vendorRenewals.id }),
    );
    if (!changed[0]) return fail("Renewal not found");
    await audit(ctx, "renewal_updated", { id, vendor, renewalDate });
  } else {
    const [created] = await withTenant(db, ctx.tenant.id, (session) =>
      session
        .insert(vendorRenewals)
        .values({ tenantId: ctx.tenant.id, ...values })
        .returning({ id: vendorRenewals.id }),
    );
    await audit(ctx, "renewal_created", {
      id: created?.id,
      vendor,
      renewalDate,
    });
  }
  revalidateApp();
  return ok();
};

export const deleteVendorRenewal = async (
  id: string,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);
  const [deleted] = await withTenant(db, ctx.tenant.id, (session) =>
    session
      .delete(vendorRenewals)
      .where(
        and(
          eq(vendorRenewals.id, id),
          eq(vendorRenewals.tenantId, ctx.tenant.id),
        ),
      )
      .returning({ id: vendorRenewals.id, vendor: vendorRenewals.vendor }),
  );
  if (!deleted) return fail("Renewal not found");
  await audit(ctx, "renewal_deleted", { id, vendor: deleted.vendor });
  revalidateApp();
  return ok();
};

/** Update a price book entry (euros/dollars as decimal string) and re-run analysis. */
export const updatePrice = async (
  skuId: string,
  price: string,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);

  // Strict parse (shared with the bulk import): "14.90" or German "14,90",
  // 0..100000. Saving 0 keeps marking the row as unpriced, exactly as before.
  const cents = parsePriceValue(price);
  if (cents === null) {
    return fail("Enter a price like 12,50 or 14.90");
  }

  const updated = await withTenant(db, ctx.tenant.id, (session) =>
    session
      .update(priceBook)
      .set({
        monthlyPriceCents: cents,
        source: "custom",
        updatedAt: new Date(),
      })
      .where(
        and(eq(priceBook.tenantId, ctx.tenant.id), eq(priceBook.skuId, skuId)),
      )
      .returning({ skuId: priceBook.skuId }),
  );
  if (updated.length === 0) return fail("Unknown SKU");

  await audit(ctx, "price_updated", { skuId, monthlyPriceCents: cents });
  return refreshAnalysis(ctx.tenant.id);
};

export type ImportPricesResult = ActionResult & {
  /** Price book rows written. */
  applied: number;
  /** Keys that matched nothing in this workspace (deduplicated, in order). */
  skipped: string[];
  /** Lines that could not be parsed at all. */
  invalid: number;
};

/**
 * Bulk price import from pasted CSV lines (key,monthly price). Keys may be an
 * M365 skuId or skuPartNumber, or a connector key like adobe:<product> /
 * zoom:<product>; unknown keys are skipped, never an error. Matching rows are
 * upserted as source "custom" and the analysis re-runs once.
 */
export const importPrices = async (
  formData: FormData,
): Promise<ImportPricesResult> => {
  const none = (r: ActionResult): ImportPricesResult => ({
    ...r,
    applied: 0,
    skipped: [],
    invalid: 0,
  });
  const ctx = await apiAccess("admin");
  if (!ctx) return none(fail("Not allowed"));
  if (ctx.tenant.isDemo) return none(fail(DEMO_READONLY));

  const raw = formData.get("csv");
  const text = typeof raw === "string" ? raw : "";
  if (text.trim() === "") return none(fail("Paste at least one line"));
  if (text.length > 200_000) return none(fail("Paste is too large"));

  const { rows, invalid } = parsePrices(text);

  // Resolve keys case-insensitively to the canonical price book skuId:
  // existing price book keys (GUIDs and provider:product) plus the tenant's
  // SKU part numbers. Two reads, one write, no per-row queries.
  const [bookRows, skuRows] = await withTenant(db, ctx.tenant.id, (session) =>
    Promise.all([
      session.query.priceBook.findMany({
        where: eq(priceBook.tenantId, ctx.tenant.id),
        columns: { skuId: true },
      }),
      session.query.tenantSkus.findMany({
        where: eq(tenantSkus.tenantId, ctx.tenant.id),
        columns: { skuId: true, skuPartNumber: true },
      }),
    ]),
  );
  const canonical = new Map<string, string>();
  for (const r of bookRows) canonical.set(r.skuId.toLowerCase(), r.skuId);
  for (const s of skuRows) {
    canonical.set(s.skuId.toLowerCase(), s.skuId);
    canonical.set(s.skuPartNumber.toLowerCase(), s.skuId);
  }

  const skipped: string[] = [];
  const seenSkipped = new Set<string>();
  const bySku = new Map<string, number>(); // dedupe: last line per key wins
  for (const row of rows) {
    const skuId = canonical.get(row.key.toLowerCase());
    if (!skuId) {
      if (!seenSkipped.has(row.key)) {
        seenSkipped.add(row.key);
        skipped.push(row.key);
      }
      continue;
    }
    bySku.set(skuId, row.cents);
  }

  if (bySku.size === 0) {
    return {
      // Trailing period: the form appends the skipped/unparsed sentences.
      ...fail("No lines matched a product in this workspace."),
      applied: 0,
      skipped,
      invalid: invalid.length,
    };
  }

  await withTenant(db, ctx.tenant.id, (session) =>
    session
      .insert(priceBook)
      .values(
        [...bySku.entries()].map(([skuId, cents]) => ({
          tenantId: ctx.tenant.id,
          skuId,
          monthlyPriceCents: cents,
          source: "custom" as const,
          updatedAt: new Date(),
        })),
      )
      .onConflictDoUpdate({
        target: [priceBook.tenantId, priceBook.skuId],
        set: {
          monthlyPriceCents: sql`excluded.monthly_price_cents`,
          source: sql`excluded.source`,
          updatedAt: sql`excluded.updated_at`,
        },
      }),
  );
  await audit(ctx, "prices_imported", {
    applied: bySku.size,
    skipped: skipped.length,
    invalid: invalid.length,
  });
  const result = await refreshAnalysis(ctx.tenant.id);
  return { ...result, applied: bySku.size, skipped, invalid: invalid.length };
};

/** Rows mirrored from a shared team follow that team, not this workspace. */
const TEAM_MANAGED =
  "This person comes from the shared team. The owner of the plan manages them, or a workspace owner can turn off team access.";

/** Invite a member by email/UPN; they get access on their first sign-in. */
export const addMember = async (formData: FormData): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) {
    return fail(
      "The demo workspace keeps its members fixed. Connect your own tenant to manage people.",
    );
  }

  const emailRaw = formData.get("email");
  const roleRaw = formData.get("role");
  const email =
    typeof emailRaw === "string" ? emailRaw.trim().toLowerCase() : "";
  const role = (
    typeof roleRaw === "string" ? roleRaw : "viewer"
  ) as MembershipRole;

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("Invalid email");
  if (!["viewer", "admin", "owner"].includes(role)) return fail("Invalid role");
  if (role === "owner" && ctx.membership.role !== "owner") {
    return fail("Only owners can add owners");
  }
  if (
    !(await rateLimitDurable(
      `invite:${ctx.tenant.id}`,
      20,
      60 * 60 * 1000,
      "deny",
    ))
  ) {
    return fail("Too many invites this hour, please try again later");
  }

  // An invite must never change the role of someone who has already signed
  // in (that would bypass the owner-removal rule below); only an UNCLAIMED
  // invite may be re-sent with a corrected role, restarting its expiry.
  // Case-insensitive match: import-created memberships can store mixed case.
  const existing = await withTenant(db, ctx.tenant.id, (session) =>
    session.query.memberships.findFirst({
      where: and(
        eq(memberships.tenantId, ctx.tenant.id),
        eq(sql`lower(${memberships.email})`, email),
      ),
    }),
  );
  // An object id means the person has signed in. An invite must not re-role a member.
  if (existing?.oid) {
    return fail("That address is already a member of this workspace");
  }
  if (existing?.role === "owner" && ctx.membership.role !== "owner") {
    return fail("Only owners can change an owner invite");
  }
  if (existing?.mspTeamMemberId) return fail(TEAM_MANAGED);
  if (existing) {
    await withTenant(db, ctx.tenant.id, (session) =>
      session
        .update(memberships)
        .set({ role, createdAt: new Date() })
        .where(eq(memberships.id, existing.id)),
    );
  } else {
    // onConflictDoNothing: a concurrent identical invite wins harmlessly.
    await withTenant(db, ctx.tenant.id, (session) =>
      session
        .insert(memberships)
        .values({ tenantId: ctx.tenant.id, email, role })
        .onConflictDoNothing(),
    );
  }
  await audit(ctx, "member_added", { email, role });

  // Invite email: never from the public demo workspace (open-relay risk),
  // and never a reason for the invite itself to fail.
  if (!ctx.tenant.isDemo && emailEnabled()) {
    try {
      await sendEmail({
        to: [email],
        subject: `${ctx.user.name || ctx.membership.email} invited you to LicenseMeter (${ctx.tenant.name ?? "workspace"})`,
        html: inviteHtml({
          inviterName: ctx.user.name || ctx.membership.email,
          tenantName: workspaceLabel(ctx.tenant),
          role,
          appUrl: siteUrl(),
        }),
      });
    } catch (err) {
      console.error("[invite] email failed", withoutQueryParams(err));
    }
  }

  revalidateApp();
  return ok();
};

/** Resend a pending invite: resets the 14-day expiry and re-sends the email. */
export const resendInvite = async (
  membershipId: string,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) {
    return fail(
      "The demo workspace keeps its members fixed. Connect your own tenant to manage people.",
    );
  }

  const target = await withTenant(db, ctx.tenant.id, (session) =>
    session.query.memberships.findFirst({
      where: and(
        eq(memberships.id, membershipId),
        eq(memberships.tenantId, ctx.tenant.id),
      ),
    }),
  );
  if (!target) return fail("Invite not found");
  if (target.mspTeamMemberId) return fail(TEAM_MANAGED);
  if (target.oid) return fail("This member has already signed in");
  if (
    !(await rateLimitDurable(
      `resend:${ctx.tenant.id}`,
      10,
      60 * 60 * 1000,
      "deny",
    ))
  ) {
    return fail("Too many resends this hour");
  }

  await withTenant(db, ctx.tenant.id, (session) =>
    session
      .update(memberships)
      .set({ createdAt: new Date() })
      .where(eq(memberships.id, target.id)),
  );
  await audit(ctx, "invite_resent", { email: target.email });

  if (!ctx.tenant.isDemo && emailEnabled()) {
    try {
      await sendEmail({
        to: [target.email],
        subject: `${ctx.user.name || ctx.membership.email} invited you to LicenseMeter (${ctx.tenant.name ?? "workspace"})`,
        html: inviteHtml({
          inviterName: ctx.user.name || ctx.membership.email,
          tenantName: workspaceLabel(ctx.tenant),
          role: target.role,
          appUrl: siteUrl(),
        }),
      });
    } catch (err) {
      console.error("[invite] resend email failed", withoutQueryParams(err));
    }
  }
  revalidateApp();
  return ok();
};

export const removeMember = async (
  membershipId: string,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) {
    return fail(
      "The demo workspace keeps its members fixed. Connect your own tenant to manage people.",
    );
  }

  const target = await withTenant(db, ctx.tenant.id, (session) =>
    session.query.memberships.findFirst({
      where: and(
        eq(memberships.id, membershipId),
        eq(memberships.tenantId, ctx.tenant.id),
      ),
    }),
  );
  if (!target) return fail("Member not found");
  if (target.mspTeamMemberId) return fail(TEAM_MANAGED);
  if (target.role === "owner" && ctx.membership.role !== "owner") {
    return fail("Only owners can remove owners");
  }
  if (target.id === ctx.membership.id)
    return fail("You cannot remove yourself");

  await withTenant(db, ctx.tenant.id, (session) =>
    session.transaction(async (tx) => {
      await tx.delete(memberships).where(eq(memberships.id, target.id));
      if (target.oid) {
        await tx
          .delete(consentStates)
          .where(pendingApprovalLinks(ctx.tenant.id, target.oid));
      }
    }),
  );
  await audit(ctx, "member_removed", {
    email: target.email,
    role: target.role,
  });
  revalidateApp();
  return ok();
};

/**
 * Change an existing member's (or pending invite's) role in place: the separate,
 * guarded path that addMember's "already a member" block deliberately leaves out.
 * Granting or revoking owner stays owner-only, and you cannot change your own
 * role. Together these keep at least one owner without counting rows: demoting an
 * owner requires being a DIFFERENT owner, so the actor always remains one.
 */
export const changeMemberRole = async (
  membershipId: string,
  newRole: MembershipRole,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) {
    return fail(
      "The demo workspace keeps its members fixed. Connect your own tenant to manage people.",
    );
  }
  if (!["viewer", "admin", "owner"].includes(newRole)) {
    return fail("Invalid role");
  }

  const target = await withTenant(db, ctx.tenant.id, (session) =>
    session.query.memberships.findFirst({
      where: and(
        eq(memberships.id, membershipId),
        eq(memberships.tenantId, ctx.tenant.id),
      ),
    }),
  );
  if (!target) return fail("Member not found");
  if (target.mspTeamMemberId) return fail(TEAM_MANAGED);
  if (target.id === ctx.membership.id) {
    return fail("You cannot change your own role");
  }
  // Granting OR revoking ownership is owner-only (mirrors addMember/removeMember).
  if (
    (newRole === "owner" || target.role === "owner") &&
    ctx.membership.role !== "owner"
  ) {
    return fail("Only owners can change the owner role");
  }
  if (target.role === newRole) return ok();

  await withTenant(db, ctx.tenant.id, (session) =>
    session.transaction(async (tx) => {
      await tx
        .update(memberships)
        .set({ role: newRole })
        .where(eq(memberships.id, target.id));
      if (target.oid && (newRole === "viewer" || target.role === "owner")) {
        await tx
          .delete(consentStates)
          .where(pendingApprovalLinks(ctx.tenant.id, target.oid));
      }
    }),
  );
  await audit(ctx, "member_role_changed", {
    email: target.email,
    from: target.role,
    to: newRole,
  });
  revalidateApp();
  return ok();
};

const MEMBERS_DEMO_READONLY =
  "The demo workspace keeps its members fixed. Connect your own tenant to manage people.";

const domainJoinModeSchema = z.enum(["off", "approval", "auto"]);
const joinRequestIdSchema = z.guid();

/**
 * Owner-only: how verified colleagues on the workspace's email domain get in.
 * Only meaningful for the workspace colleagues are matched to (connected to a
 * Microsoft tenant, or holding a corporate email domain); everywhere else the
 * setting is refused rather than stored unused.
 */
export const setDomainJoinMode = async (
  mode: DomainJoinMode,
): Promise<ActionResult> => {
  const ctx = await apiAccess("owner");
  if (!ctx) return fail("Only owners can change who can join");
  if (ctx.tenant.isDemo) return fail(MEMBERS_DEMO_READONLY);
  const parsed = domainJoinModeSchema.safeParse(mode);
  if (!parsed.success) return fail("Invalid option");
  if (!(await holdsJoinableDomain(db, ctx.tenant))) {
    return fail("This workspace has no company email domain to join by");
  }
  if (ctx.tenant.domainJoinMode === parsed.data) return ok();

  await withTenant(db, ctx.tenant.id, (session) =>
    session
      .update(tenants)
      .set({ domainJoinMode: parsed.data })
      .where(eq(tenants.id, ctx.tenant.id)),
  );
  await audit(ctx, "domain_join_mode_changed", {
    from: ctx.tenant.domainJoinMode,
    to: parsed.data,
  });
  revalidateApp();
  return ok();
};

/**
 * Approve a colleague's access request: links a viewer membership and tells
 * the requester. Scoped to the active workspace, and safe to repeat: a second
 * click finds the request already approved and changes nothing.
 */
export const approveJoinRequest = async (
  requestId: string,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(MEMBERS_DEMO_READONLY);
  const id = joinRequestIdSchema.safeParse(requestId);
  if (!id.success) return fail("Request not found");
  if (
    !(await rateLimitDurable(
      `join-decide:${ctx.tenant.id}`,
      60,
      60 * 60 * 1000,
      "deny",
    ))
  ) {
    return fail("Too many decisions this hour, please try again later");
  }

  const result = await approveJoinRequestRow(db, {
    tenantId: ctx.tenant.id,
    requestId: id.data,
    decidedByMembershipId: ctx.membership.id,
  });
  if (result.status === "not_found") return fail("Request not found");
  if (result.status === "conflict") {
    return fail(
      "This request was already declined. Invite the person instead.",
    );
  }
  if (result.status === "identity_missing") {
    return fail(
      "This request has no Microsoft identity. Decline it and invite the person again.",
    );
  }
  if (result.status === "address_taken") {
    return fail(
      "Another member of this workspace already uses that email address. Remove that member first, or decline the request.",
    );
  }
  if (result.changed) {
    const { email } = result.request;
    await audit(ctx, "member_join_approved", { email, role: "viewer" });
    // Best-effort and deferred: the approval stands even if the mail fails.
    after(() => sendJoinApproved(ctx.tenant, email).catch(() => null));
  }
  revalidateApp();
  return ok();
};

/** Decline an access request and notify the requester once. */
export const declineJoinRequest = async (
  requestId: string,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(MEMBERS_DEMO_READONLY);
  const id = joinRequestIdSchema.safeParse(requestId);
  if (!id.success) return fail("Request not found");

  const result = await declineJoinRequestRow(db, {
    tenantId: ctx.tenant.id,
    requestId: id.data,
    decidedByMembershipId: ctx.membership.id,
  });
  if (result.status === "not_found") return fail("Request not found");
  if (result.status === "conflict") {
    return fail(
      "This request was already approved. Remove the member instead.",
    );
  }
  if (result.changed) {
    await audit(ctx, "member_join_declined", { email: result.request.email });
    after(() =>
      sendJoinDeclined(ctx.tenant, result.request.email).catch(() => null),
    );
  }
  revalidateApp();
  return ok();
};

/** Per-workspace inactivity threshold (days) for the inactive-users rule. */
export const setInactiveDays = async (
  formData: FormData,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);
  const raw = formData.get("days");
  const days = typeof raw === "string" ? Number.parseInt(raw, 10) : NaN;
  if (!Number.isInteger(days) || days < 7 || days > 365) {
    return fail("Threshold must be between 7 and 365 days");
  }
  await withTenant(db, ctx.tenant.id, (session) =>
    session
      .update(tenants)
      .set({ inactiveDays: days })
      .where(eq(tenants.id, ctx.tenant.id)),
  );
  await audit(ctx, "threshold_changed", { inactiveDays: days });
  return refreshAnalysis(ctx.tenant.id, {
    previousInactiveDays: ctx.tenant.inactiveDays,
  });
};

/**
 * Accounts kept out of per-user findings (service, room or shared accounts),
 * as case-insensitive globs over UPN or display name. Re-runs the analysis so
 * open findings of newly excluded accounts resolve right away.
 */
export const setFindingExclusions = async (
  formData: FormData,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);
  const raw = formData.get("patterns");
  if (typeof raw !== "string") return fail("Enter one pattern per line");
  if (raw.length > MAX_EXCLUSIONS * (MAX_EXCLUSION_LENGTH + 2)) {
    return fail(`Use at most ${MAX_EXCLUSIONS} patterns`);
  }
  const parsed = parseExclusions(raw);
  if (!parsed.ok) return fail(parsed.error);
  await withTenant(db, ctx.tenant.id, (session) =>
    session
      .update(tenants)
      .set({ findingExclusions: parsed.patterns })
      .where(eq(tenants.id, ctx.tenant.id)),
  );
  await audit(ctx, "finding_exclusions_changed", {
    patterns: parsed.patterns.length,
  });
  return refreshAnalysis(ctx.tenant.id);
};

/**
 * Sign-in dates exported from on-premises Active Directory, which Microsoft
 * Graph does not provide. They count as activity for matching synced accounts.
 */
export const importOnPremisesLogons = async (
  formData: FormData,
): Promise<ActionResult & { matched?: number; unmatched?: number }> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);
  const tenantId = ctx.tenant.id;
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0)
    return fail("Choose the exported CSV file.");
  if (file.size > 5 * 1024 * 1024)
    return fail("The file must be 5 MB or smaller.");
  if (!(await rateLimitDurable(`adlogons:${tenantId}`, 10, 60 * 60 * 1000)))
    return fail("Too many imports. Please try again later.");
  const parsed = parseOnPremisesLogons(await file.text());
  if (!parsed.ok) return fail(parsed.error);

  const matched = await withSourceLock(tenantId, (tx) =>
    saveOnPremisesLogons(tx, tenantId, parsed.logons),
  );
  if (matched === 0)
    return fail(
      "No user in the file matches an account synced from Active Directory. Check the UserPrincipalName column, or run a sync first.",
    );
  const unmatched = parsed.logons.size - matched;
  await audit(ctx, "on_premises_logons_imported", { matched, unmatched });
  const refreshed = await refreshAnalysis(tenantId);
  return refreshed.ok ? { ok: true, matched, unmatched } : refreshed;
};

/**
 * Organization-wide statement of E5 capability groups not used (Pro + admin only).
 * Validated against the five known group keys, written to the audit log, and
 * immediately re-runs the waste analysis so usage-tier E5 -> E3 findings update.
 */
export const setRightSizeUnusedFeatures = async (
  features: unknown,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);
  if (!hasFeature(ctx.entitlement, "rightSizing")) {
    return fail("Right-sizing settings are included in Pro.");
  }
  if (!Array.isArray(features)) return fail("Invalid feature selection");
  const normalized: RightSizeCapabilityGroup[] = [];
  for (const item of features) {
    if (typeof item !== "string" || !isRightSizeCapabilityGroup(item)) {
      return fail("Unknown feature group");
    }
    if (!normalized.includes(item)) normalized.push(item);
  }
  // Canonical order so repeated saves with the same set store identically.
  const ordered = RIGHT_SIZE_CAPABILITY_KEYS.filter((k) =>
    normalized.includes(k),
  );
  await withTenant(db, ctx.tenant.id, (session) =>
    session
      .update(tenants)
      .set({ rightSizeUnusedFeatures: ordered })
      .where(eq(tenants.id, ctx.tenant.id)),
  );
  await audit(ctx, "right_size_statement_changed", {
    features: ordered,
    count: ordered.length,
  });
  return refreshAnalysis(ctx.tenant.id);
};

/** Email alerts when a sync finds new offboarding leaks. */
export const setLeakAlerts = async (
  enabled: boolean,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);
  await withTenant(db, ctx.tenant.id, (session) =>
    session
      .update(tenants)
      .set({ leakAlerts: enabled === true })
      .where(eq(tenants.id, ctx.tenant.id)),
  );
  await audit(ctx, "leak_alerts_changed", { enabled: enabled === true });
  revalidateApp();
  return ok();
};

/**
 * Renewal reminders belong to the renewal savings plan. Switching them on
 * needs the plan; switching them off is always allowed, so a lapsed plan can
 * still opt out. The reminder job checks the plan again on every run.
 */
const renewalRemindersRefused = (
  ctx: AccessContext,
  enabled: boolean,
): ActionResult | null =>
  enabled && !hasFeature(ctx.entitlement, "renewalPlans")
    ? fail("Renewal reminders are included in Pro.")
    : null;

/** Workspace switch for the 90, 60 and 30 day renewal reminders. */
export const setRenewalAlerts = async (
  enabled: boolean,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);
  if (typeof enabled !== "boolean") return fail("Invalid value");
  const refused = renewalRemindersRefused(ctx, enabled);
  if (refused) return refused;
  await withTenant(db, ctx.tenant.id, (session) =>
    session
      .update(tenants)
      .set({ renewalAlerts: enabled })
      .where(eq(tenants.id, ctx.tenant.id)),
  );
  await audit(ctx, "renewal_alerts_changed", { enabled });
  revalidateApp();
  return ok();
};

/** Monthly PDF waste report emailed to workspace owners/admins. */
export const setMonthlyReport = async (
  enabled: boolean,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);
  await withTenant(db, ctx.tenant.id, (session) =>
    session
      .update(tenants)
      .set({ monthlyReport: enabled === true })
      .where(eq(tenants.id, ctx.tenant.id)),
  );
  await audit(ctx, "monthly_report_changed", { enabled: enabled === true });
  revalidateApp();
  return ok();
};

/**
 * Personal email preference of the signed-in owner/admin for this workspace:
 * whether they get the weekly digest, the monthly report or the renewal
 * reminders. Only touches the caller's own membership; the workspace-level
 * switches stay separate.
 */
export const setMyEmailPreference = async (
  job: "digest" | "report" | "renewal" | "trial",
  enabled: boolean,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);
  if (
    job !== "digest" &&
    job !== "report" &&
    job !== "renewal" &&
    job !== "trial"
  )
    return fail("Unknown email");
  if (typeof enabled !== "boolean") return fail("Invalid value");
  if (job === "renewal") {
    const refused = renewalRemindersRefused(ctx, enabled);
    if (refused) return refused;
  }

  await withTenant(db, ctx.tenant.id, (session) =>
    session
      .update(memberships)
      .set(
        job === "digest"
          ? { digestOptOut: !enabled }
          : job === "report"
            ? { reportOptOut: !enabled }
            : job === "trial"
              ? { trialOptOut: !enabled }
              : { renewalOptOut: !enabled },
      )
      .where(eq(memberships.id, ctx.membership.id)),
  );
  await audit(ctx, "email_preference_changed", { email: job, enabled });
  revalidateApp();
  return ok();
};

/**
 * The workspace's one shared notification address, a team mailbox that gets
 * the workspace email in addition to the owners and admins. Adding one only
 * files a request: the address receives nothing until somebody reading that
 * mailbox confirms the emailed link.
 */

/** Verification sends per workspace and day; every one mails a stranger. */
const VERIFICATION_SENDS_PER_DAY = 5;

const sendVerification = async (
  ctx: AccessContext,
  email: string,
): Promise<ActionResult> => {
  const allowed = await rateLimitDurable(
    `notification-address:${ctx.tenant.id}`,
    VERIFICATION_SENDS_PER_DAY,
    24 * 60 * 60 * 1000,
    "deny",
  );
  if (!allowed) {
    return fail("Too many confirmation emails today. Try again tomorrow.");
  }
  if (!(await requestVerification(ctx.tenant.id, email))) {
    return fail("The confirmation email could not be sent to that address.");
  }
  await audit(ctx, "notification_address_requested", { email });
  revalidateApp();
  return ok();
};

export const requestNotificationAddress = async (
  formData: FormData,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);
  const parsed = sharedAddressSchema.safeParse(formData.get("email"));
  if (!parsed.success) return fail("Enter a valid email address");
  return sendVerification(ctx, parsed.data);
};

/** Send the pending request's link again; the older link stops working. */
export const resendNotificationAddress = async (): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);
  const row = await loadSharedAddress(ctx.tenant.id);
  if (!row?.pendingEmail) return fail("No address is waiting for confirmation");
  return sendVerification(ctx, row.pendingEmail);
};

export const removeNotificationAddress = async (): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);
  const row = await loadSharedAddress(ctx.tenant.id);
  if (!row) return ok();
  await removeSharedAddress(ctx.tenant.id);
  await audit(ctx, "notification_address_removed", {
    email: row.email ?? row.pendingEmail,
  });
  revalidateApp();
  return ok();
};

/** One of the emails the shared address receives. */
export const setNotificationAddressPreference = async (
  job: SharedEmailJob,
  enabled: boolean,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);
  if (
    job !== "digest" &&
    job !== "report" &&
    job !== "leak" &&
    job !== "renewal"
  ) {
    return fail("Unknown email");
  }
  if (typeof enabled !== "boolean") return fail("Invalid value");
  if (job === "renewal") {
    const refused = renewalRemindersRefused(ctx, enabled);
    if (refused) return refused;
  }
  await setSharedJob(ctx.tenant.id, job, enabled);
  await audit(ctx, "notification_address_preference_changed", {
    email: job,
    enabled,
  });
  revalidateApp();
  return ok();
};

/**
 * Recovery for workspace email that went wrong: mail the leak findings that
 * are open right now, and clear an address the mail provider blocked.
 */

/** Requested sends per workspace and day; every one mails real people. */
const CURRENT_FINDINGS_SENDS_PER_DAY = 3;

export type CurrentFindingsActionResult = ActionResult & {
  /** What the send did, so Settings can report it back. */
  summary?: CurrentFindingsResult;
};

/**
 * Mail the current offboarding leaks to the owners, the admins and the
 * confirmed shared address. Explicitly requested mail: it turns no scheduled
 * email on and changes nobody's preferences.
 */
export const sendCurrentFindingsEmail =
  async (): Promise<CurrentFindingsActionResult> => {
    const ctx = await apiAccess("admin");
    if (!ctx) return fail("Not allowed");
    if (ctx.tenant.isDemo) return fail(DEMO_READONLY);
    const allowed = await rateLimitDurable(
      `current-findings:${ctx.tenant.id}`,
      CURRENT_FINDINGS_SENDS_PER_DAY,
      24 * 60 * 60 * 1000,
      "deny",
    );
    if (!allowed) {
      return fail("Too many requested emails today. Try again tomorrow.");
    }

    const summary = await sendCurrentFindings(ctx.tenant);
    await audit(ctx, "current_findings_sent", {
      findings: summary.findings,
      sent: summary.sent,
      skippedBlocked: summary.skippedBlocked,
      failed: summary.failed,
    });
    revalidateApp();
    return { ok: true, summary };
  };

/**
 * Clear one blocked address for this workspace, so the next send reaches it
 * again. Tenant-scoped: the same address stays blocked elsewhere.
 */
export const removeEmailBlock = async (
  email: string,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);
  const address = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!address) return fail("Unknown address");

  const [removed] = await withTenant(db, ctx.tenant.id, (session) =>
    session
      .delete(emailBlocks)
      .where(
        and(
          eq(emailBlocks.tenantId, ctx.tenant.id),
          eq(emailBlocks.email, address),
        ),
      )
      .returning({ email: emailBlocks.email }),
  );
  if (!removed) return fail("That address is not blocked");
  await audit(ctx, "email_block_removed", { email: address });
  revalidateApp();
  return ok();
};

/** Mark one phase of the per-user dashboard tour complete. */
export const markTourDone = async (
  phase: "welcome" | "data",
): Promise<ActionResult> => {
  const ctx = await apiAccess("viewer");
  if (!ctx) return fail("Not allowed");
  if (phase !== "welcome" && phase !== "data") return fail("Unknown tour");

  await withTenant(db, ctx.tenant.id, (session) =>
    session
      .update(memberships)
      .set(
        phase === "welcome"
          ? { welcomeTourAt: new Date() }
          : { dataTourAt: new Date() },
      )
      .where(eq(memberships.id, ctx.membership.id)),
  );
  await audit(ctx, "tour_done", { phase });
  revalidateApp();
  return ok();
};

/** Reset the caller's tour state so the dashboard tour can be replayed. */
export const resetTour = async (): Promise<ActionResult> => {
  const ctx = await apiAccess("viewer");
  if (!ctx) return fail("Not allowed");

  await withTenant(db, ctx.tenant.id, (session) =>
    session
      .update(memberships)
      .set({ welcomeTourAt: null, dataTourAt: null })
      .where(eq(memberships.id, ctx.membership.id)),
  );
  await audit(ctx, "tour_reset");
  revalidateApp();
  return ok();
};

export type CurrencyChangeResult = ActionResult & {
  rate?: number;
  asOf?: string;
  from?: string;
  to?: string;
};

/**
 * Change the workspace reporting currency without relabelling the same raw
 * numbers. Prices, current findings and trend history are converted together
 * at the latest ECB reference rate; runAnalysis then rebuilds derived values.
 */
export const setCurrency = async (
  currency: string,
): Promise<CurrencyChangeResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);
  if (!isSupportedCurrency(currency)) {
    return fail("Unsupported currency");
  }
  if (!isSupportedCurrency(ctx.tenant.currency)) {
    return fail("The current workspace currency is unsupported");
  }
  const from = ctx.tenant.currency;
  let reference;
  let rate = 1;
  let targetPerEur = 1;
  if (from !== currency) {
    const running = await withTenant(db, ctx.tenant.id, (session) =>
      session.query.syncRuns.findFirst({
        where: and(
          eq(syncRuns.tenantId, ctx.tenant.id),
          eq(syncRuns.status, "running"),
        ),
        columns: { id: true },
      }),
    );
    if (running) return fail("Wait for the current sync to finish, then retry");

    try {
      reference = await fetchEcbReferenceRates();
      rate = rateBetween(reference, from, currency);
      targetPerEur = rateBetween(reference, "EUR", currency);
    } catch (error) {
      console.error(
        "currency change: ECB reference rates unavailable",
        withoutQueryParams(error),
      );
      return fail("Exchange rates are temporarily unavailable. Please retry.");
    }
  }

  try {
    const result = await withTenant(db, ctx.tenant.id, (session) =>
      session.transaction(async (tx) => {
        const [lockedTenant] = await tx
          .select({ currency: tenants.currency })
          .from(tenants)
          .where(eq(tenants.id, ctx.tenant.id))
          .for("update");
        if (lockedTenant?.currency === currency) return "unchanged";
        if (lockedTenant?.currency !== from) return "stale";
        const convertedPrice = sql<number>`round(${priceBook.monthlyPriceCents}::numeric * ${rate})::integer`;
        const convertedSavings = sql<number>`round(${savingsLedger.monthlyCents}::numeric * ${rate})::integer`;
        const convertedImpact = sql<number>`round(${findings.monthlyImpactCents}::numeric * ${rate})::integer`;
        const convertedSpend = sql<number>`round(${snapshots.totalMonthlySpendCents}::numeric * ${rate})::integer`;
        const convertedWaste = sql<number>`round(${snapshots.totalMonthlyWasteCents}::numeric * ${rate})::integer`;
        const convertedRightSize = sql<
          number | null
        >`case when ${snapshots.rightSizeMonthlyCents} is null then null else round(${snapshots.rightSizeMonthlyCents}::numeric * ${rate})::integer end`;
        const convertedAnnualValue = sql<number>`round(${vendorRenewals.annualValueCents}::numeric * ${rate})::integer`;

        await tx
          .update(priceBook)
          .set({ monthlyPriceCents: convertedPrice, updatedAt: new Date() })
          .where(eq(priceBook.tenantId, ctx.tenant.id));
        await tx
          .update(findings)
          .set({ monthlyImpactCents: convertedImpact })
          .where(eq(findings.tenantId, ctx.tenant.id));
        await tx
          .update(savingsLedger)
          .set({ monthlyCents: convertedSavings, currency })
          .where(
            and(
              eq(savingsLedger.tenantId, ctx.tenant.id),
              eq(savingsLedger.currency, from),
            ),
          );
        await tx
          .update(snapshots)
          .set({
            totalMonthlySpendCents: convertedSpend,
            totalMonthlyWasteCents: convertedWaste,
            rightSizeMonthlyCents: convertedRightSize,
          })
          .where(eq(snapshots.tenantId, ctx.tenant.id));
        await tx
          .update(vendorRenewals)
          .set({
            annualValueCents: convertedAnnualValue,
            updatedAt: new Date(),
          })
          .where(eq(vendorRenewals.tenantId, ctx.tenant.id));
        await tx
          .update(tenants)
          .set({
            currency,
            currencyRatePpm: Math.round(targetPerEur * 1_000_000),
          })
          .where(eq(tenants.id, ctx.tenant.id));
        return "converted";
      }),
    );
    if (result === "stale")
      return fail("The workspace currency changed. Refresh and retry.");
    if (result === "unchanged" || !reference) return ok();
  } catch (error) {
    console.error(
      "currency change: conversion failed",
      withoutQueryParams(error),
    );
    return fail("Currency conversion failed. No values were changed.");
  }

  try {
    await audit(ctx, "currency_changed", {
      from,
      to: currency,
      rate,
      source: "ECB",
      asOf: reference.asOf,
    });
    await runAnalysis(ctx.tenant.id);
  } catch (error) {
    // The atomic conversion already left stored and derived amounts internally
    // consistent. A later price edit or sync will rebuild the same values.
    console.error(
      "currency change: post-conversion refresh failed",
      withoutQueryParams(error),
    );
  }
  revalidateApp();
  return { ok: true, rate, asOf: reference.asOf, from, to: currency };
};

/** Manual sync trigger from the Overview page. */
/**
 * Manual sync. `runId` names the run this call started, or the one already in
 * flight that the concurrency lock handed back, so the client can recognise
 * that run's result even when it started before the click.
 */
export const triggerSync = async (): Promise<
  ActionResult & { runId?: string }
> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail(DEMO_READONLY);
  await audit(ctx, "sync_triggered", {});
  const result = await runSync(ctx.tenant.id, { deadline: requestDeadline() });
  if (result.runId === null)
    return fail("Wait for the current workspace update to finish, then retry");
  revalidateApp();
  return {
    ...(result.status === "failed"
      ? fail("Sync failed; see sync history")
      : ok()),
    runId: result.runId,
  };
};

/** Connect the Adobe Admin Console (UMAPI server-to-server credentials). */
export const connectAdobe = async (
  formData: FormData,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo)
    return fail("The demo workspace ships with demo Adobe data");

  const read = (name: string) => {
    const v = formData.get(name);
    return typeof v === "string" ? v.trim() : "";
  };
  const orgId = read("orgId");
  const clientId = read("clientId");
  const clientSecret = read("clientSecret");
  if (!orgId || !clientId || !clientSecret)
    return fail("All three fields are required");
  if ([orgId, clientId, clientSecret].some((v) => v.length > 200)) {
    return fail("Credential value too long");
  }

  // Validate against Adobe before storing anything.
  try {
    await new UmapiClient({ orgId, clientId, clientSecret }).getUsers();
  } catch {
    return fail(
      "Adobe rejected the credentials. Check the values and try again",
    );
  }

  const adobeAad = secretAad(ctx.tenant.id, "adobe", "clientSecretEnc");
  // Under the source lock with a new generation: data a running sync read
  // under the previous credentials is then never written (see connectorPurge).
  await withSourceLock(ctx.tenant.id, (tx) =>
    tx
      .insert(adobeConnections)
      .values({
        tenantId: ctx.tenant.id,
        orgId,
        clientId,
        clientSecretEnc: encryptSecret(clientSecret, adobeAad),
      })
      .onConflictDoUpdate({
        target: adobeConnections.tenantId,
        set: {
          orgId,
          clientId,
          clientSecretEnc: encryptSecret(clientSecret, adobeAad),
          lastSyncStatus: null,
          lastSyncAt: null,
          generation: sql`gen_random_uuid()`,
        },
      }),
  );
  await audit(ctx, "adobe_connected", { orgId });
  // Sync after the response, not inline; see connectSaasConnector.
  after(() => runSync(ctx.tenant.id, { deadline: requestDeadline() }));
  revalidateApp();
  return ok();
};

/** Remove the Adobe connection, its synced users and its findings. */
export const disconnectAdobe = async (): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo)
    return fail("The demo workspace ships with demo Adobe data");

  await purgeAdobeSource(ctx.tenant.id);
  await audit(ctx, "adobe_disconnected", {});
  return refreshAnalysis(ctx.tenant.id, { removedSources: ["adobe"] });
};

/** Connect an API-based SaaS connector. */
export const connectSaasConnector = async (
  formData: FormData,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo)
    return fail("The demo workspace ships with demo connector data");

  const read = (name: string) => {
    const v = formData.get(name);
    return typeof v === "string" ? v.trim() : "";
  };
  const providerRaw = read("provider");
  if (!isSaasProvider(providerRaw)) return fail("Unknown connector");
  const provider = providerRaw;
  const spec = connectorSpec(provider);
  if (spec.kind === "import")
    return fail("This connector takes a member CSV import, not credentials");

  const values: Record<string, string> = {};
  for (const field of spec.fields) {
    const v = read(field.name);
    if (!v) return fail(`${field.label} is required`);
    if (v.length > 1000) return fail(`${field.label} is too long`);
    values[field.name] = v;
  }
  // AI connectors authenticate with a bare admin key; the org reference is a
  // fixed sentinel because neither provider exposes a cheap org-id lookup.
  let orgRef = values.orgRef ?? "admin";
  if (provider === "salesforce") {
    const origin = normalizeSalesforceOrgRef(orgRef);
    if (!origin)
      return fail(
        "The instance URL must be your Salesforce My Domain, for example https://<domain>.my.salesforce.com or https://<domain>.sandbox.my.salesforce.com",
      );
    orgRef = origin;
  } else if (
    provider === "github" &&
    !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(orgRef)
  ) {
    return fail("Enter the GitHub organization login, for example your-org");
  }
  const clientId = values.clientId ?? null;
  const secret = values.secret!;

  // Validate against the provider before storing anything. Full error goes
  // to the server log only, because provider error bodies can echo submitted
  // credentials, so the browser gets a generic message.
  try {
    const client = await buildSaasClient(provider, {
      orgRef,
      clientId,
      secret,
    });
    await client.getSeats();
  } catch (err) {
    console.error(`[saas connect] ${provider}:`, withoutQueryParams(err));
    return fail(
      `${spec.label} rejected the credentials. Check the values and try again`,
    );
  }

  const saasAad = secretAad(ctx.tenant.id, provider, "secretEnc");
  // Under the source lock with a new generation (see connectAdobe).
  await withSourceLock(ctx.tenant.id, (tx) =>
    tx
      .insert(saasConnections)
      .values({
        tenantId: ctx.tenant.id,
        provider,
        orgRef,
        clientId,
        secretEnc: encryptSecret(secret, saasAad),
      })
      .onConflictDoUpdate({
        target: [saasConnections.tenantId, saasConnections.provider],
        set: {
          orgRef,
          clientId,
          secretEnc: encryptSecret(secret, saasAad),
          lastSyncStatus: null,
          lastSyncAt: null,
          generation: sql`gen_random_uuid()`,
        },
      }),
  );
  await audit(ctx, "connector_connected", { provider, orgRef });
  // Credentials were validated above; the first sync (a full Graph pull plus
  // every connector) runs after the response rather than blocking it, so the
  // connect button is not held pending for the whole sync and cannot outlive
  // the function timeout. The page shows "first sync pending" until it lands.
  after(() => runSync(ctx.tenant.id, { deadline: requestDeadline() }));
  revalidateApp();
  return ok();
};

/** Remove a SaaS connection, its seats and spend, and its findings. */
export const disconnectSaasConnector = async (
  providerRaw: string,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo)
    return fail("The demo workspace ships with demo connector data");
  if (!isSaasProvider(providerRaw)) return fail("Unknown connector");
  const provider = providerRaw;

  await purgeSaasSource(ctx.tenant.id, provider);
  await audit(ctx, "connector_disconnected", { provider });
  return refreshAnalysis(ctx.tenant.id, { removedSources: [provider] });
};

/** GUID shape for tenant/app ids (lenient case). */
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Upper bound for a pasted PEM (key or certificate); real ones are a few KB. */
const PEM_MAX_LENGTH = 16384;

export type MsConnectResult =
  | {
      ok: true;
      /** Non-blocking note, e.g. the live Reports API probe did not respond. */
      warning?: string;
    }
  | {
      ok: false;
      error: string;
      /** Per-permission red/green rows when consent is incomplete. */
      checklist?: { scope: string; granted: boolean }[];
    };

/**
 * BYO Microsoft connector: validate the customer's own Entra app registration
 * credentials (client secret OR certificate), test-connection via the token's
 * roles claim, and store them encrypted. The secret / certificate private key
 * is never logged, returned, or echoed; only a clean message reaches the client.
 */
export const connectMicrosoftByo = async (
  formData: FormData,
): Promise<MsConnectResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return { ok: false, error: "Not allowed" };
  if (!byoConnectorEnabled())
    return {
      ok: false,
      error: "The bring-your-own connector path is not enabled.",
    };
  if (ctx.tenant.isDemo)
    return {
      ok: false,
      error: "The demo workspace ships with demo Microsoft data",
    };

  const read = (name: string) => {
    const v = formData.get(name);
    return typeof v === "string" ? v.trim() : "";
  };
  const tid = read("tid").toLowerCase();
  const appClientId = read("appClientId");
  const credType = read("credType");
  if (!tid || !appClientId)
    return { ok: false, error: "Tenant ID and Application ID are required" };
  if (!GUID.test(tid) || !GUID.test(appClientId))
    return { ok: false, error: "Tenant ID and Application ID must be GUIDs" };
  if (credType !== "secret" && credType !== "cert")
    return { ok: false, error: "Choose a credential type" };
  // The connector stays read-only: never the app that holds license write.
  const reclaimApp = await withTenant(db, ctx.tenant.id, (session) =>
    session.query.reclaimConnections.findFirst({
      where: eq(reclaimConnections.tenantId, ctx.tenant.id),
      columns: { appClientId: true },
    }),
  );
  if (
    [env.RECLAIM_CLIENT_ID, reclaimApp?.appClientId].some(
      (id) => id?.toLowerCase() === appClientId.toLowerCase(),
    )
  )
    return {
      ok: false,
      error:
        "Use a separate app registration for the connector, not the reclaim app.",
    };
  // Refuse to silently repoint a workspace already bound to another tenant
  // (mirrors the managed consent callback's already_connected check).
  if (ctx.tenant.tid && ctx.tenant.tid.toLowerCase() !== tid)
    return {
      ok: false,
      error:
        "This workspace is already connected to a different Microsoft tenant. Disconnect it first.",
    };

  // A given Microsoft tenant belongs to exactly one workspace (the partial-
  // unique tid index); refuse to silently steal it from another workspace.
  // System scope: a directory binding can already belong to another workspace.
  const tidOwner = await db.query.tenants.findFirst({
    where: eq(sql`lower(${tenants.tid})`, tid),
  });
  if (tidOwner && tidOwner.id !== ctx.tenant.id)
    return {
      ok: false,
      error: "That Microsoft tenant is already connected to another workspace.",
    };

  let cred: MsCredential;
  let secretEnc: string;
  let certThumbprint: string | null = null;
  let secretExpiresAt: Date | null = null;

  if (credType === "secret") {
    const secret = read("secret");
    if (!secret) return { ok: false, error: "Client secret is required" };
    if (secret.length > 1000)
      return { ok: false, error: "Client secret is too long" };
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
      secret,
    };
    secretEnc = encryptSecret(
      secret,
      secretAad(ctx.tenant.id, "microsoft", "secretEnc"),
    );
  } else {
    const privateKey = read("privateKey");
    const certPem = read("cert");
    if (!privateKey || !certPem)
      return {
        ok: false,
        error: "Both the private key and the certificate (PEM) are required",
      };
    if (privateKey.length > PEM_MAX_LENGTH || certPem.length > PEM_MAX_LENGTH)
      return {
        ok: false,
        error: `The private key and certificate must each be under ${PEM_MAX_LENGTH} characters`,
      };
    try {
      const x = new X509Certificate(certPem);
      certThumbprint = x.fingerprint.replace(/:/g, "").toLowerCase();
      const validTo = new Date(x.validTo);
      // Treat the cert's own expiry as the credential expiry for warnings.
      if (!Number.isNaN(validTo.getTime())) secretExpiresAt = validTo;
    } catch {
      return { ok: false, error: "The certificate (PEM) could not be parsed" };
    }
    cred = {
      mode: "byo",
      credType: "cert",
      tid,
      clientId: appClientId,
      privateKey,
      thumbprint: certThumbprint,
    };
    secretEnc = encryptSecret(
      privateKey,
      secretAad(ctx.tenant.id, "microsoft", "secretEnc"),
    );
  }

  // Test-connection: acquire an app-only token and inspect its roles claim.
  const verify = await verifyMsCredential(cred);
  if (!verify.ok) return { ok: false, error: verify.error };
  if (!verify.complete) {
    const missing = verify.checklist
      .filter((c) => !c.granted && c.scope !== GROUP_READ_SCOPE)
      .map((c) => c.scope)
      .join(", ");
    return {
      ok: false,
      error: `Admin consent is missing for: ${missing}. Grant these application permissions and retry.`,
      checklist: verify.checklist,
    };
  }

  const now = new Date();
  // The connection row and the tid binding move together: a partial write could
  // leave a stale binding that re-enables sync. The unique indexes on
  // ms_connections.tid / tenants.tid are the atomic backstop behind the
  // application-level steal guard above (a concurrent connect to the same tid
  // loses the race here rather than corrupting state).
  try {
    const connected = await withSourceLock(ctx.tenant.id, async (tx) => {
      const [current] = await tx
        .select({ tid: tenants.tid })
        .from(tenants)
        .where(eq(tenants.id, ctx.tenant.id))
        .for("no key update");
      if (!current || (current.tid && current.tid.toLowerCase() !== tid))
        return false;
      // Under the same lock as the reclaim save: never the write app.
      const [reclaimRow] = await tx
        .select({ appClientId: reclaimConnections.appClientId })
        .from(reclaimConnections)
        .where(eq(reclaimConnections.tenantId, ctx.tenant.id));
      if (reclaimRow?.appClientId?.toLowerCase() === appClientId.toLowerCase())
        return "reclaim_app" as const;

      await tx
        .insert(msConnections)
        .values({
          tenantId: ctx.tenant.id,
          mode: "byo",
          tid,
          appClientId,
          credType,
          secretEnc,
          certThumbprint,
          secretExpiresAt,
          lastVerifiedAt: now,
          lastVerifyError: null,
        })
        .onConflictDoUpdate({
          target: msConnections.tenantId,
          set: {
            mode: "byo",
            tid,
            appClientId,
            credType,
            secretEnc,
            certThumbprint,
            secretExpiresAt,
            lastVerifiedAt: now,
            lastVerifyError: null,
            generation: sql`gen_random_uuid()`,
          },
        });

      // Bind the Microsoft tenant to the workspace so tid-scoped paths resolve.
      // Consent is recorded on connection.
      // (coalesce is atomic DB-side, not dependent on a possibly-stale ctx read).
      await tx
        .update(tenants)
        .set({
          tid,
          consentedAt: sql`coalesce(${tenants.consentedAt}, now())`,
        })
        .where(eq(tenants.id, ctx.tenant.id));
      return true;
    });
    if (connected === "reclaim_app")
      return {
        ok: false,
        error:
          "Use a separate app registration for the connector, not the reclaim app.",
      };
    if (!connected)
      return {
        ok: false,
        error:
          "This workspace is already connected to a different Microsoft tenant. Disconnect it first.",
      };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/tid_idx|unique/i.test(message)) {
      return {
        ok: false,
        error:
          "That Microsoft tenant is already connected to another workspace.",
      };
    }
    throw err;
  }

  await audit(ctx, "microsoft_connected", {
    mode: "byo",
    credType,
    previousTid: ctx.tenant.tid ?? null,
  });
  // First sync runs after the response, like the other connectors.
  after(() => runSync(ctx.tenant.id, { deadline: requestDeadline() }));
  revalidateApp();
  const warning =
    verify.reportsProbe && !verify.reportsProbe.ok
      ? "Connected, but a live test of the usage Reports API did not respond. Usage-based inactivity findings may be limited until it does."
      : undefined;
  return { ok: true, warning };
};

/** Remove the Microsoft connection; the workspace reverts to not-connected. */
export const disconnectMicrosoft = async (): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo)
    return fail("The demo workspace ships with demo Microsoft data");

  // The Graph-sourced users, licenses, snapshots and Microsoft findings go
  // with the connection; customer-entered prices stay (see connectorPurge).
  await purgeMicrosoftSource(ctx.tenant.id);
  await audit(ctx, "microsoft_disconnected", {});
  return refreshAnalysis(ctx.tenant.id);
};

export type ImportSeatsResult = ActionResult & {
  /** Seats written for the provider. */
  imported: number;
  /** Lines that could not be parsed into a member. */
  invalid: number;
};

/**
 * Replace a CSV-import connector's seat snapshot (chatgpt/claude) with the
 * pasted member table. The new snapshot fully replaces the previous one; the
 * analysis re-runs so findings appear or auto-resolve immediately.
 */
export const importSeats = async (
  formData: FormData,
): Promise<ImportSeatsResult> => {
  const none = (r: ActionResult): ImportSeatsResult => ({
    ...r,
    imported: 0,
    invalid: 0,
  });
  const ctx = await apiAccess("admin");
  if (!ctx) return none(fail("Not allowed"));
  if (ctx.tenant.isDemo)
    return none(fail("The demo workspace ships with demo connector data"));

  const providerValue = formData.get("provider");
  const providerRaw =
    typeof providerValue === "string" ? providerValue.trim() : "";
  if (!isSaasProvider(providerRaw) || !isImportProvider(providerRaw))
    return none(fail("Unknown connector"));
  const provider = providerRaw;
  const spec = connectorSpec(provider);

  const raw = formData.get("csv");
  const text = typeof raw === "string" ? raw : "";
  if (text.trim() === "") return none(fail("Paste the member table first"));
  if (text.length > 1_000_000)
    return none(
      fail(
        "The paste is too large. Import the complete member export in one paste.",
      ),
    );

  const parsed = parseMembers(text);
  if ("error" in parsed) return none(fail(parsed.error));
  if (parsed.rows.length === 0)
    return none(
      fail(
        "No member rows recognized. Paste the table including its header row",
      ),
    );

  const now = new Date();
  const rows = parsed.rows.map((m) => ({
    tenantId: ctx.tenant.id,
    provider,
    email: m.email,
    displayName: m.displayName,
    status: m.status,
    products: m.products ?? [spec.label],
    lastActiveAt: m.lastActiveAt,
    syncedAt: now,
  }));

  const previousSeats = await withTenant(db, ctx.tenant.id, (session) =>
    session
      .select({ n: sql<number>`count(*)::int` })
      .from(saasSeats)
      .where(
        and(
          eq(saasSeats.tenantId, ctx.tenant.id),
          eq(saasSeats.provider, provider),
        ),
      )
      .then((r) => r[0]?.n ?? 0),
  );
  const verified = importEarnsCredits({
    invalidRows: parsed.invalid.length,
    previousSeats,
    importedSeats: rows.length,
  });

  try {
    await runAnalysis(
      ctx.tenant.id,
      verified ? { verifiedSources: new Set([provider]) } : {},
      {
        expectedCurrency: ctx.tenant.currency,
        persist: async (tx) => {
          await tx
            .delete(saasSeats)
            .where(
              and(
                eq(saasSeats.tenantId, ctx.tenant.id),
                eq(saasSeats.provider, provider),
              ),
            );
          for (const batch of chunk(rows, 250)) {
            await tx.insert(saasSeats).values(batch);
          }

          // Prefill price keys for the imported products so they appear on the
          // licenses page; admins enter real per-seat prices there.
          const products = [...new Set(rows.flatMap((r) => r.products))];
          if (products.length > 0) {
            await tx
              .insert(priceBook)
              .values(
                products.map((p) => ({
                  tenantId: ctx.tenant.id,
                  skuId: `${provider}:${p}`,
                  monthlyPriceCents: 0,
                  source: "default" as const,
                })),
              )
              .onConflictDoNothing();
          }
        },
      },
    );
  } catch (err) {
    if (err instanceof AnalysisCurrencyChanged)
      return none(fail("The workspace currency changed. Retry the import."));
    if (err instanceof WorkspaceUpdateInProgressError)
      return none(fail(err.message));
    throw err;
  }

  await audit(ctx, "seats_imported", {
    provider,
    imported: rows.length,
    invalid: parsed.invalid.length,
  });
  revalidateApp();
  return { ok: true, imported: rows.length, invalid: parsed.invalid.length };
};

/** Remove an import connector's seat snapshot; findings auto-resolve. */
export const clearImportedSeats = async (
  providerRaw: string,
): Promise<ActionResult> => {
  const ctx = await apiAccess("admin");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo)
    return fail("The demo workspace ships with demo connector data");
  if (!isSaasProvider(providerRaw) || !isImportProvider(providerRaw))
    return fail("Unknown connector");
  const provider = providerRaw;

  await withSourceLock(ctx.tenant.id, async (tx) => {
    await reverseDisconnectedSavings(tx, ctx.tenant.id, provider);
    await tx
      .delete(saasSeats)
      .where(
        and(
          eq(saasSeats.tenantId, ctx.tenant.id),
          eq(saasSeats.provider, provider),
        ),
      );
  });
  await audit(ctx, "seats_import_cleared", { provider });
  return refreshAnalysis(ctx.tenant.id, { removedSources: [provider] });
};

/** Switch the active workspace (MSP/multi-tenant users). */
export const switchWorkspace = async (
  tenantId: string,
): Promise<ActionResult> => {
  const ctx = await apiAccess("viewer");
  if (!ctx) return fail("Not allowed");
  const target = ctx.workspaces.find((w) => w.id === tenantId);
  if (!target) return fail("Unknown workspace");
  (await cookies()).set(WORKSPACE_COOKIE, tenantId, workspaceCookieOptions());
  await audit(ctx, "workspace_switched", { to: target.name });
  revalidateApp();
  return ok();
};

/**
 * Public email capture from the landing page (no auth, just visitors).
 * Honeypot field + format check + unique constraint keep junk out.
 */
export const captureEmail = async (
  formData: FormData,
): Promise<ActionResult> => {
  if (formData.get("website")) return ok(); // honeypot: pretend success to bots
  const ip = clientIp(await headers());
  if (!(await rateLimitDurable(`capture:${ip}`, 5, 60 * 60 * 1000, "deny"))) {
    return fail("Too many attempts, please try again later");
  }
  const raw = formData.get("email");
  const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!isValidEmailAddress(email)) {
    return fail("Please enter a valid email address");
  }
  // On a repeat signup, clear any prior unsubscribe so a fresh sign-up actually
  // re-subscribes (the unsubscribe page tells users to "sign up again"): without
  // this, unsubscribedAt stays set and maybeSendWelcome early-returns forever.
  // The xmax=0 trick distinguishes a genuine INSERT from an UPDATE so the ops
  // ping still fires only for brand-new addresses.
  // System scope: landing-page signups are independent of workspaces.
  const [row] = await db
    .insert(emailSignups)
    .values({ email, source: "landing" })
    .onConflictDoUpdate({
      target: emailSignups.email,
      set: { unsubscribedAt: null },
    })
    .returning({ inserted: sql<boolean>`(xmax = 0)` });
  if (row?.inserted) {
    void notifyOps("new email signup from the landing page", {
      logLevel: "info",
    });
  }
  // Duplicates go through the same send path: the welcomeSentAt stamp makes
  // it a no-op once delivered, so resubmitting the form is the natural retry
  // after a transient send failure. Rows captured before the welcome email
  // existed are only mailed if the person resubmits (intended). Clearing
  // unsubscribedAt above lets maybeSendWelcome proceed for re-subscribers.
  // after() lets the form respond immediately while the send still completes
  // before the serverless function freezes.
  after(() => maybeSendWelcome(email));
  return ok();
};

/** Deletes the workspace and all synced data (cascade). Owner only. */
export const disconnectTenant = async (): Promise<ActionResult> => {
  const ctx = await apiAccess("owner");
  if (!ctx) return fail("Not allowed");
  if (ctx.tenant.isDemo) return fail("The demo workspace cannot be deleted");

  const actor = ctx.membership.name ?? ctx.membership.email;
  // Resolve the OTHER admins/owners NOW, while the memberships still exist (they
  // cascade-delete with the tenant). Exclude the actor; they triggered it. The
  // send itself is deferred to after() and best-effort: a failure must not block
  // the deletion.
  if (emailEnabled()) {
    const actorEmail = ctx.membership.email.toLowerCase();
    const others = (await workspaceAdminEmails(ctx.tenant.id)).filter(
      (email) => email.toLowerCase() !== actorEmail,
    );
    const tenant = ctx.tenant;
    after(() => sendWorkspaceDeleted(tenant, actor, others).catch(() => null));
  }

  // Durable audit: the in-table auditLog row cascade-deletes WITH the tenant
  // (schema FK onDelete:"cascade"), so an audit() row would be wiped and is
  // useless here. notifyOps is the durable, off-table signal of the deletion.
  void notifyOps(`workspace deleted: ${ctx.tenant.id}`);

  // Under the source lock, so the deletion waits for a sync's locked writes
  // (snapshot, then tenant row) instead of taking the rows in the opposite
  // order and deadlocking with them.
  await withSourceLock(ctx.tenant.id, (tx) =>
    tx.delete(tenants).where(eq(tenants.id, ctx.tenant.id)),
  );
  revalidatePath("/", "layout");
  redirect("/");
};
