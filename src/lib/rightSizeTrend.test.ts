import { describe, expect, it } from "vitest";

import { compareWasteLikeForLike } from "./rightSizeTrend";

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
