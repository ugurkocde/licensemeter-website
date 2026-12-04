import { describe, expect, it, vi } from "vitest";

import { exclusionMatcher } from "~/lib/findingExclusions";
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
      text: "Pro trial: 10 days left, and 12 seats you could reclaim.",
      path: "/app/findings",
    });
    expect(
      digestTrialLine({ ...base, trial: running, reclaimableSeats: 1 }),
    ).toMatchObject({
      text: "Pro trial: 10 days left, and 1 seat you could reclaim.",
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

  it("says nothing after the owner chose Free", () => {
    const early = { ...running, endedEarlyAt: at(-1), endsAt: at(-3) };
    expect(digestTrialLine({ ...base, trial: early })).toBeNull();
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

describe("seats the digest says reclaim could remove", () => {
  const loadReclaimableSeats = async () => {
    vi.doMock("~/env", () => ({
      env: {},
      siteUrl: () => "x",
      billingEnabled: () => true,
      reverseTrialEnabled: () => true,
    }));
    const { reclaimableSeats } = await import("./scheduledEmails");
    return reclaimableSeats;
  };

  it("counts each user and license once, only for reclaim rules and direct licenses with known path", async () => {
    const reclaimableSeats = await loadReclaimableSeats();
    const e3 = { skuId: "E3", pathUnknown: false };
    expect(
      reclaimableSeats([
        {
          rule: "never_active",
          graphUserId: "u1",
          detail: { licenses: [e3, { skuId: "visio", pathUnknown: false }] },
        },
        {
          rule: "copilot_unused",
          graphUserId: "u1",
          detail: { licenses: [{ skuId: "e3", pathUnknown: false }] },
        },
        {
          rule: "inactive_90d",
          graphUserId: "u2",
          detail: {
            licenses: [
              { skuId: "E3", assignedByGroup: "g1", pathUnknown: false },
            ],
          },
        },
        { rule: "shelfware", graphUserId: null, detail: { licenses: [e3] } },
        { rule: "never_active", graphUserId: "u3", detail: null },
        {
          rule: "inactive_90d",
          graphUserId: "u4",
          detail: {
            licenses: [
              { skuId: "E5", assignedVia: [null, "g2"], pathUnknown: false },
            ],
          },
        },
      ]),
    ).toBe(2);
  });

  it("excludes licenses with pathUnknown true or missing (legacy rows)", async () => {
    const reclaimableSeats = await loadReclaimableSeats();
    expect(
      reclaimableSeats([
        {
          rule: "never_active",
          graphUserId: "u1",
          detail: {
            licenses: [
              { skuId: "E3", pathUnknown: true },
              { skuId: "E5" },
              { skuId: "visio", pathUnknown: false },
            ],
          },
        },
      ]),
    ).toBe(1);
  });

  it("excludes group-assigned licenses via assignedByGroup or assignedVia", async () => {
    const reclaimableSeats = await loadReclaimableSeats();
    expect(
      reclaimableSeats([
        {
          rule: "inactive_90d",
          graphUserId: "u1",
          detail: {
            licenses: [
              { skuId: "E3", assignedByGroup: "g1", pathUnknown: false },
              { skuId: "E5", assignedVia: ["g2"], pathUnknown: false },
              { skuId: "PBI", assignedVia: [null, "g3"], pathUnknown: false },
              { skuId: "visio", assignedVia: [null], pathUnknown: false },
            ],
          },
        },
      ]),
    ).toBe(1);
  });

  it("excludes users matching workspace finding exclusions", async () => {
    const reclaimableSeats = await loadReclaimableSeats();
    const excluded = exclusionMatcher([
      "svc-*@example.com",
      "Conference Room*",
    ]);
    expect(
      reclaimableSeats(
        [
          {
            rule: "never_active",
            graphUserId: "u1",
            detail: {
              upn: "svc-backup@example.com",
              displayName: "Backup Service",
              licenses: [{ skuId: "E3", pathUnknown: false }],
            },
          },
          {
            rule: "inactive_90d",
            graphUserId: "u2",
            detail: {
              upn: "room1@example.com",
              displayName: "Conference Room A",
              licenses: [{ skuId: "E3", pathUnknown: false }],
            },
          },
          {
            rule: "inactive_90d",
            graphUserId: "u3",
            detail: {
              upn: "alex@example.com",
              displayName: "Alex Rivera",
              licenses: [{ skuId: "E3", pathUnknown: false }],
            },
          },
        ],
        excluded,
      ),
    ).toBe(1);
  });

  it("excludes non-reclaim rules even when graphUserId and licenses are present", async () => {
    const reclaimableSeats = await loadReclaimableSeats();
    expect(
      reclaimableSeats([
        {
          rule: "adobe_disabled_in_entra",
          graphUserId: "u1",
          detail: { licenses: [{ skuId: "E3", pathUnknown: false }] },
        },
        {
          rule: "service_plans_disabled",
          graphUserId: "u2",
          detail: { licenses: [{ skuId: "E5", pathUnknown: false }] },
        },
      ]),
    ).toBe(0);
  });

  it("counts the same user and license across two findings once", async () => {
    const reclaimableSeats = await loadReclaimableSeats();
    expect(
      reclaimableSeats([
        {
          rule: "inactive_90d",
          graphUserId: "u1",
          detail: { licenses: [{ skuId: "SKU-ABC", pathUnknown: false }] },
        },
        {
          rule: "overlapping_licenses",
          graphUserId: "u1",
          detail: { licenses: [{ skuId: "sku-abc", pathUnknown: false }] },
        },
      ]),
    ).toBe(1);
  });
});
