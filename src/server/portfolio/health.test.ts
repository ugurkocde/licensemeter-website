import { describe, expect, it } from "vitest";
import { portfolioAlerts, scanHealth } from "./health";

describe("portfolio scan health and alerts", () => {
  const now = new Date("2026-12-11T08:00:00Z");
  const boundary = new Date("2026-12-09T08:00:00Z");
  it("uses a 48-hour sync threshold and keeps past imports healthy", () => {
    expect(
      scanHealth({ status: "success", finishedAt: boundary }, null, now),
    ).toBe("healthy");
    expect(
      scanHealth(
        { status: "success", finishedAt: new Date(+boundary - 1) },
        null,
        now,
      ),
    ).toBe("stale");
    expect(scanHealth(undefined, new Date("2026-11-01"), now)).toBe("healthy");
    expect(scanHealth(undefined, null, now)).toBe("never");
    expect(
      scanHealth({ status: "failed", finishedAt: boundary }, null, now),
    ).toBe("failed");
  });
  it("alerts at strictly more than 20% and includes new leaks", () => {
    expect(portfolioAlerts("failed", 121, 100, 2)).toEqual([
      "failed",
      "wasteUp",
      "newLeaks",
    ]);
    expect(portfolioAlerts("healthy", 120, 100, 0)).toEqual([]);
    expect(portfolioAlerts("stale", 500, null, 0)).toEqual(["stale"]);
    expect(portfolioAlerts("never", 500, 0, 0)).toEqual(["never"]);
  });
});
