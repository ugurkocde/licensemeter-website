"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import {
  requireSession,
  WORKSPACE_COOKIE,
  workspaceCookieOptions,
} from "~/server/access";
import { withSourceLock } from "~/server/connectorPurge";
import { db, type Db } from "~/server/db";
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
import { recoverSalesforceAliases } from "~/server/savings/legacySalesforce";
import type { SalesforceAliases } from "~/server/savings/salesforce";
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
  // claim a second one. This mirrors the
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
    if (usageRows.length === 0) {
      return fail(
        "The usage export contains no users. Choose a populated export or leave it out.",
      );
    }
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

  // Bind the upload to the destination shown when the form opened. A
  // workspace switch in another tab must not retarget a replacement.
  const destination = formData.get("workspaceId");
  if (
    typeof destination !== "string" ||
    (destination !== "new" && !z.guid().safeParse(destination).success)
  ) {
    return fail("Reopen the CSV import from the workspace you want to update.");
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
    csvUsageMissing: true,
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

  const skuRows = [...skusById.values()];
  const defaultName = () =>
    dominantDomain(directoryRows.map((r) => r.upn)) ?? "CSV import workspace";

  // Write one complete snapshot. A failed batch must roll back the old
  // inventory, the new prices and the coverage signals together.
  const saveSnapshot = async (
    tx: Db,
    tenantId: string,
    currencyRatePpm: number,
  ) => {
    for (const batch of chunk(skuRows, 250)) {
      await tx.insert(tenantSkus).values(
        batch.map((s) => ({
          tenantId,
          skuId: s.skuId,
          skuPartNumber: s.partNumber,
          displayName: s.displayName,
          // No purchase counts in an export. Avoid guessing at unused seats.
          prepaidEnabled: s.count,
          consumedUnits: s.count,
          updatedAt: now,
        })),
      );
      // Keep any prices the workspace already set.
      await tx
        .insert(priceBook)
        .values(
          batch.map((s) => ({
            tenantId,
            skuId: s.skuId,
            monthlyPriceCents: skuDefaultPriceCents(s.skuId, currencyRatePpm),
            source: "default" as const,
          })),
        )
        .onConflictDoNothing();
    }
    for (const batch of chunk(userRows, 250)) {
      await tx
        .insert(tenantUsers)
        .values(batch.map((user) => ({ ...user, tenantId, syncedAt: now })));
    }
  };

  const signals = {
    concealedNames: false,
    hasP1: false,
    activitySignal: hasUsage ? "full" : "none",
    copilotSignal: "none",
    usageReportUnavailable: false,
    copilotReportUnavailable: false,
    usageAggregate: null,
    copilotAggregate: null,
  } as const;

  let tenantId: string;
  let previousSalesforceAliases: SalesforceAliases | undefined;
  if (destination !== "new") {
    tenantId = destination;
    const failure = await withSourceLock(tenantId, async (tx) => {
      // A connector may have gone live since workspace selection. Recheck
      // eligibility under the same lock used by sync and connection changes.
      const [current] = await tx
        .select()
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .for("no key update");
      if (!current || current.consentedAt) {
        return fail(
          "The workspace is no longer available for CSV import. Check the workspace switcher.",
        );
      }
      if (current.isDemo) {
        return fail("The CSV import is not available for the demo workspace.");
      }
      const [membership] = await tx
        .select({ role: memberships.role })
        .from(memberships)
        .where(
          and(eq(memberships.tenantId, tenantId), eq(memberships.oid, oid)),
        )
        .for("share");
      if (
        !membership ||
        (membership.role !== "owner" && membership.role !== "admin")
      ) {
        return fail(
          "Ask a workspace admin to refresh the data. CSV imports require an owner or admin.",
        );
      }
      previousSalesforceAliases = await recoverSalesforceAliases(
        tx,
        tenantId,
        now,
      );
      await tx.delete(tenantUsers).where(eq(tenantUsers.tenantId, tenantId));
      await tx.delete(tenantSkus).where(eq(tenantSkus.tenantId, tenantId));
      await saveSnapshot(tx, tenantId, current.currencyRatePpm);
      await tx
        .update(tenants)
        .set({
          ...signals,
          name: typedName || (current.name ?? defaultName()),
        })
        .where(eq(tenants.id, tenantId));
    });
    if (failure) return failure;
  } else {
    // No other session can see this workspace until its inventory commits.
    const created = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(tenants)
        .values({
          ...signals,
          name: typedName || defaultName(),
        })
        .returning({
          id: tenants.id,
          currencyRatePpm: tenants.currencyRatePpm,
        });
      if (!inserted) throw new Error("CSV workspace creation failed");
      await tx.insert(memberships).values({
        tenantId: inserted.id,
        oid,
        email: email ?? upn,
        name: name || null,
        role: "owner",
      });
      await withTenant(tx, inserted.id, (session) =>
        saveSnapshot(session, inserted.id, inserted.currencyRatePpm),
      );
      return inserted.id;
    });
    tenantId = created;
  }

  let analysisDeferred = false;
  try {
    if (previousSalesforceAliases)
      await runAnalysis(tenantId, { previousSalesforceAliases });
    else await runAnalysis(tenantId);
  } catch (error) {
    if (!(error instanceof WorkspaceUpdateInProgressError)) throw error;
    analysisDeferred = true;
  }

  (await cookies()).set(WORKSPACE_COOKIE, tenantId, workspaceCookieOptions());
  redirect(analysisDeferred ? "/app?csvAnalysis=pending" : "/app");
};
