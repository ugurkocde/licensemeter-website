/** Shared by the settings UI and replay action; the worker rechecks before sending. */
export function canReplayDelivery(
  delivery: {
    status: string;
    createdAt: Date;
    destinationVersion: string;
    eventType: string;
  },
  destination: {
    version: string;
    enabled: boolean;
    wasteAlerts: boolean;
    reclaimApprovals: boolean;
  },
  now = new Date(),
) {
  return (
    delivery.status === "failed" &&
    now.getTime() - delivery.createdAt.getTime() < 7 * 86_400_000 &&
    destination.enabled &&
    destination.version === delivery.destinationVersion &&
    (delivery.eventType !== "waste" || destination.wasteAlerts) &&
    (delivery.eventType !== "reclaim" || destination.reclaimApprovals)
  );
}
