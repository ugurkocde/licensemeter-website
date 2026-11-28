import { describe, expect, it } from "vitest";

import type { GraphSubscribedSku, GraphUser } from "~/server/graph/types";
import { applyReclaimed } from "./syncView";

const E3 = "05e9a617-0261-4cee-bb44-138d3ef5d965";
const COPILOT = "639dec6b-bb19-468b-871c-c5c441c4b0cb";

const user = (id: string, skus: string[]): GraphUser => ({
  id,
  displayName: id,
  userPrincipalName: `${id}@contoso.test`,
  accountEnabled: true,
  userType: "Member",
  createdDateTime: null,
  assignedLicenses: skus.map((skuId) => ({ skuId, disabledPlans: [] })),
  licenseAssignmentStates: skus.map((skuId) => ({
    skuId,
    assignedByGroup: null,
    disabledPlans: [],
    state: "Active",
  })),
});
const sku = (consumedUnits: number): GraphSubscribedSku => ({
  skuId: E3,
  skuPartNumber: "SPE_E3",
  capabilityStatus: "Enabled",
  consumedUnits,
  prepaidUnits: { enabled: 10, suspended: 0, warning: 0 },
});

describe("applyReclaimed", () => {
  const skusReadAt = new Date("2026-11-28T10:00:00Z");

  it("takes a license a reclaim removed during the sync out of its stale view", () => {
    const users = [user("u1", [E3, COPILOT]), user("u2", [E3])];
    const skus = [sku(8)];
    applyReclaimed(
      users,
      skus,
      [
        {
          kind: "removed",
          graphUserId: "u1",
          licenses: [{ skuId: E3.toUpperCase(), disabledPlans: [] }],
          at: new Date("2026-11-28T10:00:05Z"),
        },
      ],
      skusReadAt,
    );
    expect(users[0]!.assignedLicenses.map((l) => l.skuId)).toEqual([COPILOT]);
    expect(users[0]!.licenseAssignmentStates?.map((l) => l.skuId)).toEqual([
      COPILOT,
    ]);
    expect(users[1]!.assignedLicenses).toHaveLength(1);
    // The SKU read returned before the removal: its seat counts as free.
    expect(skus[0]!.consumedUnits).toBe(7);
  });

  it("does not free a seat twice when the SKU read already saw the removal", () => {
    const skus = [sku(7)];
    applyReclaimed(
      [user("u1", [])],
      skus,
      [
        {
          kind: "removed",
          graphUserId: "u1",
          licenses: [{ skuId: E3, disabledPlans: [] }],
          at: new Date("2026-11-28T09:59:00Z"),
        },
      ],
      skusReadAt,
    );
    expect(skus[0]!.consumedUnits).toBe(7);
  });

  it("removes every license when one user is in several requests", () => {
    const users = [user("u1", [E3, COPILOT])];
    applyReclaimed(
      users,
      [sku(8)],
      [
        {
          kind: "removed",
          graphUserId: "u1",
          licenses: [{ skuId: E3, disabledPlans: [] }],
          at: new Date("2026-11-28T10:00:05Z"),
        },
        {
          kind: "removed",
          graphUserId: "u1",
          licenses: [{ skuId: COPILOT, disabledPlans: [] }],
          at: new Date("2026-11-28T10:00:09Z"),
        },
      ],
      skusReadAt,
    );
    expect(users[0]!.assignedLicenses).toEqual([]);
    expect(users[0]!.licenseAssignmentStates).toEqual([]);
  });

  it("gives a license back that an undo restored during the sync", () => {
    const users = [user("u1", [])];
    const skus = [sku(7)];
    applyReclaimed(
      users,
      skus,
      [
        {
          kind: "restored",
          graphUserId: "u1",
          licenses: [{ skuId: E3, disabledPlans: ["plan"] }],
          at: new Date("2026-11-28T10:00:05Z"),
        },
      ],
      skusReadAt,
    );
    expect(users[0]!.assignedLicenses).toEqual([
      { skuId: E3, disabledPlans: ["plan"] },
    ]);
    expect(skus[0]!.consumedUnits).toBe(8);
  });
});
