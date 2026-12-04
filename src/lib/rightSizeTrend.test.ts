import { describe, expect, it } from "vitest";

import {
  compareWasteLikeForLike,
  snapshotRightSizeCents,
} from "./rightSizeTrend";

describe("compareWasteLikeForLike", () => {
  it("subtracts current right-sizing when comparing against a pre-feature snapshot", () => {
    expect(
      compareWasteLikeForLike(
        { wasteCents: 10_000, rightSizeMonthlyCents: null },
        { wasteCents: 12_500, rightSizeMonthlyCents: 3_500 },
      ),
    ).toEqual({
      earlierWasteCents: 10_000,
      latestWasteCents: 12_500,
      comparableLatestWasteCents: 9_000,
      deltaCents: -1_000,
      newlyIncludedRightSizeCents: 3_500,
    });
  });

  it("compares directly when both snapshots already include right-sizing", () => {
    expect(
      compareWasteLikeForLike(
        { wasteCents: 10_000, rightSizeMonthlyCents: 2_000 },
        { wasteCents: 12_500, rightSizeMonthlyCents: 3_500 },
      ),
    ).toEqual({
      earlierWasteCents: 10_000,
      latestWasteCents: 12_500,
      comparableLatestWasteCents: 12_500,
      deltaCents: 2_500,
      newlyIncludedRightSizeCents: null,
    });
  });

  it("compares directly when latest right-sizing is zero or null", () => {
    expect(
      compareWasteLikeForLike(
        { wasteCents: 8_000, rightSizeMonthlyCents: null },
        { wasteCents: 7_500, rightSizeMonthlyCents: 0 },
      ),
    ).toEqual({
      earlierWasteCents: 8_000,
      latestWasteCents: 7_500,
      comparableLatestWasteCents: 7_500,
      deltaCents: -500,
      newlyIncludedRightSizeCents: null,
    });
  });

  it("never goes below zero when subtracting right-sizing from a capped waste figure", () => {
    const compared = compareWasteLikeForLike(
      { wasteCents: 5_000, rightSizeMonthlyCents: null },
      { wasteCents: 3_000, rightSizeMonthlyCents: 4_000 },
    );
    expect(compared.comparableLatestWasteCents).toBe(0);
    expect(compared.deltaCents).toBe(-5_000);
    expect(compared.newlyIncludedRightSizeCents).toBe(4_000);
  });
});

describe("snapshotRightSizeCents", () => {
  it("stores only the uncapped marginal right-sizing share when spend caps total waste", () => {
    // Spend 10,000, other waste 9,000, right-size 3,000 -> raw total 12,000 capped to 10,000.
    // Comparable waste excluding right-size is 9,000, so stored right-size is 1,000.
    const storedRightSize = snapshotRightSizeCents(12_000, 3_000, 10_000);
    expect(storedRightSize).toBe(1_000);
    const compared = compareWasteLikeForLike(
      { wasteCents: 9_000, rightSizeMonthlyCents: null },
      { wasteCents: 10_000, rightSizeMonthlyCents: storedRightSize },
    );
    expect(compared.comparableLatestWasteCents).toBe(9_000);
    expect(compared.deltaCents).toBe(0);
    expect(compared.newlyIncludedRightSizeCents).toBe(1_000);
  });

  it("stores full right-sizing when the spend cap does not bind", () => {
    const storedRightSize = snapshotRightSizeCents(12_000, 3_000, 20_000);
    expect(storedRightSize).toBe(3_000);
    const compared = compareWasteLikeForLike(
      { wasteCents: 9_000, rightSizeMonthlyCents: null },
      { wasteCents: 12_000, rightSizeMonthlyCents: storedRightSize },
    );
    expect(compared.comparableLatestWasteCents).toBe(9_000);
    expect(compared.deltaCents).toBe(0);
    expect(compared.newlyIncludedRightSizeCents).toBe(3_000);
  });

  it("never goes negative when other waste alone already exceeds spend", () => {
    expect(snapshotRightSizeCents(14_000, 3_000, 10_000)).toBe(0);
    expect(snapshotRightSizeCents(3_000, 3_000, 0)).toBe(0);
  });
});
