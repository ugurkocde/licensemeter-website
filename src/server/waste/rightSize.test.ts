import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("~/server/actions", () => ({
  setRightSizeUnusedFeatures: vi.fn(),
}));

import { RightSizeStatementForm } from "~/components/workspace/RightSizeStatementForm";

import {
  SERVICE_PLAN_NAMES,
  SKU_CATALOG,
  skuDefaultPriceCents,
} from "~/server/graph/skuCatalog";
import type { UsageProfile } from "~/server/types";
import { analyzeWaste, type WasteInput, type WasteUser } from "./engine";
import {
  BUSINESS_PREMIUM_CAUTION,
  DOWNGRADE_PATHS,
  MAILBOX_HEADROOM_BYTES,
  RIGHT_SIZE_CAPABILITY_GROUP_PLANS,
  RIGHT_SIZE_CAPABILITY_KEYS,
  RIGHT_SIZE_PLANS,
} from "./rightSize";

const NOW = new Date("2026-12-04T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

const M365_E5 = "06ebc4ee-1bb5-47dd-8120-11324bc54e06";
const M365_E3 = "05e9a617-0261-4cee-bb44-138d3ef5d965";
const M365_E5_NO_TEAMS = "18a4bd3f-0b5b-4887-b04f-61dd0ee15f5e";
const M365_E3_NO_TEAMS = "dcf0408c-aaec-446c-afd4-43e3683943ea";
const M365_E5_EEA = "3271cf8e-2be5-4a09-a549-70fd05baaa17";
const M365_E3_EEA = "c2fe850d-fbbb-4858-b67d-bd0c6e746da3";
const O365_E5 = "c7df2760-2c81-4ef7-b578-5b5392b571df";
const O365_E3 = "6fd2c87f-b296-42f0-b197-1e91e994b900";
const O365_E1 = "18181a46-0d4e-45cd-891e-60aabd171b4e";
const BUS_PREMIUM = "cbdc14ab-d96c-4c30-b9f4-6ada7cdc1d46";
const BUS_STANDARD = "f245ecc8-75af-4f8e-b61f-27d8114de5f3";
const BUS_BASIC = "3b555118-da6a-4418-894f-7df1e2096870";
const EXCHANGE_P1 = "4b9405b0-7788-4568-add1-99614e613b69";

const plansFor = (fromSkuId: string): string[] => [
  ...(DOWNGRADE_PATHS.find((p) => p.fromSkuId === fromSkuId)
    ?.differentiatingPlans ?? []),
];

const E5_ALL_DISABLED = plansFor(M365_E5);
const E5_NO_TEAMS_ALL_DISABLED = plansFor(M365_E5_NO_TEAMS);
const E5_EEA_ALL_DISABLED = plansFor(M365_E5_EEA);
const BP_DIFF_DISABLED = plansFor(BUS_PREMIUM);

const WEB_ONLY_PROFILE: UsageProfile = {
  desktopActivations: 0,
  desktopAppUse: false,
  mailboxBytes: 5 * 1024 * 1024 * 1024,
  hasArchive: false,
  recipientType: "User",
  appLastActivity: "2026-12-03",
  observedAt: "2026-12-03",
};

const makeUser = (overrides: Partial<WasteUser> = {}): WasteUser => ({
  graphId: "u1",
  upn: "alex.rivera@northwind.example",
  displayName: "Alex Rivera",
  accountEnabled: true,
  userType: "Member",
  createdDateTime: daysAgo(240),
  lastActivity: daysAgo(2),
  copilotLastActivity: null,
  licenses: [
    {
      skuId: M365_E5,
      assignedByGroup: null,
      disabledPlans: [],
      state: "Active",
    },
  ],
  usageProfile: null,
  ...overrides,
});

const baseInput = (overrides: Partial<WasteInput> = {}): WasteInput => ({
  now: NOW,
  inactiveDays: 90,
  activitySignal: "full",
  copilotSignal: "none",
  prices: {
    [M365_E5]: 5700,
    [M365_E3]: 3600,
    [O365_E5]: 3800,
    [O365_E3]: 2300,
    [O365_E1]: 1000,
    [BUS_PREMIUM]: 2200,
    [BUS_STANDARD]: 1250,
    [BUS_BASIC]: 600,
    [EXCHANGE_P1]: 400,
  },
  priceSources: {
    [M365_E5]: "custom",
    [M365_E3]: "custom",
    [O365_E3]: "default",
    [BUS_STANDARD]: "custom",
    [BUS_PREMIUM]: "custom",
  },
  skus: [
    {
      skuId: M365_E5,
      skuPartNumber: "SPE_E5",
      prepaidEnabled: 10,
      consumedUnits: 10,
    },
    {
      skuId: M365_E3,
      skuPartNumber: "SPE_E3",
      prepaidEnabled: 20,
      consumedUnits: 17,
    },
  ],
  users: [],
  ...overrides,
});

describe("DOWNGRADE_PATHS table invariants", () => {
  it("references valid SKU catalog entries and service plan names", () => {
    for (const path of DOWNGRADE_PATHS) {
      expect(
        SKU_CATALOG[path.fromSkuId],
        `Missing source SKU ${path.fromSkuId}`,
      ).toBeDefined();
      expect(
        SKU_CATALOG[path.toSkuId],
        `Missing target SKU ${path.toSkuId}`,
      ).toBeDefined();
      expect(path.differentiatingPlans.length).toBeGreaterThan(0);
      expect(new Set(path.differentiatingPlans).size).toBe(
        path.differentiatingPlans.length,
      );
      for (const planId of path.differentiatingPlans) {
        expect(
          SERVICE_PLAN_NAMES[planId],
          `Missing service plan name for ${planId}`,
        ).toBeDefined();
        if (path.usageKind === "e5_capabilities") {
          const group = path.capabilityGroups[planId];
          expect(
            group && RIGHT_SIZE_CAPABILITY_KEYS.includes(group),
            `Missing capability group for E5 plan ${planId} on ${path.fromSkuId}`,
          ).toBe(true);
        }
      }
      if (path.usageKind === "e5_capabilities") {
        expect(path.differentiatingPlans).toContain(
          RIGHT_SIZE_PLANS.CUSTOMER_KEY,
        );
      }
    }
  });

  it("ensures every target SKU is strictly cheaper than its source SKU in the catalog", () => {
    for (const path of DOWNGRADE_PATHS) {
      const fromCents = skuDefaultPriceCents(path.fromSkuId);
      const toCents = skuDefaultPriceCents(path.toSkuId);
      expect(fromCents).toBeGreaterThan(0);
      expect(toCents).toBeGreaterThan(0);
      expect(toCents).toBeLessThan(fromCents);
    }
  });

  it("contains no cycles and covers every v1 downgrade pair", () => {
    const edges = new Map<string, string[]>();
    for (const p of DOWNGRADE_PATHS) {
      edges.set(p.fromSkuId, [...(edges.get(p.fromSkuId) ?? []), p.toSkuId]);
    }
    const visiting = new Set<string>();
    const visited = new Set<string>();
    const hasCycle = (node: string): boolean => {
      if (visiting.has(node)) return true;
      if (visited.has(node)) return false;
      visiting.add(node);
      for (const next of edges.get(node) ?? []) {
        if (hasCycle(next)) return true;
      }
      visiting.delete(node);
      visited.add(node);
      return false;
    };
    for (const node of edges.keys()) {
      expect(hasCycle(node)).toBe(false);
    }

    const pairs = DOWNGRADE_PATHS.map((p) => `${p.fromSkuId}->${p.toSkuId}`);
    expect(pairs).toEqual(
      expect.arrayContaining([
        `${M365_E5}->${M365_E3}`,
        `${M365_E5_NO_TEAMS}->${M365_E3_NO_TEAMS}`,
        `${M365_E5_EEA}->${M365_E3_EEA}`,
        `${O365_E5}->${O365_E3}`,
        `${O365_E3}->${O365_E1}`,
        `${BUS_STANDARD}->${BUS_BASIC}`,
        `${BUS_PREMIUM}->${BUS_STANDARD}`,
      ]),
    );
  });

  it("maps all 16 E5 productivity plans to e5_productivity across every E5 path", () => {
    const productivityPlans = [
      "3fb82609-8c27-4f7b-bd51-30634711ee67", // BPOS_S_TODO_3
      "afa73018-811e-46e9-988f-f75d2b1b8430", // CDS_O365_P3
      "28b0fa46-c39a-4188-89e2-58e979a6b014", // DYN365_CDS_O365_P3
      "531ee2f8-b1cb-453b-9c21-d2180d014ca5", // EXCEL_PREMIUM
      "34c0d7a0-a70f-4668-9238-47f9fc208882", // EXCHANGE_ANALYTICS
      "07699545-9485-468e-95b6-2fca3738be01", // FLOW_O365_P3
      "e212cbc7-0961-4c40-9825-01117710dcb1", // FORMS_PLAN_E5
      "a6520331-d7d4-4276-95f5-15c0933bc757", // GRAPH_CONNECTORS_SEARCH_INDEX
      "0898bdbb-73b0-471a-81e5-20f1fe4dd66e", // KAIZALA_STANDALONE
      "29c62f1c-8ffc-4304-9cb9-398a6aa1852b", // MICROSOFT_TEAMS_EVENTS
      "13b6da2c-0d84-450e-9f69-a33e221387ca", // PEOPLE_SKILLS_FOUNDATION
      "ded3d325-1bdc-453e-8432-5bac26d7a014", // POWER_VIRTUAL_AGENTS_O365_P3
      "9c0dab89-a30c-4117-86e7-97bda240acd2", // POWERAPPS_O365_P3
      "b21a6b06-1988-436e-a07b-51ec6d9f52ad", // PROJECT_O365_P3
      "6c6042f5-6f01-4d67-b8c1-eb99d36eed3e", // STREAM_O365_E5
      "4a51bca5-1eff-43f5-878c-177680f191af", // WHITEBOARD_PLAN3
    ] as const;

    const e5Paths = DOWNGRADE_PATHS.filter(
      (p) => p.usageKind === "e5_capabilities",
    );
    expect(e5Paths.length).toBeGreaterThanOrEqual(4);

    for (const planId of productivityPlans) {
      const matchingPaths = e5Paths.filter((p) =>
        p.differentiatingPlans.includes(planId),
      );
      expect(
        matchingPaths.length,
        `Expected ${planId} in at least one E5 downgrade path`,
      ).toBeGreaterThan(0);
      for (const path of matchingPaths) {
        expect(
          path.capabilityGroups[planId],
          `Expected ${planId} on ${path.fromSkuId} to map to e5_productivity`,
        ).toBe("e5_productivity");
      }
    }

    const productivitySet = new Set<string>(productivityPlans);
    for (const path of e5Paths) {
      for (const [planId, group] of Object.entries(path.capabilityGroups)) {
        if (productivitySet.has(planId)) {
          expect(group).not.toBe("advanced_security");
        }
      }
    }
  });
});

describe("analyzeWaste right_size rule", () => {
  it("emits proven M365 E5 -> E3 when all differentiating plans are disabled", () => {
    const out = analyzeWaste(
      baseInput({
        users: [
          makeUser({
            licenses: [
              {
                skuId: M365_E5,
                assignedByGroup: null,
                disabledPlans: E5_ALL_DISABLED,
                state: "Active",
              },
            ],
          }),
        ],
      }),
    );
    const rs = out.filter((f) => f.rule === "right_size");
    expect(rs).toHaveLength(1);
    expect(rs[0]).toMatchObject({
      rule: "right_size",
      dedupeKey: `right_size|u1|${M365_E5}`,
      skuId: M365_E5,
      graphUserId: "u1",
      monthlyImpactCents: 2100,
      detail: {
        tier: "proven",
        fromSkuId: M365_E5,
        toSkuId: M365_E3,
        fromPriceCents: 5700,
        toPriceCents: 3600,
        fromPriceSource: "custom",
        toPriceSource: "custom",
        estimate: false,
        targetIdleSeats: 3,
      },
    });
  });

  it("supports no-Teams and EEA M365 E5 -> E3 variants", () => {
    const out = analyzeWaste(
      baseInput({
        prices: {
          [M365_E5_NO_TEAMS]: 5475,
          [M365_E3_NO_TEAMS]: 3375,
          [M365_E5_EEA]: 5475,
          [M365_E3_EEA]: 3375,
        },
        users: [
          makeUser({
            graphId: "u-nt",
            upn: "nt@northwind.example",
            licenses: [
              {
                skuId: M365_E5_NO_TEAMS,
                assignedByGroup: null,
                disabledPlans: E5_NO_TEAMS_ALL_DISABLED,
                state: "Active",
              },
            ],
          }),
          makeUser({
            graphId: "u-eea",
            upn: "eea@northwind.example",
            licenses: [
              {
                skuId: M365_E5_EEA,
                assignedByGroup: null,
                disabledPlans: E5_EEA_ALL_DISABLED,
                state: "Active",
              },
            ],
          }),
        ],
      }),
    );
    const rs = out.filter((f) => f.rule === "right_size");
    expect(rs).toHaveLength(2);
    expect(rs.map((f) => f.detail.toSkuId).sort()).toEqual(
      [M365_E3_NO_TEAMS, M365_E3_EEA].sort(),
    );
  });

  it("does not mark an E5 candidate as proven when Customer Key is still enabled", () => {
    const withoutCustomerKey = E5_ALL_DISABLED.filter(
      (id) => id !== RIGHT_SIZE_PLANS.CUSTOMER_KEY,
    );
    expect(withoutCustomerKey).toHaveLength(E5_ALL_DISABLED.length - 1);

    const out = analyzeWaste(
      baseInput({
        users: [
          makeUser({
            licenses: [
              {
                skuId: M365_E5,
                assignedByGroup: null,
                disabledPlans: withoutCustomerKey,
                state: "Active",
              },
            ],
          }),
        ],
      }),
    );
    expect(out.filter((f) => f.rule === "right_size")).toHaveLength(0);

    // With advanced_compliance statement covering Customer Key, it qualifies as usage (not proven).
    const withStatement = analyzeWaste(
      baseInput({
        rightSizeUnusedFeatures: ["advanced_compliance"],
        users: [
          makeUser({
            licenses: [
              {
                skuId: M365_E5,
                assignedByGroup: null,
                disabledPlans: withoutCustomerKey,
                state: "Active",
              },
            ],
          }),
        ],
      }),
    );
    const rs = withStatement.filter((f) => f.rule === "right_size");
    expect(rs).toHaveLength(1);
    expect(rs[0]!.detail.tier).toBe("usage");
    expect(rs[0]!.detail.lostCapabilities).toContain("Microsoft Customer Key");
  });

  it("emits Business Premium -> Standard only on proven tier with caution text", () => {
    const provenOut = analyzeWaste(
      baseInput({
        users: [
          makeUser({
            licenses: [
              {
                skuId: BUS_PREMIUM,
                assignedByGroup: null,
                disabledPlans: BP_DIFF_DISABLED,
                state: "Active",
              },
            ],
          }),
        ],
      }),
    );
    const rs = provenOut.filter((f) => f.rule === "right_size");
    expect(rs).toHaveLength(1);
    expect(rs[0]!.monthlyImpactCents).toBe(950);
    expect(rs[0]!.detail.tier).toBe("proven");
    expect(rs[0]!.detail.caution).toBe(BUSINESS_PREMIUM_CAUTION);

    // Even with web-only profile and full unused-feature statement, BP never emits on usage tier.
    const usageOut = analyzeWaste(
      baseInput({
        rightSizeUnusedFeatures: [
          "teams_phone",
          "power_bi_pro",
          "advanced_security",
          "advanced_compliance",
          "e5_productivity",
        ],
        users: [
          makeUser({
            licenses: [
              {
                skuId: BUS_PREMIUM,
                assignedByGroup: null,
                disabledPlans: [],
                state: "Active",
              },
            ],
            usageProfile: WEB_ONLY_PROFILE,
          }),
        ],
      }),
    );
    expect(usageOut.filter((f) => f.rule === "right_size")).toHaveLength(0);
  });

  it("emits usage-tier desktop_apps for O365 E3 -> E1 and Bus Standard -> Basic when all signals qualify", () => {
    const out = analyzeWaste(
      baseInput({
        prices: {
          [O365_E3]: 2300,
          [BUS_STANDARD]: 1250,
          // Leave O365_E1 and BUS_BASIC unowned to verify catalog fallback pricing
        },
        users: [
          makeUser({
            graphId: "u-o365",
            upn: "o365@northwind.example",
            licenses: [
              {
                skuId: O365_E3,
                assignedByGroup: null,
                disabledPlans: [],
                state: "Active",
              },
            ],
            usageProfile: WEB_ONLY_PROFILE,
          }),
          makeUser({
            graphId: "u-bus",
            upn: "bus@northwind.example",
            licenses: [
              {
                skuId: BUS_STANDARD,
                assignedByGroup: null,
                disabledPlans: [],
                state: "Active",
              },
            ],
            usageProfile: WEB_ONLY_PROFILE,
          }),
        ],
      }),
    );
    const rs = out.filter((f) => f.rule === "right_size");
    expect(rs).toHaveLength(2);
    const o365 = rs.find((f) => f.graphUserId === "u-o365")!;
    expect(o365.detail).toMatchObject({
      tier: "usage",
      toSkuId: O365_E1,
      toPriceSource: "catalog",
      estimate: true,
    });
    expect(o365.monthlyImpactCents).toBe(2300 - skuDefaultPriceCents(O365_E1));
  });

  it("allows desktop_apps usage tier when recipientType is unreported and records an evidence line", () => {
    const out = analyzeWaste(
      baseInput({
        users: [
          makeUser({
            licenses: [
              {
                skuId: O365_E3,
                assignedByGroup: null,
                disabledPlans: [],
                state: "Active",
              },
            ],
            usageProfile: {
              ...WEB_ONLY_PROFILE,
              recipientType: "unreported",
            },
          }),
        ],
      }),
    );
    const rs = out.filter((f) => f.rule === "right_size");
    expect(rs).toHaveLength(1);
    expect(rs[0]!.detail.tier).toBe("usage");
    expect(rs[0]!.detail.evidence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          text: "Mailbox type not reported by Microsoft.",
        }),
      ]),
    );
  });

  it("fails safe on every desktop_apps guard condition", () => {
    const cases: { name: string; user: Partial<WasteUser> }[] = [
      { name: "missing usageProfile", user: { usageProfile: null } },
      {
        name: "has desktop activation",
        user: {
          usageProfile: { ...WEB_ONLY_PROFILE, desktopActivations: 1 },
        },
      },
      {
        name: "null desktopActivations",
        user: {
          usageProfile: { ...WEB_ONLY_PROFILE, desktopActivations: null },
        },
      },
      {
        name: "desktopAppUse true",
        user: { usageProfile: { ...WEB_ONLY_PROFILE, desktopAppUse: true } },
      },
      {
        name: "desktopAppUse null",
        user: { usageProfile: { ...WEB_ONLY_PROFILE, desktopAppUse: null } },
      },
      {
        name: "mailbox >= 45 GiB",
        user: {
          usageProfile: {
            ...WEB_ONLY_PROFILE,
            mailboxBytes: MAILBOX_HEADROOM_BYTES,
          },
        },
      },
      {
        name: "mailboxBytes null",
        user: { usageProfile: { ...WEB_ONLY_PROFILE, mailboxBytes: null } },
      },
      {
        name: "hasArchive true",
        user: { usageProfile: { ...WEB_ONLY_PROFILE, hasArchive: true } },
      },
      {
        name: "hasArchive null",
        user: { usageProfile: { ...WEB_ONLY_PROFILE, hasArchive: null } },
      },
      {
        name: "Shared mailbox",
        user: {
          usageProfile: { ...WEB_ONLY_PROFILE, recipientType: "Shared" },
        },
      },
      {
        name: "missing recipientType",
        user: { usageProfile: { ...WEB_ONLY_PROFILE, recipientType: null } },
      },
      {
        name: "account younger than 90 days",
        user: { createdDateTime: daysAgo(45), usageProfile: WEB_ONLY_PROFILE },
      },
      {
        name: "missing createdDateTime",
        user: { createdDateTime: null, usageProfile: WEB_ONLY_PROFILE },
      },
    ];

    for (const c of cases) {
      const out = analyzeWaste(
        baseInput({
          users: [
            makeUser({
              licenses: [
                {
                  skuId: O365_E3,
                  assignedByGroup: null,
                  disabledPlans: [],
                  state: "Active",
                },
              ],
              ...c.user,
            }),
          ],
        }),
      );
      expect(
        out.filter((f) => f.rule === "right_size"),
        `Expected no finding for ${c.name}`,
      ).toHaveLength(0);
    }
  });

  it("emits usage-tier e5_capabilities when statement + disabled plans cover all differentiating plans", () => {
    const out = analyzeWaste(
      baseInput({
        rightSizeUnusedFeatures: [
          "advanced_security",
          "advanced_compliance",
          "e5_productivity",
        ],
        users: [
          makeUser({
            licenses: [
              {
                skuId: M365_E5,
                assignedByGroup: null,
                disabledPlans: [
                  RIGHT_SIZE_PLANS.MCOEV,
                  RIGHT_SIZE_PLANS.MCOMEETADV,
                  RIGHT_SIZE_PLANS.BI_AZURE_P2,
                ],
                state: "Active",
              },
            ],
          }),
        ],
      }),
    );
    const rs = out.filter((f) => f.rule === "right_size");
    expect(rs).toHaveLength(1);
    expect(rs[0]!.detail.tier).toBe("usage");
    expect(rs[0]!.monthlyImpactCents).toBe(2100);

    // Without one required group -> no finding
    const incomplete = analyzeWaste(
      baseInput({
        rightSizeUnusedFeatures: ["advanced_security"],
        users: [
          makeUser({
            licenses: [
              {
                skuId: M365_E5,
                assignedByGroup: null,
                disabledPlans: [
                  RIGHT_SIZE_PLANS.MCOEV,
                  RIGHT_SIZE_PLANS.MCOMEETADV,
                  RIGHT_SIZE_PLANS.BI_AZURE_P2,
                ],
                state: "Active",
              },
            ],
          }),
        ],
      }),
    );
    expect(incomplete.filter((f) => f.rule === "right_size")).toHaveLength(0);
  });

  it("requires e5_productivity in the statement when E5 productivity plans remain enabled", () => {
    const withoutProductivity = analyzeWaste(
      baseInput({
        rightSizeUnusedFeatures: [
          "advanced_security",
          "advanced_compliance",
          "teams_phone",
          "power_bi_pro",
        ],
        users: [
          makeUser({
            licenses: [
              {
                skuId: M365_E5,
                assignedByGroup: null,
                disabledPlans: [],
                state: "Active",
              },
            ],
          }),
        ],
      }),
    );
    expect(
      withoutProductivity.filter((f) => f.rule === "right_size"),
    ).toHaveLength(0);

    const withProductivity = analyzeWaste(
      baseInput({
        rightSizeUnusedFeatures: [
          "advanced_security",
          "advanced_compliance",
          "teams_phone",
          "power_bi_pro",
          "e5_productivity",
        ],
        users: [
          makeUser({
            licenses: [
              {
                skuId: M365_E5,
                assignedByGroup: null,
                disabledPlans: [],
                state: "Active",
              },
            ],
          }),
        ],
      }),
    );
    const rs = withProductivity.filter((f) => f.rule === "right_size");
    expect(rs).toHaveLength(1);
    expect(rs[0]!.detail.tier).toBe("usage");
    const evidence = rs[0]!.detail.evidence as
      readonly { kind: string; text: string }[] | undefined;
    expect(
      evidence?.find((e) => e.kind === "tenant_statement")?.text,
    ).toContain("E5 productivity extras");
  });

  it("skips right_size for users with overlapping_licenses, inactive, disabled, guest, or excluded users", () => {
    const out = analyzeWaste(
      baseInput({
        exclusions: ["excluded@northwind.example"],
        users: [
          // Overlapping M365 E5 + Exchange Online P1 -> overlapping_licenses wins, no right_size
          makeUser({
            graphId: "u-overlap",
            upn: "overlap@northwind.example",
            licenses: [
              {
                skuId: M365_E5,
                assignedByGroup: null,
                disabledPlans: E5_ALL_DISABLED,
                state: "Active",
              },
              {
                skuId: EXCHANGE_P1,
                assignedByGroup: null,
                disabledPlans: [],
                state: "Active",
              },
            ],
          }),
          // Inactive > 90d
          makeUser({
            graphId: "u-inactive",
            upn: "inactive@northwind.example",
            lastActivity: daysAgo(120),
            licenses: [
              {
                skuId: M365_E5,
                assignedByGroup: null,
                disabledPlans: E5_ALL_DISABLED,
                state: "Active",
              },
            ],
          }),
          // Disabled account
          makeUser({
            graphId: "u-disabled",
            upn: "disabled@northwind.example",
            accountEnabled: false,
            licenses: [
              {
                skuId: M365_E5,
                assignedByGroup: null,
                disabledPlans: E5_ALL_DISABLED,
                state: "Active",
              },
            ],
          }),
          // Guest
          makeUser({
            graphId: "u-guest",
            upn: "guest@northwind.example",
            userType: "Guest",
            licenses: [
              {
                skuId: M365_E5,
                assignedByGroup: null,
                disabledPlans: E5_ALL_DISABLED,
                state: "Active",
              },
            ],
          }),
          // Excluded
          makeUser({
            graphId: "u-excluded",
            upn: "excluded@northwind.example",
            licenses: [
              {
                skuId: M365_E5,
                assignedByGroup: null,
                disabledPlans: E5_ALL_DISABLED,
                state: "Active",
              },
            ],
          }),
        ],
      }),
    );
    expect(out.filter((f) => f.rule === "right_size")).toHaveLength(0);
    expect(
      out.some(
        (f) =>
          f.rule === "overlapping_licenses" && f.graphUserId === "u-overlap",
      ),
    ).toBe(true);
  });

  it("handles unpriced source SKUs and skips negative or zero price deltas", () => {
    const unpriced = analyzeWaste(
      baseInput({
        prices: { [M365_E5]: 0, [M365_E3]: 3600 },
        priceSources: { [M365_E5]: "default", [M365_E3]: "custom" },
        users: [
          makeUser({
            licenses: [
              {
                skuId: M365_E5,
                assignedByGroup: null,
                disabledPlans: E5_ALL_DISABLED,
                state: "Active",
              },
            ],
          }),
        ],
      }),
    );
    const rs = unpriced.filter((f) => f.rule === "right_size");
    expect(rs).toHaveLength(1);
    expect(rs[0]!.monthlyImpactCents).toBe(0);
    expect(rs[0]!.detail.priceMissing).toBe(true);

    const negativeDelta = analyzeWaste(
      baseInput({
        prices: { [M365_E5]: 3000, [M365_E3]: 3600 },
        users: [
          makeUser({
            licenses: [
              {
                skuId: M365_E5,
                assignedByGroup: null,
                disabledPlans: E5_ALL_DISABLED,
                state: "Active",
              },
            ],
          }),
        ],
      }),
    );
    expect(negativeDelta.filter((f) => f.rule === "right_size")).toHaveLength(
      0,
    );
  });

  it("skips a custom zero-priced source even when the target is priced", () => {
    const out = analyzeWaste(
      baseInput({
        prices: { [M365_E5]: 0, [M365_E3]: 3600 },
        users: [
          makeUser({
            licenses: [
              {
                skuId: M365_E5,
                assignedByGroup: null,
                disabledPlans: E5_ALL_DISABLED,
                state: "Active",
              },
            ],
          }),
        ],
      }),
    );
    expect(out.filter((f) => f.rule === "right_size")).toHaveLength(0);
  });

  it("caps five qualifying E5 assignments at one paid seat, prioritizing proven and then stable user order", () => {
    const input = baseInput({
      rightSizeUnusedFeatures: [...RIGHT_SIZE_CAPABILITY_KEYS],
      skus: [
        {
          skuId: M365_E5,
          skuPartNumber: "SPE_E5",
          prepaidEnabled: 5,
          trialUnits: 4,
          consumedUnits: 5,
        },
      ],
      users: ["a", "e", "d", "c", "b"].map((graphId) =>
        makeUser({
          graphId,
          licenses: [
            {
              skuId: M365_E5,
              assignedByGroup: null,
              disabledPlans: graphId === "a" ? [] : E5_ALL_DISABLED,
              state: "Active",
            },
          ],
        }),
      ),
    });
    const fullyPaid = analyzeWaste({
      ...input,
      skus: [{ ...input.skus[0]!, trialUnits: 0 }],
    });
    expect(fullyPaid.filter((f) => f.rule === "right_size")).toHaveLength(5);
    const rows = analyzeWaste(input).filter((f) => f.rule === "right_size");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      graphUserId: "b",
      monthlyImpactCents: 2100,
      detail: { tier: "proven" },
    });
  });

  it("shares the paid-seat cap between live and carried recommendations", () => {
    const dedupeKey = `right_size|a|${BUS_STANDARD}`;
    const out = analyzeWaste(
      baseInput({
        skus: [
          {
            skuId: BUS_STANDARD,
            skuPartNumber: "O365_BUSINESS_PREMIUM",
            prepaidEnabled: 2,
            trialUnits: 1,
            consumedUnits: 2,
          },
        ],
        rightSizeReportAvailability: {
          activations: true,
          appUsage: false,
          mailbox: true,
        },
        previousRightSize: new Map([
          [
            dedupeKey,
            {
              dedupeKey,
              rule: "right_size",
              skuId: BUS_STANDARD,
              graphUserId: "a",
              title: "Right-size a paid seat",
              monthlyImpactCents: 650,
              detail: { tier: "usage", toSkuId: BUS_BASIC },
            },
          ],
        ]),
        users: ["a", "b"].map((graphId) =>
          makeUser({
            graphId,
            usageProfile: WEB_ONLY_PROFILE,
            licenses: [
              {
                skuId: BUS_STANDARD,
                assignedByGroup: null,
                disabledPlans: graphId === "a" ? [] : plansFor(BUS_STANDARD),
                state: "Active",
              },
            ],
          }),
        ),
      }),
    );
    expect(out.filter((f) => f.rule === "right_size")).toMatchObject([
      { graphUserId: "b", monthlyImpactCents: 650, detail: { tier: "proven" } },
    ]);
  });

  it("never uses a retained mailbox for a proven E3 downgrade", () => {
    const input = baseInput({
      rightSizeReportAvailability: {
        activations: false,
        appUsage: false,
        mailbox: true,
      },
      users: [
        makeUser({
          licenses: [
            {
              skuId: O365_E3,
              assignedByGroup: null,
              disabledPlans: plansFor(O365_E3),
              state: "Active",
            },
          ],
          usageProfile: WEB_ONLY_PROFILE,
        }),
      ],
    });
    expect(
      analyzeWaste(input).find((f) => f.rule === "right_size")?.detail.tier,
    ).toBe("proven");
    input.rightSizeReportAvailability!.mailbox = false;
    expect(analyzeWaste(input).some((f) => f.rule === "right_size")).toBe(
      false,
    );
  });

  it("carries forward previous usage-tier desktop_apps findings on report outage with refreshed prices", () => {
    const dedupeKey = `right_size|u1|${O365_E3}`;
    const prev = new Map([
      [
        dedupeKey,
        {
          dedupeKey,
          rule: "right_size" as const,
          skuId: O365_E3,
          graphUserId: "u1",
          title: "Right-size Alex Rivera: Office 365 E3 to Office 365 E1",
          monthlyImpactCents: 1300,
          detail: {
            tier: "usage",
            fromSkuId: O365_E3,
            toSkuId: O365_E1,
            evidence: [{ label: "Desktop activations", value: "0" }],
            lostCapabilities: ["Microsoft 365 Apps for enterprise"],
          },
        },
      ],
    ]);
    const out = analyzeWaste(
      baseInput({
        prices: { [O365_E3]: 2500, [O365_E1]: 900 },
        rightSizeReportAvailability: {
          activations: false,
          appUsage: false,
          mailbox: false,
        },
        previousRightSize: prev,
        users: [
          makeUser({
            licenses: [
              {
                skuId: O365_E3,
                assignedByGroup: null,
                disabledPlans: [],
                state: "Active",
              },
            ],
            usageProfile: null,
          }),
        ],
      }),
    );
    const rs = out.filter((f) => f.rule === "right_size");
    expect(rs).toHaveLength(1);
    expect(rs[0]!.monthlyImpactCents).toBe(1600);
    expect(rs[0]!.detail.tier).toBe("usage");
    expect(rs[0]!.detail.carriedForward).toBe(true);
  });

  it("requires a fresh compatible mailbox for proven O365 E3 -> E1, but not for Business Standard -> Basic", () => {
    const o365E3Plans = plansFor(O365_E3);
    const busStdPlans = plansFor(BUS_STANDARD);

    // O365 E3 -> E1 with 80 GB mailbox is NOT proven even if all plans are disabled.
    const bigMailbox = analyzeWaste(
      baseInput({
        users: [
          makeUser({
            licenses: [
              {
                skuId: O365_E3,
                assignedByGroup: null,
                disabledPlans: o365E3Plans,
                state: "Active",
              },
            ],
            usageProfile: {
              ...WEB_ONLY_PROFILE,
              mailboxBytes: 80 * 1024 * 1024 * 1024,
            },
          }),
        ],
      }),
    );
    expect(bigMailbox.filter((f) => f.rule === "right_size")).toHaveLength(0);

    // O365 E3 -> E1 with unknown mailbox is NOT proven.
    const unknownMailbox = analyzeWaste(
      baseInput({
        users: [
          makeUser({
            licenses: [
              {
                skuId: O365_E3,
                assignedByGroup: null,
                disabledPlans: o365E3Plans,
                state: "Active",
              },
            ],
            usageProfile: null,
          }),
        ],
      }),
    );
    expect(unknownMailbox.filter((f) => f.rule === "right_size")).toHaveLength(
      0,
    );

    // O365 E3 -> E1 with archive enabled is NOT proven.
    const archived = analyzeWaste(
      baseInput({
        users: [
          makeUser({
            licenses: [
              {
                skuId: O365_E3,
                assignedByGroup: null,
                disabledPlans: o365E3Plans,
                state: "Active",
              },
            ],
            usageProfile: { ...WEB_ONLY_PROFILE, hasArchive: true },
          }),
        ],
      }),
    );
    expect(archived.filter((f) => f.rule === "right_size")).toHaveLength(0);

    // O365 E3 -> E1 with fresh compatible mailbox (< 45 GB, no archive) IS proven.
    const compatible = analyzeWaste(
      baseInput({
        users: [
          makeUser({
            licenses: [
              {
                skuId: O365_E3,
                assignedByGroup: null,
                disabledPlans: o365E3Plans,
                state: "Active",
              },
            ],
            usageProfile: {
              ...WEB_ONLY_PROFILE,
              desktopActivations: 2,
              desktopAppUse: true,
            },
          }),
        ],
      }),
    );
    const rsCompat = compatible.filter((f) => f.rule === "right_size");
    expect(rsCompat).toHaveLength(1);
    expect(rsCompat[0]!.detail.tier).toBe("proven");

    // Business Standard -> Business Basic has the same 50 GB mailbox limit: proven without mailbox data.
    const busStd = analyzeWaste(
      baseInput({
        users: [
          makeUser({
            licenses: [
              {
                skuId: BUS_STANDARD,
                assignedByGroup: null,
                disabledPlans: busStdPlans,
                state: "Active",
              },
            ],
            usageProfile: null,
          }),
        ],
      }),
    );
    const rsBus = busStd.filter((f) => f.rule === "right_size");
    expect(rsBus).toHaveLength(1);
    expect(rsBus[0]!.detail.tier).toBe("proven");
  });

  it("rejects stale usage profiles older than 14 days for fresh findings, and shows observation date on carry-forward", () => {
    const staleDate = "2026-11-10"; // 24 days before NOW (2026-12-04)
    const freshDate = "2026-12-03";
    const stale = analyzeWaste(
      baseInput({
        users: [
          makeUser({
            licenses: [
              {
                skuId: O365_E3,
                assignedByGroup: null,
                disabledPlans: [],
                state: "Active",
              },
            ],
            usageProfile: {
              ...WEB_ONLY_PROFILE,
              observedAt: freshDate,
              activationsObservedAt: freshDate,
              appUsageObservedAt: staleDate,
              mailboxObservedAt: freshDate,
            },
          }),
        ],
      }),
    );
    expect(stale.filter((f) => f.rule === "right_size")).toHaveLength(0);

    // During an app-usage outage, carry-forward keeps original evidence and stamps "Usage data from <date>".
    const dedupeKey = `right_size|u1|${O365_E3}`;
    const prev = new Map([
      [
        dedupeKey,
        {
          dedupeKey,
          rule: "right_size" as const,
          skuId: O365_E3,
          graphUserId: "u1",
          title: "Right-size Alex Rivera: Office 365 E3 to Office 365 E1",
          monthlyImpactCents: 1300,
          detail: {
            tier: "usage",
            usageKind: "desktop_apps",
            fromSkuId: O365_E3,
            toSkuId: O365_E1,
            evidenceObservedAt: staleDate,
            evidence: [
              { kind: "activations", text: "0 desktop activations." },
              {
                kind: "carried_forward",
                text: `Usage data from ${staleDate}`,
              },
            ],
            lostCapabilities: ["Microsoft 365 Apps for enterprise"],
          },
        },
      ],
    ]);
    const carried = analyzeWaste(
      baseInput({
        rightSizeReportAvailability: {
          activations: true,
          appUsage: false,
          mailbox: true,
        },
        previousRightSize: prev,
        users: [
          makeUser({
            licenses: [
              {
                skuId: O365_E3,
                assignedByGroup: null,
                disabledPlans: [],
                state: "Active",
              },
            ],
            usageProfile: {
              ...WEB_ONLY_PROFILE,
              observedAt: freshDate,
              activationsObservedAt: freshDate,
              appUsageObservedAt: staleDate,
              mailboxObservedAt: freshDate,
            },
          }),
        ],
      }),
    );
    const rs = carried.filter((f) => f.rule === "right_size");
    expect(rs).toHaveLength(1);
    expect(rs[0]!.detail.carriedForward).toBe(true);
    expect(rs[0]!.detail.evidence).toEqual([
      { kind: "activations", text: "0 desktop activations." },
      { kind: "carried_forward", text: `Usage data from ${staleDate}` },
    ]);
  });

  it("skips right-sizing on trial-only SKUs for both live and carry-forward paths", () => {
    const trialSku = {
      skuId: M365_E5,
      skuPartNumber: "SPE_E5",
      prepaidEnabled: 5,
      trialUnits: 5,
      consumedUnits: 2,
    };
    const liveOut = analyzeWaste(
      baseInput({
        skus: [trialSku],
        users: [
          makeUser({
            licenses: [
              {
                skuId: M365_E5,
                assignedByGroup: null,
                disabledPlans: E5_ALL_DISABLED,
                state: "Active",
              },
            ],
          }),
        ],
      }),
    );
    expect(liveOut.filter((f) => f.rule === "right_size")).toHaveLength(0);

    const trialE3Sku = {
      skuId: O365_E3,
      skuPartNumber: "ENTERPRISEPACK",
      prepaidEnabled: 5,
      trialUnits: 5,
      consumedUnits: 1,
    };
    const dedupeKey = `right_size|u1|${O365_E3}`;
    const prev = new Map([
      [
        dedupeKey,
        {
          dedupeKey,
          rule: "right_size" as const,
          skuId: O365_E3,
          graphUserId: "u1",
          title: "Right-size Alex Rivera: Office 365 E3 to Office 365 E1",
          monthlyImpactCents: 1300,
          detail: {
            tier: "usage",
            usageKind: "desktop_apps",
            fromSkuId: O365_E3,
            toSkuId: O365_E1,
            evidence: [{ kind: "activations", text: "0 desktop activations." }],
          },
        },
      ],
    ]);
    const carriedOut = analyzeWaste(
      baseInput({
        skus: [trialE3Sku],
        rightSizeReportAvailability: {
          activations: false,
          appUsage: false,
          mailbox: false,
        },
        previousRightSize: prev,
        users: [
          makeUser({
            licenses: [
              {
                skuId: O365_E3,
                assignedByGroup: null,
                disabledPlans: [],
                state: "Active",
              },
            ],
            usageProfile: null,
          }),
        ],
      }),
    );
    expect(carriedOut.filter((f) => f.rule === "right_size")).toHaveLength(0);
  });

  it("refuses carry-forward when any successful report this run rules the user out", () => {
    const dedupeKey = `right_size|u1|${O365_E3}`;
    const prev = new Map([
      [
        dedupeKey,
        {
          dedupeKey,
          rule: "right_size" as const,
          skuId: O365_E3,
          graphUserId: "u1",
          title: "Right-size Alex Rivera: Office 365 E3 to Office 365 E1",
          monthlyImpactCents: 1300,
          detail: {
            tier: "usage",
            usageKind: "desktop_apps",
            fromSkuId: O365_E3,
            toSkuId: O365_E1,
            evidenceObservedAt: "2026-12-01",
            evidence: [{ kind: "activations", text: "0 desktop activations." }],
          },
        },
      ],
    ]);

    const blockers: {
      name: string;
      avail: { activations: boolean; appUsage: boolean; mailbox: boolean };
      profile: UsageProfile;
    }[] = [
      {
        name: "mailbox grew to 80 GB while appUsage failed",
        avail: { activations: true, appUsage: false, mailbox: true },
        profile: {
          ...WEB_ONLY_PROFILE,
          mailboxBytes: 80 * 1024 * 1024 * 1024,
        },
      },
      {
        name: "archive enabled while appUsage failed",
        avail: { activations: true, appUsage: false, mailbox: true },
        profile: { ...WEB_ONLY_PROFILE, hasArchive: true },
      },
      {
        name: "shared mailbox while appUsage failed",
        avail: { activations: true, appUsage: false, mailbox: true },
        profile: { ...WEB_ONLY_PROFILE, recipientType: "Shared" },
      },
      {
        name: "desktop activation appeared while mailbox failed",
        avail: { activations: true, appUsage: true, mailbox: false },
        profile: { ...WEB_ONLY_PROFILE, desktopActivations: 1 },
      },
      {
        name: "desktop app use appeared while mailbox failed",
        avail: { activations: true, appUsage: true, mailbox: false },
        profile: { ...WEB_ONLY_PROFILE, desktopAppUse: true },
      },
    ];

    for (const b of blockers) {
      const out = analyzeWaste(
        baseInput({
          rightSizeReportAvailability: b.avail,
          previousRightSize: prev,
          users: [
            makeUser({
              licenses: [
                {
                  skuId: O365_E3,
                  assignedByGroup: null,
                  disabledPlans: [],
                  state: "Active",
                },
              ],
              usageProfile: b.profile,
            }),
          ],
        }),
      );
      expect(
        out.filter((f) => f.rule === "right_size"),
        `Should not carry when ${b.name}`,
      ).toHaveLength(0);
    }
  });

  it("updates the Rule 8 service_plans_disabled hint when right-sizing findings exist for the SKU", () => {
    const out = analyzeWaste(
      baseInput({
        users: [
          makeUser({
            licenses: [
              {
                skuId: M365_E5,
                assignedByGroup: null,
                disabledPlans: E5_ALL_DISABLED,
                state: "Active",
              },
            ],
          }),
        ],
      }),
    );
    const r8 = out.find((f) => f.rule === "service_plans_disabled");
    expect(r8).toBeDefined();
    expect(String(r8!.detail.hint)).toContain("Right-size findings");
  });

  it("carries a prior usage-tier desktop_apps finding through an activity-only outage without creating new ones", () => {
    const dedupeKey = `right_size|u1|${O365_E3}`;
    const prev = new Map([
      [
        dedupeKey,
        {
          dedupeKey,
          rule: "right_size" as const,
          skuId: O365_E3,
          graphUserId: "u1",
          title: "Right-size Alex Rivera: Office 365 E3 to Office 365 E1",
          monthlyImpactCents: 1300,
          detail: {
            tier: "usage",
            usageKind: "desktop_apps",
            fromSkuId: O365_E3,
            toSkuId: O365_E1,
            evidenceObservedAt: "2026-12-02",
            evidence: [{ kind: "activations", text: "0 desktop activations." }],
          },
        },
      ],
    ]);

    const e3License = {
      skuId: O365_E3,
      assignedByGroup: null,
      disabledPlans: [],
      state: "Active" as const,
    };
    const out = analyzeWaste(
      baseInput({
        activitySignal: "unknown",
        rightSizeReportAvailability: {
          activations: true,
          appUsage: true,
          mailbox: true,
        },
        previousRightSize: prev,
        users: [
          makeUser({
            graphId: "u1",
            lastActivity: null,
            licenses: [e3License],
            usageProfile: WEB_ONLY_PROFILE,
          }),
          // No prior finding for u2: activity-only outage must not create one.
          makeUser({
            graphId: "u2",
            upn: "new.user@northwind.example",
            lastActivity: null,
            licenses: [e3License],
            usageProfile: WEB_ONLY_PROFILE,
          }),
        ],
      }),
    );
    const rs = out.filter((f) => f.rule === "right_size");
    expect(rs).toHaveLength(1);
    expect(rs[0]!.graphUserId).toBe("u1");
    expect(rs[0]!.detail.carriedForward).toBe(true);

    // Fresh contrary evidence on a desktop report still blocks carry during an activity-only outage.
    const blocked = analyzeWaste(
      baseInput({
        activitySignal: "unknown",
        rightSizeReportAvailability: {
          activations: true,
          appUsage: true,
          mailbox: true,
        },
        previousRightSize: prev,
        users: [
          makeUser({
            graphId: "u1",
            lastActivity: null,
            licenses: [e3License],
            usageProfile: { ...WEB_ONLY_PROFILE, desktopAppUse: true },
          }),
        ],
      }),
    );
    expect(blocked.filter((f) => f.rule === "right_size")).toHaveLength(0);
  });

  it("allocates right-size slots from paid seats remaining after removal findings, without affecting fully paid SKUs", () => {
    const makeUsers = () => [
      ...["d1", "d2", "d3", "d4"].map((graphId) =>
        makeUser({
          graphId,
          upn: `${graphId}@northwind.example`,
          accountEnabled: false,
          licenses: [
            {
              skuId: M365_E5,
              assignedByGroup: null,
              disabledPlans: [],
              state: "Active",
            },
          ],
        }),
      ),
      makeUser({
        graphId: "active-e5",
        upn: "active-e5@northwind.example",
        licenses: [
          {
            skuId: M365_E5,
            assignedByGroup: null,
            disabledPlans: E5_ALL_DISABLED,
            state: "Active",
          },
        ],
      }),
    ];

    // 1 paid + 4 trial E5: 4 disabled users claim 4 seats (4,560 cents), leaving 0 paid seats for right_size.
    const mixed = analyzeWaste(
      baseInput({
        skus: [
          {
            skuId: M365_E5,
            skuPartNumber: "SPE_E5",
            prepaidEnabled: 5,
            trialUnits: 4,
            consumedUnits: 5,
          },
        ],
        users: makeUsers(),
      }),
    );
    expect(mixed.filter((f) => f.rule === "right_size")).toHaveLength(0);
    const mixedCredited = mixed
      .filter((f) => f.rule === "disabled_account_with_license")
      .reduce((sum, f) => sum + f.monthlyImpactCents, 0);
    expect(mixedCredited).toBe(4560);
    expect(mixedCredited).toBeLessThanOrEqual(5700);

    // Fully paid 5 E5 seats: 4 disabled users leave 1 paid seat, so the 5th user keeps the full 2,100-cent delta.
    const fullyPaid = analyzeWaste(
      baseInput({
        skus: [
          {
            skuId: M365_E5,
            skuPartNumber: "SPE_E5",
            prepaidEnabled: 5,
            trialUnits: 0,
            consumedUnits: 5,
          },
        ],
        users: makeUsers(),
      }),
    );
    const paidRightSize = fullyPaid.filter((f) => f.rule === "right_size");
    expect(paidRightSize).toHaveLength(1);
    expect(paidRightSize[0]!.graphUserId).toBe("active-e5");
    expect(paidRightSize[0]!.monthlyImpactCents).toBe(2100);
  });

  it("exposes every mapped service plan name for each capability group in RightSizeStatementForm data", () => {
    for (const group of RIGHT_SIZE_CAPABILITY_KEYS) {
      const expectedPlanIds = new Set<string>();
      for (const path of DOWNGRADE_PATHS) {
        for (const [planId, mappedGroup] of Object.entries(
          path.capabilityGroups,
        )) {
          if (mappedGroup === group) expectedPlanIds.add(planId);
        }
      }
      const exposed = RIGHT_SIZE_CAPABILITY_GROUP_PLANS[group];
      expect(new Set(exposed.map((p) => p.id))).toEqual(expectedPlanIds);
      for (const plan of exposed) {
        expect(plan.name).toBe(SERVICE_PLAN_NAMES[plan.id]);
      }
    }
    expect(RIGHT_SIZE_CAPABILITY_GROUP_PLANS.e5_productivity).toHaveLength(16);
    expect(
      RIGHT_SIZE_CAPABILITY_GROUP_PLANS.e5_productivity.map((p) => p.name),
    ).toContain(SERVICE_PLAN_NAMES["a6520331-d7d4-4276-95f5-15c0933bc757"]);
  });

  it("renders the covered plans list open for checked groups and closed for unchecked groups", () => {
    const detailsTagFor = (html: string, key: string): string => {
      const marker = `value="${key}"`;
      const at = html.indexOf(marker);
      expect(at).toBeGreaterThanOrEqual(0);
      const start = html.indexOf("<details", at);
      expect(start).toBeGreaterThan(at);
      return html.slice(start, html.indexOf(">", start) + 1);
    };

    const withOneChecked = renderToStaticMarkup(
      createElement(RightSizeStatementForm, { value: ["e5_productivity"] }),
    );
    expect(detailsTagFor(withOneChecked, "e5_productivity")).toMatch(
      /\bopen(?:="")?(?=[\s>])/,
    );
    for (const key of RIGHT_SIZE_CAPABILITY_KEYS) {
      if (key === "e5_productivity") continue;
      expect(detailsTagFor(withOneChecked, key)).not.toMatch(
        /\bopen(?:="")?(?=[\s>])/,
      );
    }

    const withNoneChecked = renderToStaticMarkup(
      createElement(RightSizeStatementForm, { value: [] }),
    );
    for (const key of RIGHT_SIZE_CAPABILITY_KEYS) {
      expect(detailsTagFor(withNoneChecked, key)).not.toMatch(
        /\bopen(?:="")?(?=[\s>])/,
      );
    }
  });
});
