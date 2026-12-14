import { and, desc, eq } from "drizzle-orm";

import { DEMO_FIGURES } from "~/lib/demoFigures";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import {
  findings,
  memberships,
  savingsLedger,
  priceBook,
  snapshots,
  syncRuns,
  tenants,
  vendorRenewals,
} from "~/server/db/schema";
import type { ResolutionReason } from "~/server/types";
import { runSync } from "~/server/sync/runSync";
import { DEMO_EMAIL, DEMO_OID, DEMO_TID } from "./constants";

/**
 * Creates the demo workspace on first demo sign-in and runs the initial sync
 * against the fixture Graph client so the dashboard is populated immediately.
 * Deduplicated per process: layout and page render concurrently in the App
 * Router, and both resolve access (and would both seed) on first load.
 */
let seeding: Promise<void> | null = null;

export const ensureDemoWorkspace = (): Promise<void> => {
  // Successful seeds stay latched for the process lifetime (idempotent checks
  // are cheap but pointless to repeat); failures reset so the next request retries.
  seeding ??= seedDemoWorkspace().catch((err) => {
    seeding = null;
    throw err;
  });
  return seeding;
};

const seedDemoWorkspace = async (): Promise<void> => {
  // System scope: resolve or bootstrap the shared demo workspace.
  let tenant = await db.query.tenants.findFirst({
    where: eq(tenants.tid, DEMO_TID),
  });

  if (!tenant) {
    // No conflict target: tenants_tid_idx is a partial unique index
    // (WHERE tid IS NOT NULL), which Postgres will not accept as an ON CONFLICT
    // arbiter. A bare DO NOTHING swallows the tid race harmlessly (the only
    // unique column this insert sets), matching scan.ts / csv upload.
    const inserted = await db
      .insert(tenants)
      .values({
        tid: DEMO_TID,
        name: "Meridian Industries GmbH (Demo)",
        isDemo: true,
        consentedAt: new Date(),
      })
      .onConflictDoNothing()
      .returning();
    tenant =
      inserted[0] ??
      (await db.query.tenants.findFirst({ where: eq(tenants.tid, DEMO_TID) }));
  }
  if (!tenant) throw new Error("Failed to create demo tenant");

  const member = await withTenant(db, tenant.id, (session) =>
    session.query.memberships.findFirst({
      where: eq(memberships.tenantId, tenant.id),
    }),
  );
  if (!member) {
    await withTenant(db, tenant.id, (session) =>
      session
        .insert(memberships)
        .values({
          tenantId: tenant.id,
          oid: DEMO_OID,
          email: DEMO_EMAIL,
          name: "Demo Admin",
          role: "owner",
        })
        .onConflictDoNothing(),
    );
  }

  const anyRun = await withTenant(db, tenant.id, (session) =>
    session.query.syncRuns.findFirst({
      where: eq(syncRuns.tenantId, tenant.id),
    }),
  );
  if (!anyRun) {
    await seedDemoHistory(tenant.id);
    await runSync(tenant.id);
  }
  await seedDemoShowcase(tenant.id);
};

/**
 * Read-only demo content for workflows that a Graph sync does not naturally
 * create: savings history, assigned remediation and procurement deadlines.
 * Every insert/update is idempotent so it is safe on each demo access.
 */
const seedDemoShowcase = async (tenantId: string): Promise<void> => {
  const owner = await withTenant(db, tenantId, (session) =>
    session.query.memberships.findFirst({
      where: eq(memberships.tenantId, tenantId),
    }),
  );

  const scenarios: {
    daysAgo: number;
    reason: ResolutionReason;
    amount: number;
  }[] = [
    { daysAgo: 3, reason: "license_removed", amount: 3_670 },
    { daysAgo: 11, reason: "seats_reduced", amount: 10_200 },
    { daysAgo: 16, reason: "excluded", amount: 0 },
    { daysAgo: 21, reason: "activity_resumed", amount: 0 },
    { daysAgo: 38, reason: "license_removed", amount: 7_340 },
    { daysAgo: 68, reason: "seats_reduced", amount: 18_350 },
    { daysAgo: 99, reason: "license_removed", amount: 11_010 },
    { daysAgo: 132, reason: "seats_reduced", amount: 14_680 },
    { daysAgo: 162, reason: "license_removed", amount: 3_670 },
    { daysAgo: 6, reason: "license_right_sized", amount: 2_080 },
  ];
  const skuId = "05e9a617-0261-4cee-bb44-138d3ef5d965";
  await withTenant(db, tenantId, (session) =>
    session.transaction(async (tx) => {
      for (const [index, scenario] of scenarios.entries()) {
        const { daysAgo, reason, amount } = scenario;
        const rule =
          reason === "seats_reduced"
            ? "shelfware"
            : reason === "license_right_sized"
              ? "right_size"
              : "inactive_90d";
        const date = new Date(Date.now() - daysAgo * 86_400_000);
        const entrySkuId =
          reason === "license_right_sized"
            ? "06ebc4ee-1bb5-47dd-8120-11324bc54e06"
            : skuId;
        const [finding] = await tx
          .insert(findings)
          .values({
            tenantId,
            dedupeKey: `demo|savings-ledger|${index}`,
            rule,
            title:
              rule === "shelfware"
                ? "Unassigned seats reviewed"
                : rule === "right_size"
                  ? "Moved from Microsoft 365 E5 to E3"
                  : "Inactive license reviewed",
            skuId: entrySkuId,
            monthlyImpactCents: amount,
            status: "resolved",
            resolutionReason: reason,
            resolvedAt: date,
            firstSeenAt: date,
            lastSeenAt: date,
          })
          .onConflictDoNothing()
          .returning({ id: findings.id });
        if (
          finding &&
          (reason === "license_removed" ||
            reason === "seats_reduced" ||
            reason === "license_right_sized")
        ) {
          await tx.insert(savingsLedger).values({
            tenantId,
            findingId: finding.id,
            rule,
            vendor: "Microsoft",
            skuId: entrySkuId,
            reason,
            monthlyCents: amount,
            seats:
              reason === "license_right_sized"
                ? 1
                : Math.max(1, Math.round(amount / 3670)),
            currency: "EUR",
            realizedAt: date,
            reversedAt:
              index === 6 ? new Date(date.getTime() + 14 * 86_400_000) : null,
          });
        }
      }
    }),
  );
  await withTenant(db, tenantId, (session) =>
    session
      .update(priceBook)
      .set({ source: "custom" })
      .where(and(eq(priceBook.tenantId, tenantId), eq(priceBook.skuId, skuId))),
  );

  const planned = await withTenant(db, tenantId, (session) =>
    session.query.findings.findFirst({
      where: and(eq(findings.tenantId, tenantId), eq(findings.status, "open")),
      orderBy: desc(findings.monthlyImpactCents),
    }),
  );
  if (planned?.remediationStatus === "unassigned") {
    const due = new Date(Date.now() + 14 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    await withTenant(db, tenantId, (session) =>
      session
        .update(findings)
        .set({
          remediationStatus: "planned",
          assigneeMembershipId: owner?.id ?? null,
          dueDate: due,
          workflowNote:
            "Confirm the owner and downstream mailbox retention before reclaiming.",
        })
        .where(eq(findings.id, planned.id)),
    );
  }

  const existingRenewal = await withTenant(db, tenantId, (session) =>
    session.query.vendorRenewals.findFirst({
      where: eq(vendorRenewals.tenantId, tenantId),
    }),
  );
  if (!existingRenewal) {
    const dateAfter = (days: number) =>
      new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
    await withTenant(db, tenantId, (session) =>
      session.insert(vendorRenewals).values([
        {
          tenantId,
          vendor: "Microsoft",
          contractName: "Microsoft Customer Agreement",
          renewalDate: dateAfter(74),
          noticeDays: 45,
          annualValueCents: DEMO_FIGURES.monthlySpendCents * 12,
          ownerMembershipId: owner?.id ?? null,
          notes: "Review Copilot adoption and shelfware before the true-up.",
        },
        {
          tenantId,
          vendor: "Adobe",
          contractName: "Creative Cloud for teams",
          renewalDate: dateAfter(132),
          noticeDays: 30,
          annualValueCents: 1_248_000,
          ownerMembershipId: owner?.id ?? null,
          notes: "Validate leaver removals with the design operations lead.",
        },
      ]),
    );
  }
};

/**
 * 45 days of synthetic snapshot history so the demo shows the trend chart
 * (a real tenant accumulates these nightly). Waste drifts down, the story
 * the product sells. Deterministic; today's row is overwritten by the sync.
 */
const seedDemoHistory = async (tenantId: string): Promise<void> => {
  const today = new Date();
  const rows = Array.from({ length: 45 }, (_, i) => {
    const day = new Date(today.getTime() - (45 - i) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const wobble = Math.sin(i * 1.7) * 9_000;
    return {
      tenantId,
      day,
      totalMonthlySpendCents:
        DEMO_FIGURES.monthlySpendCents + Math.round(Math.sin(i * 0.9) * 12_000),
      totalMonthlyWasteCents: Math.max(
        Math.round(310_000 - i * 1_500 + wobble),
        200_000,
      ),
      rightSizeMonthlyCents:
        i >= 38 ? DEMO_FIGURES.byCategory.rightSizing : null,
      purchasedSeats: 298,
      assignedSeats: DEMO_FIGURES.assignedSeats,
      bySku: {},
    };
  });
  await withTenant(db, tenantId, (session) =>
    session.insert(snapshots).values(rows).onConflictDoNothing(),
  );
};
