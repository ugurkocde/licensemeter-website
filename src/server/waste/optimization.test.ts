import { describe, expect, it } from "vitest";
import { summarizeOptimization } from "./optimization";

describe("summarizeOptimization", () => {
  it("sums Microsoft savings and counts without multiplying aggregate cents by seats", () => {
    expect(
      summarizeOptimization([
        { rule: "shelfware", monthlyImpactCents: 400, count: 4 },
        { rule: "copilot_unused", monthlyImpactCents: 600 },
        { rule: "right_size", monthlyImpactCents: 2100, count: 2 },
        { rule: "copilot_chat_only", monthlyImpactCents: 3000 },
        { rule: "saas_inactive", monthlyImpactCents: 1000 },
      ]),
    ).toEqual({
      removal: { seats: 5, monthlyCents: 1000, annualCents: 12000 },
      suiteRightSize: { seats: 2, monthlyCents: 2100, annualCents: 25200 },
      copilotRightSize: { seats: 1, monthlyCents: 3000, annualCents: 36000 },
      rightSizingMultiple: 5.1,
    });
  });

  it("handles empty input and right-sizing without removal savings", () => {
    const zero = { seats: 0, monthlyCents: 0, annualCents: 0 };
    expect(summarizeOptimization([])).toEqual({
      removal: zero,
      suiteRightSize: zero,
      copilotRightSize: zero,
      rightSizingMultiple: null,
    });
    expect(
      summarizeOptimization([
        { rule: "never_active", monthlyImpactCents: 0, count: 2 },
        { rule: "copilot_chat_only", monthlyImpactCents: 3000 },
      ]).rightSizingMultiple,
    ).toBeNull();
    expect(
      summarizeOptimization([{ rule: "shelfware", monthlyImpactCents: 100 }])
        .rightSizingMultiple,
    ).toBe(0);
  });
});
