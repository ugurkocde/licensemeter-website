import { describe, expect, it, vi } from "vitest";

vi.mock("~/env", () => ({
  env: {
    NODE_ENV: "test",
    AUTH_SECRET: "test-secret-0123456789abcdef0123456789abcdef",
  },
}));
vi.mock("~/server/db", () => ({ db: {} }));

const { savingsSubjectKey } = await import("~/server/retention");
const { reconcileSavings, savingsSubjects } = await import("./reconcile");

const NOW = new Date("2026-12-04T12:00:00Z");
const TENANT_ID = "00000000-0000-4000-8000-000000000001";
const E5 = "06ebc4ee-1bb5-47dd-8120-11324bc54e06";
const E3 = "05e9a617-0261-4cee-bb44-138d3ef5d965";

describe("reconcileSavings for right-sizing", () => {
  it("reverses a license_right_sized credit when the user holds the source SKU again", () => {
    const subjectKey = savingsSubjectKey(TENANT_ID, "directory", "u1");
    const active = [
      {
        id: "entry-1",
        tenantId: TENANT_ID,
        findingId: "f-rs-1",
        rule: "right_size" as const,
        reason: "license_right_sized" as const,
        vendor: "Microsoft",
        skuId: E5,
        product: null,
        seats: 1,
        monthlyCents: 2100,
        currency: "EUR",
        subjectKey,
        realizedAt: new Date("2026-11-20T00:00:00Z"),
        createdAt: new Date("2026-11-20T00:00:00Z"),
        replacesEntryId: null,
        reversedAt: null,
      },
    ];
    const state = {
      users: [
        {
          graphId: "u1",
          upn: "alex@northwind.example",
          displayName: "Alex",
          accountEnabled: true,
          lastActivity: NOW,
          copilotLastActivity: null,
          licenses: [
            {
              skuId: E5,
              assignedByGroup: null,
              state: "Active",
              disabledPlans: [],
            },
          ],
        },
      ],
      skus: [
        {
          skuId: E5,
          skuPartNumber: "SPE_E5",
          prepaidEnabled: 10,
          consumedUnits: 10,
        },
      ],
      previousSkus: [
        {
          skuId: E5,
          skuPartNumber: "SPE_E5",
          prepaidEnabled: 10,
          consumedUnits: 9,
        },
      ],
      now: NOW,
      adobe: [],
      saas: new Map(),
      prices: { [E5]: 5700, [E3]: 3600 },
      exclusions: [],
      inactiveDays: 90,
      verifiedSources: new Set<"microsoft">(["microsoft"]),
    };
    const res = reconcileSavings(
      active,
      [],
      [],
      new Set(),
      state,
      savingsSubjects(TENANT_ID, state),
      TENANT_ID,
      NOW,
    );
    expect([...res.reversed]).toEqual(["entry-1"]);
    expect(res.additions).toEqual([]);
  });

  it("keeps the successor at the delta when a later seats_reduced cut replaces a right-sized credit", () => {
    const subjectKey = savingsSubjectKey(TENANT_ID, "directory", "u1");
    const active = [
      {
        id: "entry-rs",
        tenantId: TENANT_ID,
        findingId: "f-rs-1",
        rule: "right_size" as const,
        reason: "license_right_sized" as const,
        vendor: "Microsoft",
        skuId: E5,
        product: null,
        seats: 1,
        monthlyCents: 2100,
        currency: "EUR",
        subjectKey,
        realizedAt: new Date("2026-11-20T00:00:00Z"),
        createdAt: new Date("2026-11-20T00:00:00Z"),
        replacesEntryId: null,
        reversedAt: null,
      },
    ];
    // At renewal, 1 idle E5 seat is cut (worth 5700 full price on shelfware).
    // Replacing the right-sized credit must keep total credit at 2100 (the delta),
    // never 5700 and never 2100 + 5700.
    const candidates = [
      {
        tenantId: TENANT_ID,
        findingId: "f-shelf-1",
        rule: "shelfware" as const,
        reason: "seats_reduced" as const,
        vendor: "Microsoft",
        skuId: E5,
        product: null,
        seats: 1,
        monthlyCents: 5700,
        currency: "EUR",
        subjectKey: null,
        realizedAt: NOW,
      },
    ];
    const state = {
      users: [
        {
          graphId: "u1",
          upn: "alex@northwind.example",
          displayName: "Alex",
          accountEnabled: true,
          lastActivity: NOW,
          copilotLastActivity: null,
          licenses: [
            {
              skuId: E3,
              assignedByGroup: null,
              state: "Active",
              disabledPlans: [],
            },
          ],
        },
      ],
      skus: [
        {
          skuId: E5,
          skuPartNumber: "SPE_E5",
          prepaidEnabled: 9,
          consumedUnits: 9,
        },
      ],
      previousSkus: [
        {
          skuId: E5,
          skuPartNumber: "SPE_E5",
          prepaidEnabled: 10,
          consumedUnits: 9,
        },
      ],
      now: NOW,
      adobe: [],
      saas: new Map(),
      prices: { [E5]: 5700, [E3]: 3600 },
      exclusions: [],
      inactiveDays: 90,
      verifiedSources: new Set<"microsoft">(["microsoft"]),
    };
    const res = reconcileSavings(
      active,
      candidates,
      [],
      new Set(),
      state,
      savingsSubjects(TENANT_ID, state),
      TENANT_ID,
      NOW,
    );
    expect([...res.reversed]).toEqual(["entry-rs"]);
    expect(res.additions).toHaveLength(1);
    expect(res.additions[0]).toMatchObject({
      reason: "seats_reduced",
      skuId: E5,
      seats: 1,
      monthlyCents: 2100,
    });
  });

  it("reserves purchase cuts for fresh right-sizing removals before full-price purchase credit", () => {
    const u1Key = savingsSubjectKey(TENANT_ID, "directory", "u1");
    const u2Key = savingsSubjectKey(TENANT_ID, "directory", "u2");
    const active = [
      {
        id: "entry-rs-prior",
        tenantId: TENANT_ID,
        findingId: "f-rs-1",
        rule: "right_size" as const,
        reason: "license_right_sized" as const,
        vendor: "Microsoft",
        skuId: E5,
        product: null,
        seats: 1,
        monthlyCents: 2100,
        currency: "EUR",
        subjectKey: u1Key,
        realizedAt: new Date("2026-11-20T00:00:00Z"),
        createdAt: new Date("2026-11-20T00:00:00Z"),
        replacesEntryId: null,
        reversedAt: null,
      },
    ];
    // Purchased 10 -> 8, assigned 9 -> 8. Prior right-size credit 2100 + fresh
    // right-size swap 2100 + shelfware purchase candidate 5700. Both cut seats
    // came from right-sizing, so expected total is 4200 (never 7800).
    const candidates = [
      {
        tenantId: TENANT_ID,
        findingId: "f-shelf-1",
        rule: "shelfware" as const,
        reason: "seats_reduced" as const,
        vendor: "Microsoft",
        skuId: E5,
        product: null,
        seats: 1,
        monthlyCents: 5700,
        currency: "EUR",
        subjectKey: null,
        realizedAt: NOW,
      },
      {
        tenantId: TENANT_ID,
        findingId: "f-rs-2",
        rule: "right_size" as const,
        reason: "license_right_sized" as const,
        vendor: "Microsoft",
        skuId: E5,
        product: null,
        seats: 1,
        monthlyCents: 2100,
        currency: "EUR",
        subjectKey: u2Key,
        realizedAt: NOW,
      },
    ];
    const state = {
      users: [
        {
          graphId: "u1",
          upn: "alex@northwind.example",
          displayName: "Alex",
          accountEnabled: true,
          lastActivity: NOW,
          copilotLastActivity: null,
          licenses: [
            {
              skuId: E3,
              assignedByGroup: null,
              state: "Active",
              disabledPlans: [],
            },
          ],
        },
        {
          graphId: "u2",
          upn: "beth@northwind.example",
          displayName: "Beth",
          accountEnabled: true,
          lastActivity: NOW,
          copilotLastActivity: null,
          licenses: [
            {
              skuId: E3,
              assignedByGroup: null,
              state: "Active",
              disabledPlans: [],
            },
          ],
        },
      ],
      skus: [
        {
          skuId: E5,
          skuPartNumber: "SPE_E5",
          prepaidEnabled: 8,
          consumedUnits: 8,
        },
      ],
      previousSkus: [
        {
          skuId: E5,
          skuPartNumber: "SPE_E5",
          prepaidEnabled: 10,
          consumedUnits: 9,
        },
      ],
      now: NOW,
      adobe: [],
      saas: new Map(),
      prices: { [E5]: 5700, [E3]: 3600 },
      exclusions: [],
      inactiveDays: 90,
      verifiedSources: new Set<"microsoft">(["microsoft"]),
    };
    const res = reconcileSavings(
      active,
      candidates,
      [],
      new Set(),
      state,
      savingsSubjects(TENANT_ID, state),
      TENANT_ID,
      NOW,
    );
    expect([...res.reversed]).toEqual(["entry-rs-prior"]);
    expect(res.additions).toHaveLength(2);
    expect(res.additions.every((e) => e.reason === "seats_reduced")).toBe(true);
    expect(res.additions.reduce((sum, e) => sum + e.monthlyCents, 0)).toBe(
      4200,
    );
  });
});
