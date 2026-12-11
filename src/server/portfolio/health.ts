const DAY_MS = 86_400_000;

export type ScanHealth = "healthy" | "stale" | "failed" | "never";
export type PortfolioAlert =
  "failed" | "stale" | "never" | "wasteUp" | "newLeaks";

export function scanHealth(
  run: { status: string; finishedAt: Date | null } | undefined,
  importedAt: Date | null,
  now: Date,
): ScanHealth {
  if (run?.status === "failed") return "failed";
  // Imports are point-in-time scans without a recurring sync schedule.
  if (importedAt) return "healthy";
  if (!run?.finishedAt) return "never";
  return now.getTime() - run.finishedAt.getTime() > 2 * DAY_MS
    ? "stale"
    : "healthy";
}

export function portfolioAlerts(
  health: ScanHealth,
  waste: number | null,
  baseline: number | null,
  newLeaks: number,
): PortfolioAlert[] {
  const alerts: PortfolioAlert[] = [];
  if (health !== "healthy") alerts.push(health);
  if (
    waste !== null &&
    baseline !== null &&
    baseline > 0 &&
    waste * 5 > baseline * 6
  ) {
    alerts.push("wasteUp");
  }
  if (newLeaks > 0) alerts.push("newLeaks");
  return alerts;
}
