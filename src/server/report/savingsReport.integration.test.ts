import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccessContext, FeatureAccess } from "~/server/access";
import * as schema from "~/server/db/schema";
import type * as EmailModule from "~/server/email";
import { entitlementOf, type Feature } from "~/server/entitlement";
import { freshDb, seedTenant, type TestDb } from "~/server/mcp/testHarness";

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

describe("monthly savings report", () => {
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
