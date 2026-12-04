import { describe, expect, it, vi } from "vitest";

vi.mock("~/env", () => ({ env: { NODE_ENV: "test" } }));

const { downgradeChanges } = await import("~/server/downgrade");
type Setup = Parameters<typeof downgradeChanges>[0];

const none: Setup = {
  currency: "EUR",
  reclaimConnected: false,
  reclaimPending: 0,
  reclaimApproved: 0,
  reclaimUndoable: 0,
  realizedMonthlyCents: 0,
  shareLinks: 0,
  snapshotLinks: 0,
  financeRecipients: 0,
  mcpTokens: 0,
  meteringConnected: false,
};
const keys = (setup: Setup, mode: "pro" | "free") =>
  downgradeChanges(setup, mode).map((i) => i.key);
const text = (setup: Setup, mode: "pro" | "free", key: string) =>
  downgradeChanges(setup, mode).find((i) => i.key === key)?.text ?? "";

describe("downgradeChanges", () => {
  it("lists the plan's own features for a Pro workspace with nothing set up", () => {
    expect(keys(none, "pro")).toEqual([
      "savingsLedger",
      "renewalPlans",
      "execReport",
      "history24",
    ]);
  });

  it("lists nothing on Free when nothing from a paid plan is left", () => {
    expect(downgradeChanges(none, "free")).toEqual([]);
  });

  it("names every piece of setup that is paused on Free", () => {
    const all: Setup = {
      ...none,
      reclaimConnected: true,
      shareLinks: 2,
      financeRecipients: 1,
      mcpTokens: 3,
      meteringConnected: true,
    };
    expect(keys(all, "free")).toEqual([
      "reclaim",
      "execReport",
      "mcp",
      "metering",
    ]);
    expect(text(all, "free", "execReport")).toBe(
      '2 CFO share links show "not found" until Pro is back. You can still revoke them. 1 finance recipient stops getting the monthly report.',
    );
    expect(text(all, "free", "mcp")).toBe(
      "3 tokens are refused until Pro is back. You can still revoke them.",
    );
  });

  it("cancels pending reclaim requests, lets approved ones finish and keeps undo", () => {
    const reclaim = text(
      { ...none, reclaimPending: 1, reclaimApproved: 2, reclaimUndoable: 1 },
      "free",
      "reclaim",
    );
    expect(reclaim).toBe(
      "New reclaim requests and approvals pause. 1 request waiting for approval is cancelled within a day. 2 approved requests can still finish. 1 removal stays undoable for 14 days, and write access can be disconnected at any time.",
    );
  });

  it("mentions reclaim only when the workspace used it", () => {
    expect(keys(none, "pro")).not.toContain("reclaim");
    expect(keys({ ...none, reclaimUndoable: 1 }, "free")).toEqual(["reclaim"]);
    expect(text({ ...none, reclaimConnected: true }, "pro", "reclaim")).toBe(
      "New reclaim requests and approvals pause. Every removal stays undoable for 14 days, and write access can be disconnected at any time.",
    );
  });

  it("keeps the realized savings total visible", () => {
    expect(
      text({ ...none, realizedMonthlyCents: 12_345 }, "pro", "savingsLedger"),
    ).toMatch(
      /^The full ledger locks\. The total of .*123[.,]45.*\/mo in realized savings stays visible\.$/,
    );
    expect(text(none, "pro", "savingsLedger")).toBe(
      "The full ledger locks. The realized savings total stays visible.",
    );
  });

  it("says snapshot links keep working on Free and live links do not", () => {
    expect(
      text({ ...none, shareLinks: 1, snapshotLinks: 2 }, "free", "execReport"),
    ).toBe(
      '1 CFO share link shows "not found" until Pro is back. You can still revoke it. 2 snapshot links keep working until they expire. Revoke them to stop sharing.',
    );
    expect(keys({ ...none, snapshotLinks: 1 }, "free")).toEqual(["execReport"]);
  });

  it("gives every item a short status and counts only unambiguous items", () => {
    const items = downgradeChanges(
      {
        ...none,
        reclaimConnected: true,
        mcpTokens: 2,
        shareLinks: 1,
        snapshotLinks: 1,
        meteringConnected: true,
      },
      "free",
    );
    expect(items.map((i) => [i.key, i.status, i.count ?? null])).toEqual([
      ["reclaim", "Paused, undo kept", null],
      ["execReport", "Paused", "2 links"],
      ["mcp", "Refused", "2 tokens"],
      ["metering", "Paused", null],
    ]);
    expect(
      downgradeChanges(none, "pro").find((i) => i.key === "execReport")?.count,
    ).toBeUndefined();
  });

  it("explains the report and history changes on Pro", () => {
    expect(text(none, "pro", "execReport")).toBe(
      "The PDF download and the monthly email to finance stop.",
    );
    expect(text({ ...none, shareLinks: 1 }, "pro", "execReport")).toContain(
      '1 CFO share link shows "not found" until Pro is back. You can still revoke it.',
    );
    expect(text(none, "pro", "history24")).toBe(
      "Charts and exports show 12 months instead of 24. No snapshot is deleted.",
    );
  });
});
