import { fmtMoney } from "~/lib/format";
import { FREE_HISTORY_MONTHS, FULL_HISTORY_MONTHS } from "~/server/history";

/**
 * What a workspace has set up that a paid plan runs. Counted from its own
 * data, so the list of what changes when the plan ends names only what this
 * workspace would notice. Pure; the reads live in downgradeStore.ts.
 */
export type DowngradeSetup = {
  currency: string;
  reclaimConnected: boolean;
  /** Reclaim requests waiting for a second admin. */
  reclaimPending: number;
  /** Approved requests that have not finished removing yet. */
  reclaimApproved: number;
  /** Removals still inside their 14-day undo window. */
  reclaimUndoable: number;
  /** Enabled automated reclaim policies. */
  reclaimPolicies: number;
  /** Monthly value of realized savings that are still active. */
  realizedMonthlyCents: number;
  /** Unrevoked live share links that have not expired. Live links need the plan. */
  shareLinks: number;
  /** Unrevoked snapshot links that have not expired. They keep working on Free. */
  snapshotLinks: number;
  /** Confirmed finance recipients of the monthly report. */
  financeRecipients: number;
  /** Enabled Teams and Slack alert webhooks. */
  chatIntegrations: number;
  /** Report branding saved on the workspace or its attached MSP account. */
  brandingSet: boolean;
  /** Unrevoked MCP tokens that have not expired. */
  mcpTokens: number;
  meteringConnected: boolean;
};

export type DowngradeItem = {
  key: string;
  title: string;
  /** What happens, in two or three words, for scanning the list. */
  status: string;
  /** How many of this workspace's things it concerns, such as "2 tokens". */
  count?: string;
  text: string;
};

/**
 * "pro": the workspace has a paid plan; list everything that changes when it
 * ends. "free": the plan has ended; list only what is still set up and now
 * paused, so a workspace that never paid sees nothing.
 */
export type DowngradeMode = "pro" | "free";

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

export function downgradeChanges(
  setup: DowngradeSetup,
  mode: DowngradeMode,
): DowngradeItem[] {
  const items: DowngradeItem[] = [];
  const pro = mode === "pro";

  const reclaimUsed =
    setup.reclaimConnected ||
    setup.reclaimPending > 0 ||
    setup.reclaimApproved > 0 ||
    setup.reclaimUndoable > 0 ||
    setup.reclaimPolicies > 0;
  if (reclaimUsed) {
    const parts = ["New reclaim requests and approvals pause."];
    if (setup.reclaimPolicies > 0)
      parts.push(
        setup.reclaimPolicies === 1
          ? "1 automated policy pauses and stays saved."
          : `${setup.reclaimPolicies} automated policies pause and stay saved.`,
      );
    if (setup.reclaimPending > 0)
      parts.push(
        `${plural(setup.reclaimPending, "request")} waiting for approval ${setup.reclaimPending === 1 ? "is" : "are"} cancelled within a day.`,
      );
    if (setup.reclaimApproved > 0)
      parts.push(
        `${plural(setup.reclaimApproved, "approved request")} can still finish.`,
      );
    parts.push(
      setup.reclaimUndoable > 0
        ? `${plural(setup.reclaimUndoable, "removal")} stay${setup.reclaimUndoable === 1 ? "s" : ""} undoable for 14 days, and write access can be disconnected at any time.`
        : "Every removal stays undoable for 14 days, and write access can be disconnected at any time.",
    );
    items.push({
      key: "reclaim",
      status: "Paused, undo kept",
      title: "One-click reclaim",
      text: parts.join(" "),
    });
  }

  if (pro)
    items.push({
      key: "savingsLedger",
      status: "Total stays visible",
      title: "Savings ledger",
      text:
        setup.realizedMonthlyCents > 0
          ? `The full ledger locks. The total of ${fmtMoney(setup.realizedMonthlyCents, setup.currency)}/mo in realized savings stays visible.`
          : "The full ledger locks. The realized savings total stays visible.",
    });

  if (pro)
    items.push({
      key: "rightSizing",
      status: "Summary kept",
      title: "Right-sizing recommendations",
      text: "Per-user recommendations lock. The count and monthly total stay visible.",
    });

  if (pro)
    items.push({
      key: "renewalPlans",
      status: "Reminders stop",
      title: "Renewals",
      text: "The renewal savings plan and the reminder emails 90, 60 and 30 days before each paid renewal stop. Contract dates you track stay.",
    });

  if (
    pro ||
    setup.shareLinks > 0 ||
    setup.snapshotLinks > 0 ||
    setup.financeRecipients > 0
  ) {
    const parts = pro
      ? ["The PDF download and the monthly email to finance stop."]
      : [];
    if (setup.shareLinks > 0)
      parts.push(
        `${plural(setup.shareLinks, "CFO share link")} show${setup.shareLinks === 1 ? "s" : ""} "not found" until Pro is back. You can still revoke ${setup.shareLinks === 1 ? "it" : "them"}.`,
      );
    if (setup.snapshotLinks > 0)
      parts.push(
        `${plural(setup.snapshotLinks, "snapshot link")} keep${setup.snapshotLinks === 1 ? "s" : ""} working until ${setup.snapshotLinks === 1 ? "it expires" : "they expire"}. Revoke ${setup.snapshotLinks === 1 ? "it" : "them"} to stop sharing.`,
      );
    if (setup.financeRecipients > 0)
      parts.push(
        `${plural(setup.financeRecipients, "finance recipient")} stop${setup.financeRecipients === 1 ? "s" : ""} getting the monthly report.`,
      );
    items.push({
      key: "execReport",
      status: "Paused",
      count:
        setup.shareLinks + setup.snapshotLinks > 0
          ? plural(setup.shareLinks + setup.snapshotLinks, "link")
          : undefined,
      title: "Executive report",
      text: parts.join(" "),
    });
  }

  if (setup.chatIntegrations > 0)
    items.push({
      key: "chatAlerts",
      status: "Paused, settings kept",
      count: plural(setup.chatIntegrations, "webhook"),
      title: "Teams, Slack and webhook alerts",
      text: "Teams, Slack and webhook alerts stop until Pro is back. The webhooks stay saved.",
    });

  if (setup.brandingSet)
    items.push({
      key: "whiteLabel",
      status: "Paused, settings kept",
      title: "Report branding",
      text: "Reports show LicenseMeter branding until Pro is back. Your logo, name and colour stay saved.",
    });

  if (setup.mcpTokens > 0)
    items.push({
      key: "mcp",
      status: "Refused",
      count: plural(setup.mcpTokens, "token"),
      title: "MCP server",
      text: `${plural(setup.mcpTokens, "token")} ${setup.mcpTokens === 1 ? "is" : "are"} refused until Pro is back. You can still revoke ${setup.mcpTokens === 1 ? "it" : "them"}.`,
    });

  if (setup.meteringConnected)
    items.push({
      key: "metering",
      status: "Paused",
      title: "Software Metering",
      text: "LicenseMeter stops reading metering results from Intune. The setup is kept and reading resumes after an upgrade.",
    });

  if (pro)
    items.push({
      key: "history24",
      status: "12 months",
      title: "History",
      text: `Charts and exports show ${FREE_HISTORY_MONTHS} months instead of ${FULL_HISTORY_MONTHS}. No snapshot is deleted.`,
    });

  return items;
}
