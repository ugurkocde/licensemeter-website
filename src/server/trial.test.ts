import { describe, expect, it } from "vitest";

import {
  canExtendTrial,
  extendedTrialEnd,
  trialEnd,
  trialRunning,
  type TrialRecord,
} from "./trial";

const DAY = 86_400_000;
const START = new Date("2026-12-01T09:00:00Z");
const at = (days: number) => new Date(START.getTime() + days * DAY);
const trial = (overrides: Partial<TrialRecord> = {}): TrialRecord => ({
  startedAt: START,
  endsAt: trialEnd(START),
  extendedAt: null,
  endedEarlyAt: null,
  ...overrides,
});

describe("reverse trial rules", () => {
  it("runs for 14 days", () => {
    expect(trialEnd(START)).toEqual(at(14));
    expect(trialRunning(trial(), at(13.9))).toBe(true);
    expect(trialRunning(trial(), at(14))).toBe(false);
    expect(trialRunning(null, at(1))).toBe(false);
  });

  it("stops at once when ended early", () => {
    expect(trialRunning(trial({ endedEarlyAt: at(2) }), at(3))).toBe(false);
  });

  it("offers the extension from 5 days before the end to 14 days after it", () => {
    expect(canExtendTrial(trial(), at(8.9))).toBe(false);
    expect(canExtendTrial(trial(), at(9))).toBe(true);
    expect(canExtendTrial(trial(), at(20))).toBe(true);
    expect(canExtendTrial(trial(), at(28))).toBe(true);
    expect(canExtendTrial(trial(), at(28.1))).toBe(false);
  });

  it("extends only once, and never a trial ended early", () => {
    expect(canExtendTrial(trial({ extendedAt: at(10) }), at(12))).toBe(false);
    expect(canExtendTrial(trial({ endedEarlyAt: at(10) }), at(12))).toBe(false);
    expect(canExtendTrial(null, at(12))).toBe(false);
  });

  it("adds 14 days to the later of the trial end and now", () => {
    expect(extendedTrialEnd(trial(), at(10))).toEqual(at(28));
    expect(extendedTrialEnd(trial(), at(20))).toEqual(at(34));
  });
});
