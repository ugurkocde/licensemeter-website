/**
 * Like-for-like waste trend comparisons across the right-sizing launch boundary.
 * Snapshots recorded before right-sizing store rightSizeMonthlyCents = null;
 * comparing them directly against newer snapshots would look like a waste spike.
 */

export type RightSizeWastePoint = {
  wasteCents: number;
  rightSizeMonthlyCents?: number | null;
};

export type LikeForLikeWasteDelta = {
  earlierWasteCents: number;
  latestWasteCents: number;
  /** Latest waste adjusted to the same scope as earlier. */
  comparableLatestWasteCents: number;
  deltaCents: number;
  /** Non-null when earlier predates right-sizing and latest includes positive right-sizing. */
  newlyIncludedRightSizeCents: number | null;
};

export const compareWasteLikeForLike = (
  earlier: RightSizeWastePoint,
  latest: RightSizeWastePoint,
): LikeForLikeWasteDelta => {
  const earlierPreFeature = earlier.rightSizeMonthlyCents === null;
  const latestRightSize =
    typeof latest.rightSizeMonthlyCents === "number" &&
    latest.rightSizeMonthlyCents > 0
      ? latest.rightSizeMonthlyCents
      : 0;
  if (earlierPreFeature && latestRightSize > 0) {
    const comparableLatestWasteCents = Math.max(
      0,
      latest.wasteCents - latestRightSize,
    );
    return {
      earlierWasteCents: earlier.wasteCents,
      latestWasteCents: latest.wasteCents,
      comparableLatestWasteCents,
      deltaCents: comparableLatestWasteCents - earlier.wasteCents,
      newlyIncludedRightSizeCents: latestRightSize,
    };
  }
  return {
    earlierWasteCents: earlier.wasteCents,
    latestWasteCents: latest.wasteCents,
    comparableLatestWasteCents: latest.wasteCents,
    deltaCents: latest.wasteCents - earlier.wasteCents,
    newlyIncludedRightSizeCents: null,
  };
};
