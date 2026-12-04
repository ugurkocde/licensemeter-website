import { expect, it } from "vitest";
import { findingLicenses, resolutionOf } from "./resolution";

const now = new Date("2026-10-27T00:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
const skuId = "product";
const license = {
  skuId,
  assignedByGroup: null,
  state: "Active",
  disabledPlans: [],
};
const member = {
  graphId: "member",
  upn: "member@example.test",
  displayName: null,
  accountEnabled: true,
  lastActivity: daysAgo(100),
  copilotLastActivity: null,
  licenses: [license],
};
const finding = {
  rule: "inactive_90d" as const,
  graphUserId: member.graphId,
  skuId: null,
  monthlyImpactCents: 200,
  detail: {
    licenses: [{ skuId, monthlyPriceCents: 200 }],
    inactiveThreshold: 90,
    lastActivity: member.lastActivity.toISOString(),
  },
};
const shelfware = {
  rule: "shelfware" as const,
  graphUserId: null,
  skuId,
  monthlyImpactCents: 400,
  detail: {
    purchased: 10,
    prepaidEnabled: 10,
    trialUnits: 0,
    assigned: 8,
    unassigned: 2,
    unitPriceCents: 200,
  },
};
const sku = {
  skuId,
  skuPartNumber: "PRODUCT",
  prepaidEnabled: 10,
  consumedUnits: 8,
};
const classify = (
  overrides: Partial<Parameters<typeof resolutionOf>[0]> = {},
) =>
  resolutionOf({
    users: [member],
    skus: [sku],
    now,
    adobe: [],
    saas: new Map(),
    prices: { [skuId]: 200 },
    exclusions: [],
    inactiveDays: 90,
    verifiedSources: new Set(["microsoft"]),
    ...overrides,
  });

it("records removal when the user is gone or no longer holds the SKU", () => {
  for (const users of [[], [{ ...member, licenses: [] }]]) {
    expect(classify({ users })(finding)).toEqual({
      reason: "license_removed",
      entries: [{ monthlyCents: 200, skuId, seats: 1 }],
    });
  }
});
it("caps a purchased reduction at the previously flagged seats", () => {
  expect(
    classify({ skus: [{ ...sku, prepaidEnabled: 5 }] })(shelfware),
  ).toEqual({
    reason: "seats_reduced",
    entries: [{ monthlyCents: 400, skuId, seats: 2 }],
  });
  expect(
    classify({ skus: [{ ...sku, prepaidEnabled: 9, consumedUnits: 9 }] })(
      shelfware,
    ),
  ).toMatchObject({ entries: [{ monthlyCents: 200 }] });
});

it("bounds purchase credits by the net reduction in billed seats when over-assigned", () => {
  const halfUsed = {
    ...shelfware,
    monthlyImpactCents: 1000,
    detail: {
      ...shelfware.detail,
      assigned: 5,
      unassigned: 5,
    },
  };
  expect(
    classify({ skus: [{ ...sku, prepaidEnabled: 8, consumedUnits: 10 }] })(
      halfUsed,
    ),
  ).toEqual({ reason: "seats_assigned" });
  expect(
    classify({ skus: [{ ...sku, prepaidEnabled: 8, consumedUnits: 9 }] })(
      halfUsed,
    ),
  ).toEqual({
    reason: "seats_reduced",
    entries: [{ monthlyCents: 200, skuId, seats: 1 }],
  });
});
it("recognizes exclusions", () => {
  expect(classify({ exclusions: [member.upn] })(finding).reason).toBe(
    "excluded",
  );
});
it("recognizes a threshold change with unchanged activity", () => {
  expect(classify({ inactiveDays: 110 })(finding).reason).toBe(
    "threshold_changed",
  );
});
it("recognizes resumed activity and re-enabled accounts", () => {
  expect(
    classify({ users: [{ ...member, lastActivity: daysAgo(15) }] })(finding)
      .reason,
  ).toBe("activity_resumed");
  expect(
    classify()({ ...finding, rule: "disabled_account_with_license" }).reason,
  ).toBe("activity_resumed");
});
it("recognizes assigned idle seats", () => {
  expect(
    classify({ skus: [{ ...sku, consumedUnits: 10 }] })(shelfware).reason,
  ).toBe("seats_assigned");
});
it("prefers a disconnected source over an apparent removal", () => {
  expect(
    classify({ users: [], removedSources: ["microsoft"] })(finding).reason,
  ).toBe("source_removed");
});
it("recognizes a vanished finding whose only available change is an explicit zero price", () => {
  expect(classify({ prices: { [skuId]: 0 } })(finding).reason).toBe(
    "price_changed",
  );
});
it("records unknown resolutions as other, including an unverified source", () => {
  expect(
    classify({ users: [], verifiedSources: new Set() })(finding).reason,
  ).toBe("other");
});

it("does not credit when trial data appears with prepaid seats unchanged", () => {
  expect(classify({ skus: [{ ...sku, trialUnits: 2 }] })(shelfware)).toEqual({
    reason: "other",
  });
});

it("does not credit legacy shelfware without the prepaid baseline", () => {
  const detail = {
    purchased: 10,
    assigned: 8,
    unassigned: 2,
    unitPriceCents: 200,
  };
  expect(classify({ skus: [] })({ ...shelfware, detail })).toEqual({
    reason: "other",
  });
});

it("splits a multi-SKU removal and skips unpriced licenses", () => {
  const detail = {
    licenses: [
      { skuId, monthlyPriceCents: 200 },
      { skuId: "second", monthlyPriceCents: 100 },
      { skuId: "unpriced", monthlyPriceCents: 0 },
    ],
  };
  expect(
    classify({ users: [] })({ ...finding, detail, monthlyImpactCents: 300 }),
  ).toEqual({
    reason: "license_removed",
    entries: [
      { skuId, seats: 1, monthlyCents: 200 },
      { skuId: "second", seats: 1, monthlyCents: 100 },
    ],
  });
});

it("finds a renamed CSV seat through the former address of an orphaned finding", () => {
  const currentAddress = "member@new.example.test";
  const resolution = classify({
    users: [{ ...member, upn: currentAddress, mailAliases: [member.upn] }],
    saas: new Map([
      [
        "chatgpt",
        [
          {
            email: currentAddress,
            products: ["Renamed"],
            status: "active",
            displayName: null,
            lastActiveAt: null,
          },
        ],
      ],
    ]),
    prices: { "chatgpt:Original": 200 },
    verifiedSources: new Set(["chatgpt"]),
  });
  expect(
    resolution({
      ...finding,
      rule: "saas_orphaned",
      graphUserId: null,
      detail: { upn: member.upn, provider: "chatgpt", products: ["Original"] },
    }),
  ).toEqual({ reason: "activity_resumed" });
});

it("treats only active Adobe rows as holding the flagged product", () => {
  const adobeFinding = {
    ...finding,
    rule: "adobe_disabled_in_entra" as const,
    detail: { upn: member.upn, products: ["Product"], adobe: true },
  };
  for (const status of ["active", "inactive"]) {
    const result = classify({
      adobe: [{ email: member.upn, status, products: ["Product"] }],
      prices: { "adobe:Product": 200 },
      verifiedSources: new Set(["adobe"]),
    })(adobeFinding);
    expect(result.reason).toBe(
      status === "active" ? "activity_resumed" : "license_removed",
    );
  }
});

it("never treats right_size findings as full-SKU removals in findingLicenses", () => {
  const E5 = "06ebc4ee-1bb5-47dd-8120-11324bc54e06";
  const E3 = "05e9a617-0261-4cee-bb44-138d3ef5d965";
  const rsFinding = {
    rule: "right_size" as const,
    graphUserId: member.graphId,
    skuId: E5,
    monthlyImpactCents: 2100,
    detail: {
      fromSkuId: E5,
      toSkuId: E3,
      fromMonthlyCents: 5700,
      toMonthlyCents: 3600,
    },
  };
  expect(findingLicenses(rsFinding).size).toBe(0);
});

it("credits only the delta when a right_size user moves to a cheaper target SKU", () => {
  const E5 = "06ebc4ee-1bb5-47dd-8120-11324bc54e06";
  const E3 = "05e9a617-0261-4cee-bb44-138d3ef5d965";
  const rsFinding = {
    rule: "right_size" as const,
    graphUserId: member.graphId,
    skuId: E5,
    monthlyImpactCents: 2100,
    detail: {
      fromSkuId: E5,
      toSkuId: E3,
      fromMonthlyCents: 5700,
      toMonthlyCents: 3600,
    },
  };

  // Swapped E5 -> E3: credit delta (2100) under license_right_sized
  expect(
    classify({
      users: [{ ...member, licenses: [{ ...license, skuId: E3 }] }],
      prices: { [E5]: 5700, [E3]: 3600 },
    })(rsFinding),
  ).toEqual({
    reason: "license_right_sized",
    entries: [{ skuId: E5, seats: 1, monthlyCents: 2100 }],
  });

  // Offboarded / source removed without target held: NO right-size credit
  expect(
    classify({
      users: [{ ...member, licenses: [] }],
      prices: { [E5]: 5700, [E3]: 3600 },
    })(rsFinding),
  ).toEqual({ reason: "other" });

  // Source still held (e.g., user started using desktop apps or plan re-enabled): no credit
  expect(
    classify({
      users: [{ ...member, licenses: [{ ...license, skuId: E5 }] }],
      prices: { [E5]: 5700, [E3]: 3600 },
    })(rsFinding),
  ).toEqual({ reason: "other" });
});
