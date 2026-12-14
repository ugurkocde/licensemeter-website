import { describe, expect, it } from "vitest";

import type { UserLicense } from "~/server/types";
import {
  assignmentCheck,
  BLOCK_REASONS,
  licenseState,
  planLicenseCounts,
  planReclaim,
  planTotals,
  RECLAIM_RULES,
  type ReclaimFinding,
  type ReclaimUser,
} from "./plan";

const E3 = "05e9a617-0261-4cee-bb44-138d3ef5d965";
const E5 = "06ebc4ee-1bb5-47dd-8120-11324bc54e06";
const COPILOT = "639dec6b-bb19-468b-871c-c5c441c4b0cb";
const GROUP = "a1b2c3d4-0000-4000-8000-00000000abcd";

const direct = (skuId: string): UserLicense => ({
  skuId,
  assignedByGroup: null,
  assignedVia: [null],
  disabledPlans: [],
  state: "Active",
});
const viaGroup = (skuId: string, alsoDirect = false): UserLicense => ({
  skuId,
  assignedByGroup: GROUP,
  assignedVia: alsoDirect ? [null, GROUP] : [GROUP],
  disabledPlans: [],
  state: "Active",
});

const finding = (
  id: string,
  graphUserId: string | null,
  licenses: [string, number][],
  overrides: Partial<ReclaimFinding> = {},
): ReclaimFinding => ({
  id,
  rule: "inactive_90d",
  status: "open",
  graphUserId,
  skuId: null,
  monthlyImpactCents: licenses.reduce((n, [, c]) => n + c, 0),
  detail: {
    upn: `${graphUserId}@contoso.test`,
    licenses: licenses.map(([skuId, monthlyPriceCents]) => ({
      skuId,
      monthlyPriceCents,
    })),
  },
  ...overrides,
});

const user = (graphId: string, licenses: UserLicense[]): ReclaimUser => ({
  graphId,
  upn: `${graphId}@contoso.test`,
  displayName: graphId.toUpperCase(),
  licenses,
});

const plan = (
  findings: ReclaimFinding[],
  users: ReclaimUser[],
  opts: { excluded?: string[]; open?: string[] } = {},
) =>
  planReclaim({
    findings,
    users: new Map(users.map((u) => [u.graphId, u])),
    excluded: (u) => opts.excluded?.includes(u.upn) ?? false,
    openUsers: new Set(opts.open ?? []),
    skuName: (skuId) => `name:${skuId.slice(0, 4)}`,
  });

describe("licenseState", () => {
  it("adds a kind to each group path and marks licenses with a direct path too", () => {
    expect(
      assignmentCheck(viaGroup(E3, true), new Map([[GROUP, "dynamic"]])),
    ).toMatchObject({
      state: "group",
      directAndGroup: true,
      groupKinds: [{ groupId: GROUP, kind: "dynamic" }],
    });
    expect(assignmentCheck(viaGroup(E3)).groupKinds).toEqual([
      { groupId: GROUP, kind: "unknown" },
    ]);
  });
  it("only a purely direct assignment frees a seat", () => {
    expect(licenseState(direct(E3)).state).toBe("direct");
    expect(licenseState(viaGroup(E3))).toEqual({
      state: "group",
      groups: [GROUP],
    });
    // Removing the direct path keeps the seat through the group.
    expect(licenseState(viaGroup(E3, true)).state).toBe("group");
    expect(licenseState(undefined).state).toBe("gone");
    // Older rows carry only assignedByGroup.
    expect(licenseState({ ...direct(E3), assignedVia: undefined }).state).toBe(
      "direct",
    );
  });
});

describe("planReclaim", () => {
  it("removes only direct licenses and shows the group ones with the group", () => {
    const result = plan(
      [
        finding("f1", "u1", [
          [E3, 3600],
          [E5, 5700],
        ]),
      ],
      [user("u1", [direct(E3), viaGroup(E5)])],
    );
    const [c] = result.candidates;
    expect(c).toMatchObject({
      blocked: null,
      monthlyCents: 3600,
      reclaimable: [{ skuId: E3, monthlyCents: 3600 }],
    });
    expect(c!.licenses.find((l) => l.skuId === E5)).toMatchObject({
      state: "group",
      groups: [GROUP],
    });
  });

  it("blocks a user whose licenses all come through groups", () => {
    const result = plan(
      [finding("f1", "u1", [[E3, 3600]])],
      [user("u1", [viaGroup(E3)])],
    );
    expect(result.candidates[0]).toMatchObject({
      blocked: "no_direct",
      reclaimable: [],
      monthlyCents: 0,
    });
    expect(planTotals(result)).toEqual({ users: 0, seats: 0, monthlyCents: 0 });
  });

  it("merges several findings of one user and counts each license once", () => {
    const result = plan(
      [
        finding("f1", "u1", [[E3, 3600]], { monthlyImpactCents: 3600 }),
        finding("f2", "u1", [[COPILOT, 2810]], {
          rule: "copilot_unused",
          skuId: COPILOT,
          monthlyImpactCents: 2810,
        }),
        finding("f3", "u1", [[E3, 3600]], { rule: "never_active" }),
      ],
      [user("u1", [direct(E3), direct(COPILOT)])],
    );
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]!.findingIds).toEqual(["f1", "f2", "f3"]);
    expect(planTotals(result)).toEqual({
      users: 1,
      seats: 2,
      monthlyCents: 6410,
    });
  });

  it("counts the licenses to remove by name, leaving out blocked users", () => {
    const result = plan(
      [
        finding("f1", "u1", [[E3, 3600]]),
        finding("f2", "u2", [[E3, 3600]]),
        finding("f3", "u3", [[E5, 5700]]),
        finding("f4", "u4", [[COPILOT, 2810]]),
      ],
      [
        user("u1", [direct(E3)]),
        user("u2", [direct(E3)]),
        user("u3", [direct(E5)]),
        user("u4", [viaGroup(COPILOT)]),
      ],
    );
    expect(planLicenseCounts(result)).toEqual([
      { name: `name:${E3.slice(0, 4)}`, count: 2 },
      { name: `name:${E5.slice(0, 4)}`, count: 1 },
    ]);
  });

  it("leaves out findings that are not about a user's Microsoft license", () => {
    const result = plan(
      [
        finding("f1", null, [], { rule: "shelfware" }),
        finding("f2", "u1", [[E3, 3600]], { rule: "saas_inactive" }),
        finding("f3", "u1", [[E3, 3600]], { status: "resolved" }),
      ],
      [user("u1", [direct(E3)])],
    );
    expect(result.candidates).toEqual([]);
    expect(result.rejected).toEqual([
      { findingId: "f1", reason: "rule" },
      { findingId: "f2", reason: "rule" },
      { findingId: "f3", reason: "closed" },
    ]);
  });

  it("blocks excluded, missing and already requested users", () => {
    const result = plan(
      [
        finding("f1", "u1", [[E3, 3600]]),
        finding("f2", "u2", [[E3, 3600]]),
        finding("f3", "gone", [[E3, 3600]]),
        finding("f4", "u4", [[E3, 3600]]),
      ],
      [
        user("u1", [direct(E3)]),
        user("u2", [direct(E3)]),
        user("u4", [direct(E3)]),
      ],
      { excluded: ["u1@contoso.test"], open: ["u2"] },
    );
    const blocked = Object.fromEntries(
      result.candidates.map((c) => [c.graphUserId, c.blocked]),
    );
    expect(blocked).toEqual({
      u1: "excluded",
      u2: "open_request",
      gone: "user_missing",
      u4: null,
    });
    // Reclaimable users come first.
    expect(result.candidates[0]!.graphUserId).toBe("u4");
  });

  it("skips a license the user no longer holds", () => {
    const result = plan(
      [
        finding("f1", "u1", [
          [E3, 3600],
          [E5, 5700],
        ]),
      ],
      [user("u1", [direct(E5)])],
    );
    expect(result.candidates[0]!.reclaimable.map((l) => l.skuId)).toEqual([E5]);
  });

  it("names a gone license and an unknown assignment for what they are", () => {
    const gone = plan([finding("f1", "u1", [[E3, 3600]])], [user("u1", [])]);
    expect(gone.candidates[0]?.blocked).toBe("gone");
    const unknown = plan(
      [finding("f1", "u1", [[E3, 3600]])],
      [user("u1", [{ ...direct(E3), pathUnknown: true }])],
    );
    expect(unknown.candidates[0]).toMatchObject({
      blocked: "unknown",
      reclaimable: [],
    });
    expect(unknown.candidates[0]?.licenses[0]?.state).toBe("unknown");
  });

  it("merges a SKU listed twice before deciding, so a group path wins", () => {
    const result = plan(
      [finding("f1", "u1", [[E3, 3600]])],
      [
        user("u1", [
          { ...viaGroup(E3), assignedVia: [GROUP] },
          { ...direct(E3), assignedVia: [null] },
        ]),
      ],
    );
    expect(result.candidates[0]?.blocked).toBe("no_direct");
  });

  it("explains a mix of group and unknown licenses as unknown", () => {
    const result = plan(
      [
        finding("f1", "u1", [
          [E3, 3600],
          [E5, 5700],
        ]),
      ],
      [user("u1", [viaGroup(E3), { ...direct(E5), pathUnknown: true }])],
    );
    expect(result.candidates[0]?.blocked).toBe("unknown");
  });

  it("never includes right_size in RECLAIM_RULES and rejects it with a swap message", () => {
    // Guard test: right_size is recommend-only because findingLicenses maps
    // skuId+graphUserId to full-SKU removal. Reclaiming it would strip the
    // user's source license without assigning the smaller replacement.
    expect(RECLAIM_RULES.includes("right_size")).toBe(false);
    const result = plan(
      [
        finding("f-rs", "u1", [], {
          rule: "right_size",
          skuId: E5,
          monthlyImpactCents: 2100,
          detail: {
            upn: "u1@contoso.test",
            fromSkuId: E5,
            toSkuId: E3,
          },
        }),
      ],
      [user("u1", [direct(E5)])],
    );
    expect(result.candidates).toEqual([]);
    expect(result.rejected).toEqual([
      { findingId: "f-rs", reason: "right_size" },
    ]);
    expect(BLOCK_REASONS.right_size).toBe(
      "Right-sizing is a license swap. Change it in Microsoft 365 or at renewal.",
    );
  });
});
