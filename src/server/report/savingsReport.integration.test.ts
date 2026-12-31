import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccessContext, FeatureAccess } from "~/server/access";
import * as schema from "~/server/db/schema";
import type * as EmailModule from "~/server/email";
import { reportMonthKey } from "~/server/emailPeriods";
import { entitlementOf, type Feature } from "~/server/entitlement";
import { freshDb, seedTenant, type TestDb } from "~/server/mcp/testHarness";
import { analyzeSaasWaste } from "~/server/saas/analyze";
import { mapSalesforceRecords } from "~/server/saas/salesforce";
import { directoryIdentitiesOf } from "~/server/sync/join";
import { mergeSaasSeats } from "~/server/sync/mergeByEmail";
import { analyzeWaste } from "~/server/waste/engine";
import { pdfText } from "./pdfText.test-helper";

let db: TestDb;
let ctx: AccessContext;
let allowPlan: boolean;
let proven: boolean;
const now = new Date("2026-12-03T08:00:00Z");
const send = vi.fn(
  (_args: {
    to: string[];
    subject: string;
    headers?: Record<string, string>;
    attachments?: { filename: string; content: string }[];
  }) => Promise.resolve({ id: "synthetic-provider-id" }),
);

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("~/env", () => ({
  env: { NODE_ENV: "test", AUTH_SECRET: "test-secret-test-secret-test-secret" },
  billingEnabled: () => true,
  siteUrl: () => "https://example.com",
}));
vi.mock("~/server/db", async () => {
  const { createTenantDb } = await import("~/server/db/tenant");
  return {
    db: createTenantDb(
      new Proxy({} as TestDb, {
        get: (_target, key) => Reflect.get(db, key) as unknown,
      }),
    ),
    schema,
  };
});
vi.mock("~/server/email", async (original) => ({
  ...(await original<typeof EmailModule>()),
  emailEnabled: () => true,
  sendEmail: (...args: Parameters<typeof send>) =>
    send(...args).then(() => true),
  sendEmailWithReceipt: (...args: Parameters<typeof send>) => send(...args),
}));
vi.mock("~/server/access", () => ({
  apiFeatureAccess: async (
    feature: Feature,
    role = "viewer",
  ): Promise<FeatureAccess> => {
    if (role === "admin" && ctx.membership.role === "viewer")
      return { ctx: null, denied: "unauthorized" };
    return allowPlan
      ? { ctx, denied: null }
      : { ctx: null, denied: "featureRequired", feature, plan: "pro" };
  },
}));
vi.mock("~/server/auth", () => ({
  auth: async () => ({
    user: { ...ctx.user, email: "proven@example.com", emailProven: proven },
  }),
}));

const { db: scopedDb } = await import("~/server/db");
const { tenantSession } = await import("~/server/db/tenant");
const { loadPortfolio } = await import("~/server/portfolio/data");
const { loadSavingsLedger, loadSavingsTotals } =
  await import("~/server/savings/ledger");
const { assertInPortfolio, forEachTenant, portfolioTenantIds } =
  await import("~/server/portfolio/scope");
const { runSavingsReportJob } = await import("./savingsDelivery");
const { loadSavingsReport } = await import("./savingsReport");
const { diffFindings, runAnalysis } = await import("~/server/sync/runSync");
const { loadRenewalPlan } = await import("~/server/renewals/loadPlan");
const { GET } = await import("~/app/api/reports/savings/pdf/route");
const { addSavingsRecipient, removeSavingsRecipient, sendSavingsTest } =
  await import("~/app/app/(dash)/reports/savings/actions");

beforeEach(async () => {
  db = await freshDb();
  const tenant = await seedTenant(db, 1, {
    name: "Contoso Operations",
    brandName: "Contoso Consulting",
    brandFooter: "Questions? reports@example.com",
  });
  const [membership] = await db
    .insert(schema.memberships)
    .values({
      tenantId: tenant.id,
      email: "proven@example.com",
      oid: "fixture-oid",
      role: "owner",
    })
    .returning();
  const entitlement = entitlementOf({
    tenant,
    record: null,
    covered: true,
    billingEnabled: false,
    now,
  });
  ctx = {
    tenant,
    membership: membership!,
    entitlement,
    user: {
      oid: "fixture-oid",
      tid: "fixture-home",
      name: "Sample Admin",
      upn: "proven@example.com",
      isDemo: false,
    },
    workspaces: [
      { id: tenant.id, name: tenant.name!, isDemo: false, role: "owner" },
    ],
  };
  send.mockClear();
  allowPlan = true;
  proven = true;
});

afterEach(async () => db.$client.close());

async function ledger(
  tenant: schema.TenantRow,
  cents: number,
  realized: string,
  options: Pick<
    typeof schema.savingsLedger.$inferInsert,
    "reversedAt" | "replacesEntryId" | "createdAt"
  > = {},
) {
  const [entry] = await db
    .insert(schema.savingsLedger)
    .values({
      tenantId: tenant.id,
      rule: "shelfware",
      vendor: "Microsoft",
      product: "Microsoft 365 Business Premium",
      seats: 2,
      monthlyCents: cents,
      currency: tenant.currency,
      reason: "seats_reduced",
      realizedAt: new Date(realized),
      ...options,
    })
    .returning({ id: schema.savingsLedger.id });
  return entry!.id;
}

async function recipient(
  tenant: schema.TenantRow,
  email: string,
  options: Partial<typeof schema.reportRecipients.$inferInsert> = {},
) {
  const [row] = await db
    .insert(schema.reportRecipients)
    .values({
      tenantId: tenant.id,
      kind: "client",
      verifiedAt: now,
      email,
      ...options,
    })
    .returning();
  return row!;
}

async function pro(tenant: schema.TenantRow) {
  await db.insert(schema.entitlements).values({
    tenantId: tenant.id,
    plan: "pro",
    source: "polar",
    status: "active",
    currentPeriodEnd: new Date("2027-01-03T08:00:00Z"),
  });
}

describe("portfolio membership and tenant sessions", () => {
  it("loads only memberships, sets the tenant session and normalizes workspace currency", async () => {
    const b = await seedTenant(db, 2, {
      currency: "USD",
      currencyRatePpm: 2_000_000,
    });
    const foreign = await seedTenant(db, 3, { name: "Contoso Foreign" });
    ctx.workspaces.push({
      id: b.id,
      name: b.name!,
      isDemo: false,
      role: "viewer",
    });
    for (const [tenant, waste] of [
      [ctx.tenant, 1000],
      [b, 4000],
      [foreign, 900000],
    ] as const) {
      await db.insert(schema.snapshots).values({
        tenantId: tenant.id,
        day: "2026-12-01",
        totalMonthlyWasteCents: waste,
      });
      await ledger(tenant, waste, "2026-12-01");
    }
    await db.insert(schema.findings).values([
      {
        tenantId: b.id,
        dedupeKey: "leak",
        rule: "saas_orphaned",
        title: "Synthetic leak",
        firstSeenAt: now,
      },
      {
        tenantId: b.id,
        dedupeKey: "other",
        rule: "shelfware",
        title: "Synthetic waste",
        firstSeenAt: now,
      },
    ]);
    const ids = portfolioTenantIds(ctx);
    expect(() => assertInPortfolio(ctx, foreign.id)).toThrow();
    expect(() => assertInPortfolio(ctx, b.id)).not.toThrow();
    const seen = await forEachTenant(ids, async (id) => {
      expect(tenantSession()).toBeDefined();
      const session = await scopedDb.execute<{ value: string }>(
        sql`select current_setting('app.tenant_id') as value`,
      );
      expect(
        (session as unknown as { rows: { value: string }[] }).rows[0]?.value,
      ).toBe(id);
      return id;
    });
    expect(seen).toEqual(ids);
    expect(tenantSession()).toBeUndefined();
    const rows = await loadPortfolio(ctx, now);
    const active = rows.find((row) => row.ws.id === ctx.tenant.id);
    const totals = await loadSavingsTotals(
      ctx.tenant.id,
      ctx.tenant.currency,
      now,
    );
    expect(totals.cumulative).toBe(75);
    expect(active?.toDateCents).toBe(totals.cumulative);
    expect(
      rows.map((row) => [
        row.ws.id,
        row.reportingWasteCents,
        row.monthCents,
        row.newLeaks,
      ]),
    ).toEqual([
      [b.id, 2000, 2000, 1],
      [ctx.tenant.id, 1000, 1000, 0],
    ]);
  });
});

const december = (day: number) => new Date(Date.UTC(2026, 11, day));

async function salesforceSync(
  day: number,
  count: number,
  {
    healthy = false,
    verified = true,
    directoryVerified = false,
    price = 10000,
    renamed = false,
    aliasCount = 0,
    aliasHealthy = false,
    offboarded = false,
    separateOwner = false,
    product = "Salesforce",
    disconnected = false,
  } = {},
) {
  const at = december(day);
  const upn = renamed ? "renamed@example.test" : "member@example.test";
  const alias = "alias@example.test";
  const users = [
    {
      graphId: offboarded ? "unrelated" : "member",
      upn: offboarded ? "unrelated@example.test" : upn,
      displayName: null,
      accountEnabled: true,
      mailAliases: offboarded ? [] : ["member@example.test", alias],
      licenses: [],
      lastActivity: null,
      copilotLastActivity: null,
    },
  ];
  if (separateOwner) {
    users[0]!.mailAliases = [];
    users.push({
      ...users[0]!,
      graphId: "leaver",
      upn: alias,
    });
  }
  const seats = mergeSaasSeats(
    mapSalesforceRecords(
      Array.from({ length: count + aliasCount }, (_, index) => ({
        Email: index < count ? upn : alias,
        LastLoginDate:
          healthy || (aliasHealthy && index >= count)
            ? at.toISOString()
            : "2025-01-01",
        Profile: { UserLicense: { Name: product } },
      })),
    ),
  );
  const prices = { "salesforce:Salesforce": price };
  const settings = { inactiveDays: 90, now: at };
  const findings = analyzeSaasWaste(
    "salesforce",
    seats,
    directoryIdentitiesOf(users),
    prices,
    settings,
  );
  await diffFindings(ctx.tenant.id, findings, at, {
    ...settings,
    users,
    skus: [],
    adobe: [],
    prices,
    exclusions: [],
    saas: new Map([["salesforce", seats]]),
    verifiedSources: new Set(
      verified ? ["salesforce"] : directoryVerified ? ["microsoft"] : [],
    ),
    removedSources: disconnected ? ["salesforce"] : [],
  });
  return db
    .select()
    .from(schema.savingsLedger)
    .orderBy(
      schema.savingsLedger.realizedAt,
      schema.savingsLedger.createdAt,
      schema.savingsLedger.id,
    );
}

async function checkAliasCredits(
  day: number,
  primary: number,
  alias: number,
  credited: number,
  options: {
    offboarded?: boolean;
    renamed?: boolean;
    verified?: boolean;
    directoryVerified?: boolean;
    aliasHealthy?: boolean;
    separateOwner?: boolean;
  } = {},
) {
  const sync = (date: number) =>
    salesforceSync(date, primary, { aliasCount: alias, ...options });
  const rows = await sync(day);
  const active = rows.filter((entry) => !entry.reversedAt);
  expect(active.reduce((sum, entry) => sum + entry.seats, 0)).toBe(credited);
  const totals = await loadSavingsTotals(
    ctx.tenant.id,
    ctx.tenant.currency,
    december(day),
  );
  expect(totals.runRate).toBe(credited * 10000);
  expect(await sync(day + 1)).toEqual(rows);
  return rows;
}

describe("monthly savings report", () => {
  it("uses the actual SKU labels in the PDF for verified Microsoft purchase cuts", async () => {
    const month = reportMonthKey(new Date());
    const observed = new Date(`${month}-01T00:00:00Z`);
    const removed = new Date(`${month}-02T00:00:00Z`);
    const known = "05e9a617-0261-4cee-bb44-138d3ef5d965";
    const unknown = "deadc0de-0000-4000-8000-000000000001";
    const previousSkus = [known, unknown].map((skuId) => ({
      skuId,
      skuPartNumber: skuId === known ? "SPE_E3" : "CUSTOM",
      prepaidEnabled: 3,
      consumedUnits: 1,
    }));
    const prices = { [known]: 3600, [unknown]: 500 };
    const findings = analyzeWaste({
      users: [],
      skus: previousSkus,
      prices,
      now: observed,
      activitySignal: "none",
      copilotSignal: "none",
    });
    await diffFindings(ctx.tenant.id, findings, observed);
    await diffFindings(ctx.tenant.id, [], removed, {
      users: [],
      previousSkus,
      skus: previousSkus.map((s) => ({ ...s, prepaidEnabled: 1 })),
      prices,
      now: removed,
      adobe: [],
      saas: new Map(),
      inactiveDays: 90,
      exclusions: [],
      verifiedSources: new Set(["microsoft"]),
    });
    const credits = await db.select().from(schema.savingsLedger);
    expect(credits).toHaveLength(2);
    expect(credits.every((c) => c.product === null)).toBe(true);
    const report = await loadSavingsReport(ctx.tenant, month, ctx.entitlement);
    expect(report.actions.map((a) => a.product)).toEqual([
      "Microsoft 365 E3",
      "Microsoft",
    ]);
    const response = await GET(
      new Request("https://example.com/api/reports/savings/pdf"),
    );
    const text = pdfText(Buffer.from(await response.arrayBuffer()));
    expect(text).toContain("Microsoft 365 E3");
    expect(text).not.toContain(unknown);
  });

  it("counts two Salesforce logins sharing an address through renewal and verified removal", async () => {
    const tenantId = ctx.tenant.id;
    const seats = mergeSaasSeats(
      mapSalesforceRecords([
        { Email: "admin@example.test", LastLoginDate: "2025-01-01" },
        { Email: "ADMIN@example.test", LastLoginDate: "2025-01-02" },
      ]),
    );
    const prices = { "salesforce:Salesforce": 10000 };
    await db
      .insert(schema.saasSeats)
      .values({ ...seats[0]!, tenantId, provider: "salesforce" });
    await db.insert(schema.priceBook).values({
      tenantId,
      skuId: "salesforce:Salesforce",
      monthlyPriceCents: 10000,
    });
    await db.insert(schema.vendorRenewals).values({
      tenantId,
      vendor: "Salesforce",
      contractName: "CRM",
      renewalDate: "2027-01-01",
    });
    const findings = analyzeSaasWaste("salesforce", seats, [], prices, {
      inactiveDays: 90,
      now,
    });
    expect(findings).toMatchObject([{ monthlyImpactCents: 20000 }]);
    await diffFindings(tenantId, findings, now);
    const plan = await loadRenewalPlan(ctx.tenant, now);
    expect(plan.items).toMatchObject([
      {
        paidSeats: 2,
        reclaimableSeats: 2,
        cutSeats: 2,
        annualSavingsCents: 240000,
      },
    ]);
    await db.delete(schema.saasSeats);
    await diffFindings(tenantId, [], now, {
      users: [],
      skus: [],
      prices,
      now,
      adobe: [],
      saas: new Map([["salesforce", []]]),
      inactiveDays: 90,
      exclusions: [],
      verifiedSources: new Set(["salesforce"]),
    });
    const report = await loadSavingsReport(
      ctx.tenant,
      "2026-12",
      ctx.entitlement,
      now,
    );
    expect(report.actions).toEqual([
      { product: "salesforce", monthlyCents: 20000, seats: 2 },
    ]);
  });

  it("credits each Salesforce drop once while a finding stays open and then resolves", async () => {
    expect(await salesforceSync(1, 2)).toEqual([]);
    const first = await salesforceSync(2, 1);
    expect(first).toMatchObject([
      {
        seats: 1,
        monthlyCents: 10000,
        realizedAt: december(2),
        reversedAt: null,
      },
    ]);
    expect(await db.query.findings.findFirst()).toMatchObject({
      status: "open",
      monthlyImpactCents: 10000,
    });
    expect(await salesforceSync(3, 1)).toEqual(first);
    const both = await salesforceSync(4, 0);
    expect(both).toMatchObject([
      first[0],
      {
        seats: 1,
        monthlyCents: 10000,
        realizedAt: december(4),
        reversedAt: null,
      },
    ]);
    expect(await salesforceSync(5, 0)).toEqual(both);
    expect(await salesforceSync(6, 1)).toMatchObject([
      first[0],
      { reversedAt: december(6) },
    ]);
    expect(await salesforceSync(7, 2)).toMatchObject([
      { reversedAt: december(7) },
      { reversedAt: december(6) },
    ]);
  });

  it("reverses only the returning Salesforce seats, retaining dates and prices through a rename", async () => {
    await salesforceSync(1, 2);
    const original = await salesforceSync(2, 0);
    expect(original).toMatchObject([{ seats: 2, monthlyCents: 20000 }]);
    const healthy = { healthy: true, renamed: true, price: 25000 };
    expect(await salesforceSync(3, 2, { ...healthy, verified: false })).toEqual(
      original,
    );
    // A rename updates the matching addresses even when the new login
    // has a different product. All financial fields stay unchanged.
    const { savingsSubjectKey } = await import("~/server/retention");
    const [owner, login, ...keys] = original[0]!.subjectKey!.split(",");
    expect(login).toBe(
      savingsSubjectKey(ctx.tenant.id, "salesforce", "member@example.test"),
    );
    keys.push(
      savingsSubjectKey(ctx.tenant.id, "salesforce", "renamed@example.test"),
    );
    expect(
      await salesforceSync(4, 1, { ...healthy, product: "Other" }),
    ).toEqual([
      { ...original[0], subjectKey: [owner, login, ...keys.sort()].join(",") },
    ]);
    const partial = await salesforceSync(5, 1, healthy);
    expect(partial).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: original[0]!.id,
          reversedAt: december(5),
        }),
        expect.objectContaining({
          replacesEntryId: original[0]!.id,
          realizedAt: december(2),
          createdAt: december(5),
          reversedAt: null,
          seats: 1,
          monthlyCents: 10000,
        }),
      ]),
    );
    expect(await salesforceSync(6, 1, healthy)).toEqual(partial);
    expect(await salesforceSync(7, 2, { ...healthy, verified: false })).toEqual(
      partial,
    );
    const totals = (day: number) =>
      loadSavingsTotals(ctx.tenant.id, ctx.tenant.currency, december(day));
    expect(await totals(7)).toEqual({
      runRate: 10000,
      cumulative: Math.round((3 * 20000 + 2 * 10000) / 31),
    });
    const returned = await salesforceSync(8, 2, healthy);
    expect(returned).toHaveLength(2);
    expect(returned.every((e) => e.reversedAt)).toBe(true);
    expect(await totals(9)).toEqual({
      runRate: 0,
      cumulative: Math.round((3 * 20000 + 3 * 10000) / 31),
    });
    expect(await salesforceSync(10, 2, healthy)).toEqual(returned);
    expect(
      (
        await loadSavingsLedger(
          ctx.tenant.id,
          ctx.tenant.currency,
          december(10),
        )
      ).realizedThisMonth,
    ).toBe(20000);
  });

  it("requires verified, priced Salesforce removals and ends partial credits on disconnect", async () => {
    await salesforceSync(1, 2);
    expect(await salesforceSync(2, 1, { verified: false })).toEqual([]);
    await salesforceSync(3, 2);
    expect(await salesforceSync(4, 1, { price: 0 })).toEqual([]);
    await salesforceSync(5, 2);
    expect(await salesforceSync(6, 1, { renamed: true })).toMatchObject([
      { seats: 1, monthlyCents: 10000, reversedAt: null },
    ]);
    expect(await salesforceSync(7, 0, { disconnected: true })).toMatchObject([
      { seats: 1, monthlyCents: 10000, reversedAt: december(7) },
    ]);
  });

  it("counts an unflagged healthy Salesforce alias in the baseline without crediting its disappearance", async () => {
    const healthyAlias = { aliasCount: 1, aliasHealthy: true };
    await salesforceSync(1, 2, healthyAlias);
    const partial = await salesforceSync(2, 1, healthyAlias);
    expect(partial).toMatchObject([
      { seats: 1, monthlyCents: 10000, reversedAt: null },
    ]);
    expect(await salesforceSync(3, 1)).toMatchObject([
      { id: partial[0]!.id, seats: 1, monthlyCents: 10000, reversedAt: null },
    ]);
    expect(await salesforceSync(4, 2)).toMatchObject([
      { reversedAt: december(4) },
    ]);
  });

  it("reverses a returning seat even if an unflagged alias vanished with it", async () => {
    await checkAliasCredits(1, 1, 1, 0, { aliasHealthy: true });
    await checkAliasCredits(3, 0, 0, 1);
    await checkAliasCredits(5, 1, 0, 0);
    await checkAliasCredits(7, 0, 0, 1);
  });

  it("reverses an inbox-only credit when the newly matched user regains a seat at an alias", async () => {
    const absent = { offboarded: true };
    await checkAliasCredits(1, 2, 0, 0, absent);
    await checkAliasCredits(3, 1, 0, 1, absent);
    await checkAliasCredits(5, 1, 0, 1);
    await checkAliasCredits(7, 0, 2, 0);
    await checkAliasCredits(9, 0, 0, 2);
  });

  it.each([1, 2])(
    "keeps the previous balances when matching two orphaned inboxes with %i seats on the second",
    async (second) => {
      const absent = { offboarded: true };
      await checkAliasCredits(1, 2, second, 0, absent);
      await checkAliasCredits(3, 1, 1, second, absent);
      await checkAliasCredits(5, 1, 1, second);
      await checkAliasCredits(7, 0, 2, second);
      await checkAliasCredits(9, 0, 1, second + 1);
      await checkAliasCredits(11, 0, 0, second + 2);
      await checkAliasCredits(13, 2, second, 0);
    },
  );

  it.each([true, false])(
    "retains a new directory address while every seat is removed (Salesforce refreshed: %s)",
    async (verified) => {
      await checkAliasCredits(1, 1, 0, 0);
      const [credit] = await checkAliasCredits(3, 0, 0, 1);
      const [updated] = await checkAliasCredits(5, 0, 0, 1, {
        renamed: true,
        directoryVerified: true,
        verified,
      });
      expect(updated).toMatchObject({
        id: credit!.id,
        realizedAt: credit!.realizedAt,
        monthlyCents: credit!.monthlyCents,
      });
      const removed = { offboarded: true, renamed: true };
      await checkAliasCredits(7, 1, 0, 0, removed);
      await checkAliasCredits(9, 0, 0, 1, removed);
    },
  );

  it("counts returns across both addresses after the directory user is gone", async () => {
    const absent = { offboarded: true };
    await checkAliasCredits(1, 2, 1, 0);
    await checkAliasCredits(3, 0, 0, 3, absent);
    await checkAliasCredits(5, 0, 1, 2, absent);
    await checkAliasCredits(7, 0, 0, 3, absent);
    await checkAliasCredits(9, 1, 1, 1, absent);
    await checkAliasCredits(11, 2, 1, 0, absent);
  });

  it("tracks a still-held alias on the sync that removes the directory user", async () => {
    const absent = { offboarded: true };
    await checkAliasCredits(1, 2, 1, 0);
    await checkAliasCredits(3, 0, 1, 2, absent);
    await checkAliasCredits(5, 0, 2, 1, absent);
    await checkAliasCredits(7, 1, 2, 0, absent);
  });

  it("recognizes moves to a previously healthy inbox during offboarding", async () => {
    const absent = { offboarded: true };
    await checkAliasCredits(1, 1, 1, 0, { aliasHealthy: true });
    await checkAliasCredits(3, 0, 2, 0, absent);
    await checkAliasCredits(5, 0, 0, 2, absent);
  });

  it("keeps the person's inboxes linked when seats move after offboarding", async () => {
    const absent = { offboarded: true };
    await checkAliasCredits(1, 1, 1, 0, { aliasHealthy: true });
    await checkAliasCredits(3, 1, 1, 0, absent);
    await checkAliasCredits(5, 0, 2, 0, absent);
    await checkAliasCredits(7, 1, 1, 0, absent);
    await checkAliasCredits(9, 0, 1, 1, absent);
    await checkAliasCredits(11, 0, 0, 2, absent);
    await checkAliasCredits(13, 2, 0, 0, absent);
    await checkAliasCredits(15, 0, 2, 0, absent);
    await checkAliasCredits(17, 0, 0, 2, absent);
  });

  it("links a previously unused directory alias when the directory user leaves", async () => {
    const absent = { offboarded: true };
    await checkAliasCredits(1, 1, 0, 0);
    await checkAliasCredits(3, 0, 1, 0, absent);
    await checkAliasCredits(5, 0, 0, 1, absent);
    await checkAliasCredits(7, 1, 0, 0, absent);
  });

  it("respects a new directory owner after a linked seat became orphaned", async () => {
    const assigned = { offboarded: true, separateOwner: true };
    await checkAliasCredits(1, 1, 1, 0, { aliasHealthy: true });
    await checkAliasCredits(3, 1, 1, 0, { offboarded: true });
    await checkAliasCredits(5, 1, 1, 0, assigned);
    await checkAliasCredits(7, 0, 1, 1, assigned);
    await checkAliasCredits(9, 0, 2, 1, assigned);
    await checkAliasCredits(11, 0, 0, 3, assigned);
    await checkAliasCredits(13, 1, 0, 2, assigned);
    await checkAliasCredits(15, 1, 2, 0, assigned);
  });

  it("keeps savings separate when a leaver's address is transferred to a manager", async () => {
    const separate = { separateOwner: true };
    await checkAliasCredits(1, 2, 1, 0, separate);
    await checkAliasCredits(3, 2, 0, 1, separate);
    await checkAliasCredits(5, 2, 0, 1);
    await checkAliasCredits(7, 1, 0, 2);
    await checkAliasCredits(9, 0, 0, 3);
    await checkAliasCredits(11, 1, 0, 2);
  });

  it("recovers a legacy open finding from the stored Salesforce snapshot before replacement", async () => {
    const tenantId = ctx.tenant.id;
    const upn = "member@example.test";
    const alias = "alias@example.test";
    await db.insert(schema.tenantUsers).values({
      tenantId,
      graphId: "member",
      upn,
      mailAliases: [alias],
    });
    const seat = {
      tenantId,
      provider: "salesforce" as const,
      email: upn,
      products: ["Salesforce"],
      lastActiveAt: new Date("2025-01-01"),
    };
    await db.insert(schema.saasSeats).values([
      { ...seat, products: ["Salesforce", "Salesforce"] },
      { ...seat, email: alias, lastActiveAt: new Date() },
    ]);
    await db.insert(schema.priceBook).values({
      tenantId,
      skuId: "salesforce:Salesforce",
      monthlyPriceCents: 10000,
    });
    await runAnalysis(tenantId);
    const [legacy] = await db
      .update(schema.findings)
      .set({
        detail: sql`detail - 'personSeatKeys' - 'personProductSeats'`,
      })
      .returning();
    expect(legacy?.detail.personSeatKeys).toBeUndefined();
    const replacement = () =>
      runAnalysis(
        tenantId,
        { verifiedSources: new Set(["salesforce"]) },
        {
          expectedCurrency: ctx.tenant.currency,
          persist: async (tx) => {
            await tx
              .update(schema.saasSeats)
              .set({ products: ["Salesforce"] })
              .where(eq(schema.saasSeats.email, upn));
          },
        },
      );
    await replacement();
    await replacement();
    expect(await db.query.findings.findFirst()).toMatchObject({
      id: legacy!.id,
      status: "open",
      detail: { personProductSeats: { salesforce: 2 } },
    });
    expect(await db.query.savingsLedger.findMany()).toMatchObject([
      { seats: 1, monthlyCents: 10000, reversedAt: null },
    ]);
  });

  it.each([
    ["matching", 1],
    ["newer", 0],
    ["foreign", 0],
    ["mismatched", 0],
  ] as const)(
    "uses only matching prior Salesforce evidence on a direct diff (%s)",
    async (snapshot, credit) => {
      const healthy = { aliasCount: 1, aliasHealthy: true };
      await salesforceSync(1, 2, healthy);
      await db.update(schema.findings).set({
        detail: sql`detail - 'personSeatKeys' - 'personProductSeats'`,
      });
      const tenantId =
        snapshot === "foreign" ? (await seedTenant(db, 2)).id : ctx.tenant.id;
      const upn = "member@example.test";
      const alias = "alias@example.test";
      await db.insert(schema.tenantUsers).values({
        tenantId,
        graphId: "member",
        upn,
        mailAliases: [alias],
        syncedAt: december(1),
      });
      const seat = {
        tenantId,
        provider: "salesforce" as const,
        syncedAt: december(1),
      };
      await db.insert(schema.saasSeats).values([
        {
          ...seat,
          email: upn,
          products: [
            "Salesforce",
            snapshot === "mismatched" ? "Other" : "Salesforce",
          ],
        },
        {
          ...seat,
          email: alias,
          products: ["Salesforce"],
          syncedAt: december(snapshot === "newer" ? 2 : 1),
        },
      ]);
      // A loses one seat. Without a trusted record of B's healthy seat the
      // two previously flagged seats and two held now prove no net release.
      const entries = await salesforceSync(3, 1, healthy);
      expect(entries).toHaveLength(credit);
      expect(await salesforceSync(4, 1, healthy)).toEqual(entries);
    },
  );

  it("counts partial Salesforce removals and returns across simultaneous directory aliases", async () => {
    await checkAliasCredits(1, 2, 1, 0);
    await checkAliasCredits(3, 1, 1, 1);
    await checkAliasCredits(5, 0, 0, 3);
    await checkAliasCredits(7, 1, 1, 1);
    await checkAliasCredits(9, 2, 1, 0);
    const ledger = await loadSavingsLedger(
      ctx.tenant.id,
      ctx.tenant.currency,
      december(10),
    );
    expect(ledger.realizedThisMonth).toBe(30000);
    expect(ledger.cumulative).toBe(
      Math.round((2 * 10000 + 2 * 30000 + 2 * 10000) / 31),
    );
  });

  it("credits all three Salesforce seats when simultaneous directory aliases disappear together", async () => {
    await checkAliasCredits(1, 2, 1, 0);
    await checkAliasCredits(3, 0, 0, 3);
  });

  it("records no savings when Salesforce seats move between simultaneous directory aliases", async () => {
    await checkAliasCredits(1, 2, 1, 0);
    expect(await checkAliasCredits(3, 1, 2, 0)).toEqual([]);
    expect(await checkAliasCredits(5, 0, 3, 0)).toEqual([]);
  });

  it("uses UTC realization buckets and values cumulative savings and run-rate at the cutoff", async () => {
    await ledger(ctx.tenant, 100, "2026-10-31T23:59:59Z");
    const original = await ledger(ctx.tenant, 1200, "2026-11-01T00:00:00Z", {
      reversedAt: new Date("2026-11-16T00:00:00Z"),
    });
    await ledger(ctx.tenant, 2400, "2026-11-01T00:00:00Z", {
      replacesEntryId: original,
      createdAt: new Date("2026-11-16T00:00:00Z"),
    });
    await ledger(ctx.tenant, 500, "2026-11-30T23:59:59Z", {
      reversedAt: new Date("2026-12-02T00:00:00Z"),
    });
    await ledger(ctx.tenant, 9000, "2026-12-01T00:00:01Z");
    await db.insert(schema.findings).values([
      {
        tenantId: ctx.tenant.id,
        dedupeKey: "open",
        rule: "shelfware",
        title: "Synthetic",
        monthlyImpactCents: 740,
      },
      {
        tenantId: ctx.tenant.id,
        dedupeKey: "resolved",
        rule: "shelfware",
        title: "Synthetic",
        status: "resolved",
        monthlyImpactCents: 2000,
      },
    ]);
    const report = await loadSavingsReport(
      ctx.tenant,
      "2026-11",
      ctx.entitlement,
      now,
    );
    expect(report).toMatchObject({
      monthCents: 1700,
      toDateCents: 1900,
      annualCents: 36000,
      wasteCents: 740,
      branding: { footer: "Questions? reports@example.com" },
    });
    expect(report.actions).toEqual(
      [1200, 500].map((monthlyCents) => ({
        seats: 2,
        monthlyCents,
        product: "Microsoft 365 Business Premium",
      })),
    );
    const savings = await loadSavingsLedger(
      ctx.tenant.id,
      ctx.tenant.currency,
      now,
    );
    expect(savings.series.find(({ month }) => month === "2026-11")?.cents).toBe(
      report.monthCents,
    );
  });

  it("sends once per month to confirmed, subscribed, unblocked client recipients with savings", async () => {
    const tenant = ctx.tenant;
    const zero = await seedTenant(db, 2);
    const free = await seedTenant(db, 3);
    await pro(tenant);
    await pro(zero);
    await ledger(tenant, 1000, "2026-11-01", {
      reversedAt: new Date("2026-11-01"),
    });
    await ledger(free, 1000, "2026-11-01");
    const confirmed = await recipient(tenant, "confirmed@example.com");
    await recipient(tenant, "pending@example.com", { verifiedAt: null });
    await recipient(tenant, "unsubscribed@example.com", {
      unsubscribedAt: now,
    });
    await recipient(tenant, "finance@example.com", { kind: "finance" });
    await recipient(tenant, "blocked@example.com");
    await recipient(zero, "zero@example.com");
    await recipient(free, "free@example.com");
    await db.insert(schema.emailBlocks).values({
      tenantId: tenant.id,
      email: "blocked@example.com",
      reason: "bounced",
    });
    expect(await runSavingsReportJob({ now })).toMatchObject({
      sent: 1,
      skippedBlocked: 1,
      skippedNoSavings: 1,
      skippedNoPlan: 1,
    });
    expect(await runSavingsReportJob({ now })).toMatchObject({
      sent: 0,
      skippedAlreadySent: 1,
    });
    expect(send).toHaveBeenCalledTimes(1);
    const message = send.mock.calls[0]?.[0];
    expect(message?.to).toEqual([confirmed.email]);
    expect(message?.headers?.["List-Unsubscribe"]).toContain(
      `r=${confirmed.id}&k=client`,
    );
    expect(message?.headers?.["List-Unsubscribe-Post"]).toBe(
      "List-Unsubscribe=One-Click",
    );
    expect(message?.attachments).toHaveLength(1);
    expect(message?.attachments?.[0]?.filename).toBe(
      "licensemeter-savings-report-contoso-operations-2026-11.pdf",
    );
    expect(message?.attachments?.[0]?.content).toMatch(/^JVBER/);
    const rows = await db.select().from(schema.emailDeliveries);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      periodKey: "2026-11",
      job: "savings_report",
      status: "sent",
    });
  });

  it("restricts preview PDF and management to the active workspace, role and plan", async () => {
    const foreign = await seedTenant(db, 3);
    const foreignRecipient = await recipient(foreign, "foreign@example.com");
    const pdf = (id: string) =>
      GET(
        new Request(
          `https://example.com/api/reports/savings/pdf?workspace=${id}`,
        ),
      );
    expect((await pdf(foreign.id)).status).toBe(401);
    expect(await addSavingsRecipient(foreign.id, new FormData())).toMatchObject(
      { ok: false },
    );
    expect(
      await removeSavingsRecipient(ctx.tenant.id, foreignRecipient.id),
    ).toMatchObject({ ok: false });
    allowPlan = false;
    expect((await pdf(ctx.tenant.id)).status).toBe(402);
    expect(await sendSavingsTest(ctx.tenant.id)).toMatchObject({ ok: false });
    allowPlan = true;
    ctx.membership.role = "viewer";
    expect((await pdf(ctx.tenant.id)).headers.get("content-type")).toBe(
      "application/pdf",
    );
    expect(await sendSavingsTest(ctx.tenant.id)).toMatchObject({ ok: false });
    expect(send).not.toHaveBeenCalled();
  });

  it("sends tests only to the proven session address, at most three per hour, without ledger writes", async () => {
    proven = false;
    const unverified = await sendSavingsTest(ctx.tenant.id);
    expect(unverified.ok).toBe(false);
    expect(unverified.error).toContain("verified");
    proven = true;
    for (let i = 0; i < 3; i++)
      expect(await sendSavingsTest(ctx.tenant.id)).toEqual({ ok: true });
    const limited = await sendSavingsTest(ctx.tenant.id);
    expect(limited.ok).toBe(false);
    expect(limited.error).toContain("three");
    expect(send).toHaveBeenCalledTimes(3);
    for (const [message] of send.mock.calls) {
      expect(message.to).toEqual(["proven@example.com"]);
      expect(message.subject).toMatch(/^\[Test\] /);
    }
    expect(await db.select().from(schema.emailDeliveries)).toEqual([]);
  });
});
