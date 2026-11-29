import { describe, expect, it, vi } from "vitest";

import type { TrialRecord } from "./trial";

vi.mock("~/env", () => ({
  env: { NODE_ENV: "test", AUTH_SECRET: "test-secret-test-secret-test-secret" },
  siteUrl: () => "https://licensemeter.test",
  reverseTrialEnabled: () => true,
  billingEnabled: () => true,
}));
vi.mock("~/server/db", () => ({ db: {} }));

const {
  dueTrialEmail,
  trialEmailAllowed,
  trialEmailMessage,
  MAX_TRIAL_EMAILS,
} = await import("./trialEmails");

const DAY = 86_400_000;
const START = new Date("2026-12-01T09:00:00Z");
const at = (days: number) => new Date(START.getTime() + days * DAY);
const trial = (overrides: Partial<TrialRecord> = {}): TrialRecord => ({
  startedAt: START,
  endsAt: at(14),
  extendedAt: null,
  endedEarlyAt: null,
  ...overrides,
});
const tenant = { name: "Contoso Ltd", tid: "tid-1" };
const footer = {
  workspaceName: "Contoso Ltd",
  emailLabel: "Pro trial emails",
  unsubscribeUrl: "https://licensemeter.test/api/unsubscribe?x",
  settingsUrl: "https://licensemeter.test/app/settings",
};

describe("which trial email is due", () => {
  it("sends the start email in the first 3 days only", () => {
    expect(dueTrialEmail(trial(), at(0.1))?.step).toBe("start");
    expect(dueTrialEmail(trial(), at(2.9))?.step).toBe("start");
    expect(dueTrialEmail(trial(), at(4))).toBeNull();
  });

  it("sends the ending email in the last 5 days and the last-day one in the last day", () => {
    expect(dueTrialEmail(trial(), at(9))?.step).toBe("ending");
    expect(dueTrialEmail(trial(), at(13))?.step).toBe("last_day");
  });

  it("sends the ended email within a week after the end", () => {
    expect(dueTrialEmail(trial(), at(15))?.step).toBe("ended");
    expect(dueTrialEmail(trial(), at(21.5))).toBeNull();
  });

  it("sends nothing after an early end", () => {
    expect(dueTrialEmail(trial({ endedEarlyAt: at(1) }), at(9))).toBeNull();
    expect(dueTrialEmail(trial({ endedEarlyAt: at(1) }), at(15))).toBeNull();
  });

  it("gives an extended trial fresh ending and last-day keys", () => {
    const before = dueTrialEmail(trial(), at(10))!;
    const after = dueTrialEmail(
      trial({ endsAt: at(28), extendedAt: at(10) }),
      at(24),
    )!;
    expect(after.step).toBe("ending");
    expect(after.key).not.toBe(before.key);
  });
});

describe("the cap and the gap", () => {
  const base = { key: "k", step: "ending" as const, now: at(10) };
  it("allows at most 5 emails per trial and keeps the last one for the ended email", () => {
    const sent = new Set(
      Array.from({ length: MAX_TRIAL_EMAILS - 1 }, (_, i) => `s${i}`),
    );
    expect(
      trialEmailAllowed({ ...base, sentKeys: sent, lastSentAt: null }),
    ).toBe(false);
    expect(
      trialEmailAllowed({
        ...base,
        step: "ended",
        sentKeys: sent,
        lastSentAt: null,
      }),
    ).toBe(true);
    sent.add("s9");
    expect(
      trialEmailAllowed({ ...base, sentKeys: sent, lastSentAt: null }),
    ).toBe(false);
    expect(
      trialEmailAllowed({
        ...base,
        step: "ended",
        sentKeys: sent,
        lastSentAt: null,
      }),
    ).toBe(false);
  });

  it("keeps a day between emails and never repeats one", () => {
    const sentKeys = new Set(["other"]);
    expect(trialEmailAllowed({ ...base, sentKeys, lastSentAt: at(9.5) })).toBe(
      false,
    );
    expect(trialEmailAllowed({ ...base, sentKeys, lastSentAt: at(9) })).toBe(
      true,
    );
    expect(
      trialEmailAllowed({
        ...base,
        sentKeys: new Set(["k"]),
        lastSentAt: null,
      }),
    ).toBe(false);
  });
});

describe("trial email copy", () => {
  const all = [
    ["start", at(0.5)],
    ["ending", at(10)],
    ["last_day", at(13.5)],
    ["ended", at(15)],
  ] as const;

  it.each(all)(
    "%s carries Buy Pro, the extension and the support address",
    (step, now) => {
      const message = trialEmailMessage(tenant, trial(), step, now);
      const html = message.html(footer);
      expect(html).toContain("Buy Pro");
      expect(html).toMatch(/extend/i);
      expect(html).toContain("support@licensemeter.com");
      expect(html).toContain(encodeURIComponent("/app/billing"));
      expect(`${message.subject} ${html}`).not.toMatch(/—/);
    },
  );

  it("names the days left and the end date", () => {
    const m = trialEmailMessage(tenant, trial(), "ending", at(10));
    expect(m.subject).toBe("4 days left on your Pro trial");
    expect(m.html(footer)).toContain("15 Dec 2026");
  });

  it("says plainly when the one extension is used up", () => {
    const used = trial({ extendedAt: at(10), endsAt: at(28) });
    const html = trialEmailMessage(tenant, used, "ending", at(24)).html(footer);
    expect(html).toContain("already extended once");
    expect(html).not.toContain("Extend the trial by 14 days");
  });
});
