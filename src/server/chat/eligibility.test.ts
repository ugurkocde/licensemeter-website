import { expect, it } from "vitest";
import { canReplayDelivery } from "./eligibility";

it("offers replay only for current enabled subscriptions and unexpired failures", () => {
  const now = new Date();
  const delivery = {
    status: "failed",
    createdAt: now,
    destinationVersion: "v1",
    eventType: "waste",
  };
  const destination = {
    version: "v1",
    enabled: true,
    wasteAlerts: true,
    reclaimApprovals: true,
  };
  expect(canReplayDelivery(delivery, destination, now)).toBe(true);
  for (const change of [
    { enabled: false },
    { wasteAlerts: false },
    { version: "v2" },
  ])
    expect(
      canReplayDelivery(delivery, { ...destination, ...change }, now),
    ).toBe(false);
  expect(
    canReplayDelivery(
      { ...delivery, createdAt: new Date(now.getTime() - 7 * 86_400_000) },
      destination,
      now,
    ),
  ).toBe(false);
  expect(
    canReplayDelivery({ ...delivery, status: "delivered" }, destination, now),
  ).toBe(false);
  expect(
    canReplayDelivery(
      { ...delivery, eventType: "reclaim" },
      { ...destination, reclaimApprovals: false },
      now,
    ),
  ).toBe(false);
});
