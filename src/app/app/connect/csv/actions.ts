"use server";

import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import {
  requireSession,
  WORKSPACE_COOKIE,
  workspaceCookieOptions,
} from "~/server/access";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import {
  memberships,
  priceBook,
  tenants,
  tenantSkus,
  tenantUsers,
} from "~/server/db/schema";
import {
  detectConcealment,
  mapLicenses,
  parseDirectoryExport,
  parseUsageExport,
  type CsvSku,
  type UsageRow,
} from "~/server/csvImport";
import { skuDefaultPriceCents } from "~/server/graph/skuCatalog";
import { rateLimitDurable } from "~/server/rateLimit";
import { runAnalysis } from "~/server/sync/runSync";
import { WorkspaceUpdateInProgressError } from "~/server/sync/lockTenant";
import type { UserLicense, WorkloadActivity } from "~/server/types";

export type CsvImportResult = { ok: boolean; error?: string };

const fail = (error: string): CsvImportResult => ({ ok: false, error });

const MAX_FILE_BYTES = 5 * 1024 * 1024;
// Upper bound on parsed users: the 5 MB file cap already limits input, but this
// guards runAnalysis from a pathological export before it does heavy work.
const MAX_USER_ROWS = 200_000;

const chunk = <T>(arr: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};

/** Most common UPN domain, the default workspace name. */
const dominantDomain = (upns: string[]): string | null => {
  const counts = new Map<string, number>();
  for (const upn of upns) {
    const domain = upn.split("@")[1]?.toLowerCase();
    if (!domain) continue;
    counts.set(domain, (counts.get(domain) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [domain, count] of counts) {
    if (count > bestCount) {
      best = domain;
      bestCount = count;
    }
  }
  return best;
};

/**
 * Zero-consent import: parse the two admin-center exports, store them in the
 * exact shapes the Graph sync uses (tenants.consentedAt null marks the
 * workspace for manual imports), prefill prices and run the rules engine. When an
 * admin later completes the real consent flow, the first sync's
 * upsert-and-prune storage replaces every csv:-prefixed row automatically.
 *
 * No audit entries are written here: the audit helper needs the full
 * AccessContext of an existing workspace, which does not exist before the
 * tenant row is created, and the frozen AuditAction union has no action that
 * truthfully describes a CSV import.
 */
export const submitCsvImport = async (
  formData: FormData,
): Promise<CsvImportResult> => {
  const session = await requireSession();
  const { oid, tid, upn, name, email } = session.user;
  if (!oid) {
    return fail("Please sign in again to start a CSV import.");
  }
  // The demo principal is a fixed, shared workspace and must never create or
  // claim a second one (the existing.isDemo guard below is not reachable for
  // the demo tenant, which is seeded with consentedAt set). This mirrors the
  // instant-scan path, which refuses demo identities outright.
  if (session.user.isDemo) {
    return fail("The CSV import is not available for the demo workspace.");
  }

  // --- Input guards (order: session, sizes, rate limit, parse) ------------
  const directoryFile = formData.get("directory");
  if (!(directoryFile instanceof File) || directoryFile.size === 0) {
    return fail(
      "Please choose the user export file (Users > Active users > Export users).",
    );
  }
  const usageFile = formData.get("usage");
  const hasUsage = usageFile instanceof File && usageFile.size > 0;
  if (
    directoryFile.size > MAX_FILE_BYTES ||
    (hasUsage && usageFile.size > MAX_FILE_BYTES)
  ) {
    return fail("Each file must be 5 MB or smaller.");
  }

  // Keyed by organization (the signer's Microsoft tenant): 10 uploads per hour.
  if (!(await rateLimitDurable(`csvimport:${tid}`, 10, 60 * 60 * 1000))) {
    return fail(
      "Too many uploads for your organization. Please try again later.",
    );
  }

  const directoryParsed = parseDirectoryExport(await directoryFile.text());
  if (!directoryParsed.ok) return fail(directoryParsed.error);
  const directoryRows = directoryParsed.rows;
  if (directoryRows.length === 0) {
    return fail("The user export contains no users.");
  }
  if (directoryRows.length > MAX_USER_ROWS) {
    return fail(
      "The user export is unusually large. Connect the read-only sync for tenants this size.",
    );
  }

  let usageRows: UsageRow[] = [];
  if (hasUsage) {
    const usageParsed = parseUsageExport(await usageFile.text());
    if (!usageParsed.ok) return fail(usageParsed.error);
    usageRows = usageParsed.rows;
    if (detectConcealment(directoryRows, usageRows)) {
      return fail(
        "The usage report does not join to your users: report identities are " +
          "concealed. In the Microsoft 365 admin center, turn off Reports > " +
          "Settings > display concealed names, re-export, and upload again " +
          "(or leave the usage file out).",
      );
    }
  }

  const orgNameRaw = formData.get("orgName");
  const typedName =
    typeof orgNameRaw === "string" ? orgNameRaw.trim().slice(0, 200) : "";

  // --- Tenant resolution --------------------------------------------------
  // Workspace-first: everyone has a workspace from their first sign-in on, so
  // the import goes into this user's own non-consented workspace (the oldest
  // one), and only creates a fresh one when they have none. The workspace is
  // never keyed on the signer's Microsoft tenant id: a CSV proves nothing
  // about that tenant, and tenants.tid is what colleagues are matched by.
  const matchActor = eq(memberships.oid, oid);
  // System scope: find an eligible workspace across the actor's memberships.
  const existing = (
    await db
      .select({ tenant: tenants })
      .from(memberships)
      .innerJoin(tenants, eq(memberships.tenantId, tenants.id))
      .where(and(matchActor, isNull(tenants.consentedAt)))
      .orderBy(asc(tenants.createdAt), asc(tenants.id))
      .limit(1)
  )[0]?.tenant;

  // Typed name wins; a re-upload without one keeps the current name; new
  // workspaces default to the dominant UPN domain of the export.
  const orgName =
    typedName !== ""
      ? typedName
      : (existing?.name ??
        dominantDomain(directoryRows.map((r) => r.upn)) ??
        "CSV import workspace");

  let tenantId: string;
  if (existing) {
    if (existing.isDemo) {
      return fail("The CSV import is not available for the demo workspace.");
    }
    const membership = await withTenant(db, existing.id, (session) =>
      session.query.memberships.findFirst({
        where: and(eq(memberships.tenantId, existing.id), matchActor),
      }),
    );
    if (existing.consentedAt) {
      return fail(
        membership
          ? "Your organization already has a connected workspace. Open it from the workspace switcher."
          : "Your organization already has a connected workspace. Ask an admin there for an invite.",
      );
    }
    if (!membership) {
      return fail(
        "An imported workspace for your organization already exists. Ask the colleague who created it for an invite.",
      );
    }
    // Replacing the stored data is destructive, so viewers may not re-upload;
    // first-time creation below still makes the uploader the owner.
    if (membership.role !== "owner" && membership.role !== "admin") {
      return fail(
        "Your role in this workspace is view only. Ask a workspace admin to refresh the data.",
      );
    }
    tenantId = existing.id;
    // Replace the previous upload: in an imported workspace every stored user and
    // SKU row came from CSV, so clearing both tables (price book untouched,
    // edited prices survive) and repopulating is exact.
    await withTenant(db, tenantId, (session) =>
      session.delete(tenantUsers).where(eq(tenantUsers.tenantId, tenantId)),
    );
    await withTenant(db, tenantId, (session) =>
      session.delete(tenantSkus).where(eq(tenantSkus.tenantId, tenantId)),
    );
  } else {
    // Create the workspace and its owner membership together.
    const created = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(tenants)
        .values({
          name: orgName,
          consentedAt: null,

          concealedNames: false,
          hasP1: false,
          activitySignal: hasUsage ? "full" : "none",
          copilotSignal: "none",
        })
        .onConflictDoNothing()
        .returning({ id: tenants.id });
      if (!inserted) return null;
      await tx
        .insert(memberships)
        .values({
          tenantId: inserted.id,
          oid,
          email: email ?? upn,
          name: name || null,
          role: "owner",
        })
        .onConflictDoUpdate({
          target: [memberships.tenantId, memberships.email],
          set: { oid, role: "owner" },
        });
      return inserted.id;
    });
    if (!created) {
      return fail(
        "Someone in your organization created this workspace just now. Ask them for an invite.",
      );
    }
    tenantId = created;
  }

  // --- Build the stored shapes --------------------------------------------
  const now = new Date();
  const usageByUpn = new Map(usageRows.map((r) => [r.upn.toLowerCase(), r]));
  const skusById = new Map<string, CsvSku & { count: number }>();
  const emptyWorkloads: WorkloadActivity = {
    exchange: null,
    oneDrive: null,
    sharePoint: null,
    teams: null,
    copilot: null,
  };

  const seenUpns = new Set<string>();
  const userRows: {
    graphId: string;
    upn: string;
    displayName: string | null;
    accountEnabled: boolean;
    lastActivity: Date | null;
    workloadActivity: WorkloadActivity;
    licenses: UserLicense[];
  }[] = [];
  for (const row of directoryRows) {
    const upnKey = row.upn.toLowerCase();
    if (seenUpns.has(upnKey)) continue;
    seenUpns.add(upnKey);
    const { licenses, skus } = mapLicenses(row.licenseNames);
    for (const sku of skus) {
      const tally = skusById.get(sku.skuId);
      if (tally) tally.count += 1;
      else skusById.set(sku.skuId, { ...sku, count: 1 });
    }
    const usage = usageByUpn.get(upnKey);
    userRows.push({
      graphId: `csv:${upnKey}`,
      upn: row.upn,
      displayName: row.displayName,
      accountEnabled: row.accountEnabled,
      lastActivity: usage?.lastActivity ?? null,
      workloadActivity: usage?.workloadActivity ?? emptyWorkloads,
      licenses,
    });
  }

  // --- Persist (same upsert shapes as the Graph sync) ---------------------
  const skuRows = [...skusById.values()];
  if (skuRows.length > 0) {
    await withTenant(db, tenantId, (session) =>
      session
        .insert(tenantSkus)
        .values(
          skuRows.map((s) => ({
            tenantId,
            skuId: s.skuId,
            skuPartNumber: s.partNumber,
            displayName: s.displayName,
            // No purchased-seat data in the exports: purchased = assigned, so
            // the shelfware rule stays silent instead of guessing.
            prepaidEnabled: s.count,
            prepaidSuspended: 0,
            prepaidWarning: 0,
            consumedUnits: s.count,
            // Exports carry no subscription data: no trial seats, no dates.
            trialUnits: 0,
            nextLifecycleAt: null,
            updatedAt: now,
          })),
        )
        .onConflictDoUpdate({
          target: [tenantSkus.tenantId, tenantSkus.skuId],
          set: {
            skuPartNumber: sql`excluded.sku_part_number`,
            displayName: sql`excluded.display_name`,
            prepaidEnabled: sql`excluded.prepaid_enabled`,
            consumedUnits: sql`excluded.consumed_units`,
            trialUnits: sql`excluded.trial_units`,
            nextLifecycleAt: sql`excluded.next_lifecycle_at`,
            updatedAt: sql`excluded.updated_at`,
          },
        }),
    );
  }

  for (const batch of chunk(userRows, 250)) {
    await withTenant(db, tenantId, (session) =>
      session
        .insert(tenantUsers)
        .values(
          batch.map((u) => ({
            tenantId,
            graphId: u.graphId,
            upn: u.upn,
            displayName: u.displayName,
            accountEnabled: u.accountEnabled,
            userType: null,
            createdDateTime: null,
            lastInteractiveSignIn: null,
            lastNonInteractiveSignIn: null,
            lastActivity: u.lastActivity,
            workloadActivity: u.workloadActivity,
            licenses: u.licenses,
            syncedAt: now,
          })),
        )
        .onConflictDoUpdate({
          target: [tenantUsers.tenantId, tenantUsers.graphId],
          set: {
            upn: sql`excluded.upn`,
            displayName: sql`excluded.display_name`,
            accountEnabled: sql`excluded.account_enabled`,
            lastActivity: sql`excluded.last_activity`,
            workloadActivity: sql`excluded.workload_activity`,
            licenses: sql`excluded.licenses`,
            syncedAt: sql`excluded.synced_at`,
          },
        }),
    );
  }

  // Prefill missing price book rows from the static catalog (mirrors the
  // sync's prefill); synthetic csv: SKUs default to 0 until edited.
  const existingPrices = await withTenant(db, tenantId, (session) =>
    session.query.priceBook.findMany({
      where: eq(priceBook.tenantId, tenantId),
    }),
  );
  const known = new Set(existingPrices.map((p) => p.skuId));
  const missing = skuRows.filter((s) => !known.has(s.skuId));
  if (missing.length > 0) {
    await withTenant(db, tenantId, (session) =>
      session
        .insert(priceBook)
        .values(
          missing.map((s) => ({
            tenantId,
            skuId: s.skuId,
            monthlyPriceCents: skuDefaultPriceCents(
              s.skuId,
              existing?.currencyRatePpm,
            ),
            source: "default" as const,
          })),
        )
        .onConflictDoNothing(),
    );
  }

  // Refresh the signal columns on every upload (a usage file may be added or
  // dropped between uploads). runAnalysis reads them from the tenant row.
  await withTenant(db, tenantId, (session) =>
    session
      .update(tenants)
      .set({
        name: orgName,
        concealedNames: false,
        hasP1: false,
        activitySignal: hasUsage ? "full" : "none",
        copilotSignal: "none",
        usageReportUnavailable: false,
        usageAggregate: null,
        copilotAggregate: null,
      })
      .where(eq(tenants.id, tenantId)),
  );

  let analysisDeferred = false;
  try {
    await runAnalysis(tenantId);
  } catch (error) {
    if (!(error instanceof WorkspaceUpdateInProgressError)) throw error;
    analysisDeferred = true;
  }

  (await cookies()).set(WORKSPACE_COOKIE, tenantId, workspaceCookieOptions());
  redirect(analysisDeferred ? "/app?csvAnalysis=pending" : "/app");
};
