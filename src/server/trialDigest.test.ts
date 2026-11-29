import { describe, expect, it, vi } from "vitest";

import type { TrialRecord } from "./trial";

vi.mock("~/server/db", () => ({ db: {} }));

const { digestTrialLine } = await import("./trialDigest");
const { digestHtml } = await import("./email");

const DAY = 86_400_000;
const NOW = new Date("2026-12-08T09:00:00Z");
const at = (days: number) => new Date(NOW.getTime() + days * DAY);
const running: TrialRecord = {
  startedAt: at(-4),
  endsAt: at(10),
  extendedAt: null,
  endedEarlyAt: null,
};
const base = {
  enabled: true,
  trial: null,
  neverPaid: true,
  announced: false,
  reclaimableSeats: 0,
  now: NOW,
};

describe("the trial line in the weekly digest", () => {
  it("announces the trial once to a workspace that has none yet", () => {
    expect(digestTrialLine(base)?.text).toMatch(/try Pro free for 14 days/);
    expect(digestTrialLine({ ...base, announced: true })).toBeNull();
  });

  it("counts down and names the seats to reclaim during the trial", () => {
    expect(
      digestTrialLine({ ...base, trial: running, reclaimableSeats: 12 }),
    ).toMatchObject({
      text: "Pro trial: 10 days left, and 12 seats you could reclaim with one click.",
      path: "/app/findings",
    });
    expect(digestTrialLine({ ...base, trial: running })?.text).toBe(
      "Pro trial: 10 days left.",
    );
  });

  it("shows one Buy Pro line for 30 days after the trial", () => {
    const ended = { ...running, endsAt: at(-3) };
    expect(digestTrialLine({ ...base, trial: ended })).toMatchObject({
      label: "Buy Pro",
      path: "/app/billing",
    });
    expect(
      digestTrialLine({ ...base, trial: { ...running, endsAt: at(-31) } }),
    ).toBeNull();
  });

  it("says nothing with the switch off or once the workspace pays", () => {
    expect(digestTrialLine({ ...base, enabled: false })).toBeNull();
    expect(
      digestTrialLine({ ...base, trial: running, neverPaid: false }),
    ).toBeNull();
  });

  it("renders in the digest with its link", () => {
    const html = digestHtml({
      tenantName: "Contoso",
      currency: "EUR",
      monthlySpend: "€1",
      monthlyWaste: "€1",
      openFindings: 1,
      topFindings: [],
      appUrl: "https://licensemeter.test",
      trialLine: {
        text: "Pro trial: 3 days left.",
        path: "/app/billing",
        label: "Plan and billing",
      },
      footer: {
        workspaceName: "Contoso",
        emailLabel: "weekly digest",
        unsubscribeUrl: "https://licensemeter.test/u",
        settingsUrl: "https://licensemeter.test/s",
      },
    });
    expect(html).toContain("Pro trial: 3 days left.");
    expect(html).toContain(encodeURIComponent("/app/billing"));
  });
});
