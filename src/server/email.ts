import { env } from "~/env";
import {
  emailAddressText,
  emailAmount,
  emailAppLink,
  emailButton,
  emailFooterLink,
  emailHeading,
  emailRows,
  emailRule,
  emailShell,
  emailStrong,
  emailText,
  emailTextLink,
  emailWaste,
} from "~/lib/emailLayout";
import { escapeHtml } from "~/lib/html";
import { BACKUP_RETENTION_DAYS } from "~/lib/retention";
import { OpsSafeError } from "~/server/opsError";

/**
 * Outgoing mail via Resend, entirely env-gated: without RESEND_API_KEY and
 * EMAIL_FROM every send is a silent no-op (returns false). No SDK dependency.
 */
export const emailEnabled = (): boolean =>
  Boolean(env.RESEND_API_KEY && env.EMAIL_FROM);

export type EmailArgs = {
  to: string[];
  subject: string;
  html: string;
  /** Sender override (must be on the verified domain); EMAIL_FROM otherwise. */
  from?: string;
  replyTo?: string;
  /** Extra SMTP headers, e.g. List-Unsubscribe. */
  headers?: Record<string, string>;
  /** File attachments; content is base64-encoded. */
  attachments?: { filename: string; content: string }[];
  /**
   * Resend Idempotency-Key: a repeated request with the same key within 24
   * hours is not delivered a second time.
   */
  idempotencyKey?: string;
  /**
   * Resend tags, echoed back in delivery webhooks. Names and values may only
   * hold ASCII letters, digits, underscore and dash.
   */
  tags?: { name: string; value: string }[];
};

/**
 * Sends and returns the provider's message id, the handle that later delivery
 * webhooks refer to. Null when email is not configured.
 */
export const sendEmailWithReceipt = async (
  args: EmailArgs,
): Promise<{ id: string } | null> => {
  if (!emailEnabled()) return null;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      ...(args.idempotencyKey
        ? { "Idempotency-Key": args.idempotencyKey }
        : {}),
    },
    body: JSON.stringify({
      from: args.from ?? env.EMAIL_FROM,
      to: args.to,
      // Tenant display names flow into subjects; strip header-breaking
      // control characters and cap the length.
      subject: args.subject.replace(/[\r\n]+/g, " ").slice(0, 200),
      html: args.html,
      ...(args.replyTo ? { reply_to: args.replyTo } : {}),
      ...(args.headers ? { headers: args.headers } : {}),
      ...(args.attachments ? { attachments: args.attachments } : {}),
      ...(args.tags ? { tags: args.tags } : {}),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new OpsSafeError(`Resend responded ${res.status}`);
  }
  const body = (await res.json().catch(() => null)) as { id?: unknown } | null;
  if (typeof body?.id !== "string" || !body.id) {
    throw new OpsSafeError("Resend response carried no message id");
  }
  return { id: body.id };
};

/** For callers that only need to know whether the mail went out. */
export const sendEmail = async (args: EmailArgs): Promise<boolean> =>
  (await sendEmailWithReceipt(args)) !== null;

/** Workspace invitation: who invited you, where, as what. One click to sign in. */
export const inviteHtml = (args: {
  inviterName: string;
  tenantName: string;
  role: string;
  appUrl: string;
}): string =>
  emailShell({
    baseUrl: args.appUrl,
    title: "You are invited to LicenseMeter",
    preheader: `${args.inviterName} added you to the workspace ${args.tenantName}.`,
    body: `${emailHeading(`${escapeHtml(args.inviterName)} invited you to LicenseMeter`)}
${emailText(`You have been added to the workspace ${emailStrong(args.tenantName)}
as ${emailStrong(args.role)}. LicenseMeter shows which Microsoft 365 licenses
the organization pays for but nobody uses, with read-only access to license
metadata by default, never content.`)}
${emailButton(emailAppLink(args.appUrl, "/app"), "Sign in to LicenseMeter")}`,
    footer: `Sign in with the account that uses this email address. If you did
not expect this invitation, you can ignore this email. Nothing is shared
without signing in.`,
  });

/** One invitation to the shared team of an MSP or Enterprise account. */
export const teamInviteHtml = (args: {
  inviterName: string;
  role: string;
  appUrl: string;
}): string =>
  emailShell({
    baseUrl: args.appUrl,
    title: "You are invited to a LicenseMeter team",
    preheader: `${args.inviterName} added you to their LicenseMeter team.`,
    body: `${emailHeading(`${escapeHtml(args.inviterName)} invited you to their LicenseMeter team`)}
${emailText(`You have been added as ${emailStrong(args.role)}. One sign-in opens
every workspace the team looks after. LicenseMeter shows which Microsoft 365
licenses an organization pays for but nobody uses.`)}
${emailButton(emailAppLink(args.appUrl, "/app"), "Sign in to LicenseMeter")}`,
    footer: `Sign in with the account that uses this email address. If you did
not expect this invitation, you can ignore this email. Nothing is shared
without signing in.`,
  });

const noticeShell = (args: {
  appUrl: string;
  /** Plain text, for the document title. */
  title: string;
  heading: string;
  body: string;
  cta: { href: string; label: string };
  footer: string;
}): string =>
  emailShell({
    baseUrl: args.appUrl,
    title: args.title,
    body: `${emailHeading(args.heading)}
${emailText(args.body)}
${emailButton(args.cta.href, args.cta.label)}`,
    footer: args.footer,
  });

/** To owners/admins: a colleague on the workspace's domain asked to get in. */
export const joinRequestHtml = (args: {
  requesterEmail: string;
  tenantName: string;
  appUrl: string;
}): string =>
  noticeShell({
    appUrl: args.appUrl,
    title: "A colleague asked to join your workspace",
    heading: `${emailAddressText(args.requesterEmail)} asked to join ${escapeHtml(args.tenantName)}`,
    body: `${emailStrong(args.requesterEmail)} signed in from your Microsoft tenant or with a verified company
    email and requested access to the workspace ${emailStrong(args.tenantName)}.
    Nothing is shared until an owner or admin approves the request. Approved
    people start as viewer: read-only dashboards, findings and exports. In
    LicenseMeter, choose this workspace and open Settings &gt; Members &gt; Access requests.`,
    cta: {
      href: emailAppLink(args.appUrl, "/app/settings#access-requests"),
      label: "Review the request",
    },
    footer: `You get this because you are an owner or admin of this workspace.
    Owners can change who can join under Settings, Members.`,
  });

/**
 * To the other owners and admins: a reclaim request waits for approval. It
 * names nobody, neither the users nor the requester; approval happens only
 * in the app, never from the email.
 */
export const reclaimRequestHtml = (args: {
  tenantName: string;
  users: number;
  seats: number;
  /** Formatted monthly amount, e.g. "€1,234". */
  monthly: string;
  requestPath: string;
  appUrl: string;
}): string =>
  noticeShell({
    appUrl: args.appUrl,
    title: "A license reclaim waits for your approval",
    heading: `License reclaim waiting for approval in ${escapeHtml(args.tenantName)}`,
    body: `An admin of ${emailStrong(args.tenantName)} asked to remove ${emailStrong(
      `${args.seats} license${args.seats === 1 ? "" : "s"}`,
    )} from ${args.users} user${args.users === 1 ? "" : "s"}, worth
    ${emailStrong(args.monthly)} a month. Nothing changes in Microsoft 365 until
    a different owner or admin approves the request in LicenseMeter.`,
    cta: {
      href: emailAppLink(args.appUrl, args.requestPath),
      label: "Review the request",
    },
    footer: `You get this because you are an owner or admin of this workspace
    and reclaim requests need a second person to approve them.`,
  });

/** To owners/admins: a colleague joined automatically by company email. */
export const domainJoinedHtml = (args: {
  memberEmail: string;
  tenantName: string;
  appUrl: string;
}): string =>
  noticeShell({
    appUrl: args.appUrl,
    title: "A colleague joined your workspace",
    heading: `${emailAddressText(args.memberEmail)} joined ${escapeHtml(args.tenantName)}`,
    body: `${emailStrong(args.memberEmail)} signed in with a verified company email
    and joined the workspace ${emailStrong(args.tenantName)} as viewer: read-only
    dashboards, findings and exports. You can change the role or remove the
    member in Settings.`,
    cta: {
      href: emailAppLink(args.appUrl, "/app/settings"),
      label: "Open members",
    },
    footer: `You get this because this workspace lets colleagues join
    automatically. Owners can change that under Settings, Members.`,
  });

/** To the requester: an owner or admin approved the access request. */
export const joinApprovedHtml = (args: {
  tenantName: string;
  appUrl: string;
}): string =>
  noticeShell({
    appUrl: args.appUrl,
    title: "Your access request was approved",
    heading: `You now have access to ${escapeHtml(args.tenantName)}`,
    body: `Your request to join the workspace ${emailStrong(args.tenantName)} was
    approved. You have viewer access: read-only dashboards, findings and
    exports. Sign in and pick the workspace from the switcher in the sidebar.`,
    cta: {
      href: emailAppLink(args.appUrl, "/app"),
      label: "Open LicenseMeter",
    },
    footer: `You get this because you asked to join this workspace. If that was
    not you, you can ignore this email.`,
  });

/** To the requester: a declined request is final, but an owner can invite later. */
export const joinDeclinedHtml = (args: {
  tenantName: string;
  appUrl: string;
}): string =>
  noticeShell({
    appUrl: args.appUrl,
    title: "Your access request was declined",
    heading: `Your request to join ${escapeHtml(args.tenantName)} was declined`,
    body: `An owner or admin declined your access request. You do not have access
    to this company workspace. If this was unexpected, ask your company’s LicenseMeter owner or IT team for an invitation. Signing in again
    does not submit another request.`,
    cta: {
      href: emailAppLink(args.appUrl, "/app"),
      label: "View request status",
    },
    footer: `You get this because you requested access to this workspace.`,
  });

/**
 * To a shared notification address an owner or admin added: the confirmation
 * proves that somebody reading that mailbox agreed to receive the workspace
 * email, which no membership vouches for here.
 */
export const notificationAddressHtml = (args: {
  tenantName: string;
  /** Public confirm page; carries the one-use token, so never a link into /app. */
  confirmUrl: string;
  appUrl: string;
  hours: number;
}): string =>
  emailShell({
    baseUrl: args.appUrl,
    title: "Confirm this address for LicenseMeter",
    preheader: `Confirm that ${args.tenantName} may send its LicenseMeter email here.`,
    body: `${emailHeading("Confirm this address for LicenseMeter")}
${emailText(`An administrator of the workspace ${emailStrong(args.tenantName)} asked
LicenseMeter to send that workspace's email to this address, on top of the
owners and admins who already receive it.`)}
${emailText(`Those emails can contain account names and license costs, so everyone
who reads this mailbox will see them.`)}
${emailText(
  `Opening the link changes nothing: you confirm on the page it opens. The link
expires in ${args.hours} hours and works once.`,
  { size: "small" },
)}
${emailButton(escapeHtml(args.confirmUrl), "Confirm this address")}`,
    footer: `If you did not expect this, ignore this email and nothing is sent
here. Ask whoever runs ${escapeHtml(args.tenantName)} in your organization if
you are unsure. Never forward this email.`,
  });

/**
 * "N new findings since last week (+X/mo). M reclaimed (Y/mo)." The
 * money figures arrive pre-formatted. Zero-count parts degrade gracefully.
 */
const deltaBlock = (delta: {
  newCount: number;
  newImpact: string;
  resolvedCount: number;
  resolvedImpact: string;
}): string => {
  const fresh =
    delta.newCount > 0
      ? `<strong>${delta.newCount} new finding${delta.newCount === 1 ? "" : "s"} since last week (${emailAmount(`+${delta.newImpact}/mo`)}).</strong>`
      : "No new findings since last week.";
  const resolved =
    delta.resolvedCount > 0
      ? ` ${delta.resolvedCount} reclaimed (${emailAmount(`${delta.resolvedImpact}/mo`)}).`
      : "";
  return emailText(`${fresh}${resolved}`, { tone: "ink", size: "lead" });
};

/** Pre-composed plain-text line (renewal, AI spend) set off by a hairline rule. */
const lineBlock = (line: string): string =>
  `${emailRule()}${emailText(escapeHtml(line), { tone: "ink" })}`;

/** The reverse trial's line in the weekly digest, with its one link. */
export type DigestTrialLine = { text: string; path: string; label: string };

const trialLineBlock = (line: DigestTrialLine, appUrl: string): string =>
  `${emailRule()}${emailText(
    `${escapeHtml(line.text)} ${emailTextLink(emailAppLink(appUrl, line.path), line.label)}`,
    { tone: "ink" },
  )}`;

/** "Monthly spend X, waste Y, N open findings": the standing totals. */
const totalsBlock = (args: {
  monthlySpend: string;
  monthlyWaste: string;
  openFindings: number;
}): string =>
  emailText(
    `Monthly spend ${emailStrong(args.monthlySpend)} &middot;
    waste ${emailWaste(args.monthlyWaste)} &middot;
    ${args.openFindings} open finding${args.openFindings === 1 ? "" : "s"}`,
  );

/** Per-recipient footer of the scheduled emails: why, and how to stop them. */
export type EmailFooter = {
  /** Workspace the recipient administers. */
  workspaceName: string;
  /** "weekly digest" or "monthly report". */
  emailLabel: string;
  /** Personal one-click unsubscribe link for exactly this email type. */
  unsubscribeUrl: string;
  /** Page with the personal email toggles. */
  settingsUrl: string;
  /** The workspace's shared address: no membership, so the reason differs. */
  shared?: boolean;
};

const footerBlock = (footer: EmailFooter): string =>
  `${
    footer.shared
      ? `You get this because this address was added to ${escapeHtml(footer.workspaceName)} as a shared notification address.`
      : `You get this because you are an admin of ${escapeHtml(footer.workspaceName)}.`
  }<br>
${emailFooterLink(escapeHtml(footer.unsubscribeUrl), `Unsubscribe from the ${footer.emailLabel}`)}
&nbsp;&middot;&nbsp;
${emailFooterLink(escapeHtml(footer.settingsUrl), "Manage email settings")}`;

/** The weekly digest. Leads with the 7-day delta, then the standing totals. */
export const digestHtml = (args: {
  tenantName: string;
  currency: string;
  monthlySpend: string;
  monthlyWaste: string;
  openFindings: number;
  topFindings: { title: string; impact: string }[];
  appUrl: string;
  /** 7-day delta shown above the standing totals. */
  delta?: {
    newCount: number;
    newImpact: string;
    resolvedCount: number;
    resolvedImpact: string;
  };
  /** Pre-composed line for right-sizing findings introduced on launch day. */
  newlyIncludedLine?: string;
  /** Pre-composed renewal-window line; omitted when no renewal is near. */
  renewalLine?: string;
  /** Pre-composed AI API spend line; omitted when no spend rows exist. */
  aiSpendLine?: string;
  /** The reverse trial's line; omitted outside the trial. */
  trialLine?: DigestTrialLine;
  footer: EmailFooter;
}): string =>
  emailShell({
    baseUrl: args.appUrl,
    title: `License waste: ${args.tenantName}`,
    body: `${emailHeading(`License waste: ${escapeHtml(args.tenantName)}`)}
${args.delta ? deltaBlock(args.delta) : ""}
${args.newlyIncludedLine ? lineBlock(args.newlyIncludedLine) : ""}
${args.aiSpendLine ? lineBlock(args.aiSpendLine) : ""}
${totalsBlock(args)}
${emailRows(args.topFindings.map((f) => ({ label: f.title, value: `${f.impact}/mo` })))}
${args.renewalLine ? lineBlock(args.renewalLine) : ""}
${args.trialLine ? trialLineBlock(args.trialLine, args.appUrl) : ""}
${emailButton(emailAppLink(args.appUrl, "/app/findings"), "Open the findings")}`,
    footer: footerBlock(args.footer),
  });

/**
 * Weekly all-clear: sent instead of going silent when a recently synced
 * tenant has zero open findings, the moment the product proved its value.
 */
export const allClearHtml = (args: {
  tenantName: string;
  /** Reclaimed entries recorded in the last 7 days; the line is omitted when 0. */
  resolvedCount: number;
  resolvedImpact: string;
  renewalLine?: string;
  /** Pre-composed AI API spend line; omitted when no spend rows exist. */
  aiSpendLine?: string;
  /** The reverse trial's line; omitted outside the trial. */
  trialLine?: DigestTrialLine;
  appUrl: string;
  footer: EmailFooter;
}): string =>
  emailShell({
    baseUrl: args.appUrl,
    title: `All clear: ${args.tenantName}`,
    body: `${emailHeading(`All clear: ${escapeHtml(args.tenantName)}`)}
${emailText("No open findings. Nothing new leaked this week.", { tone: "ink", size: "lead" })}
${
  args.resolvedCount > 0
    ? emailText(
        `${args.resolvedCount} saving${args.resolvedCount === 1 ? "" : "s"} confirmed in the last 7 days (${escapeHtml(args.resolvedImpact)}/mo reclaimed).`,
      )
    : ""
}
${args.renewalLine ? lineBlock(args.renewalLine) : ""}
${args.aiSpendLine ? lineBlock(args.aiSpendLine) : ""}
${args.trialLine ? trialLineBlock(args.trialLine, args.appUrl) : ""}
${emailButton(emailAppLink(args.appUrl, "/app/findings"), "Open LicenseMeter")}`,
    footer: footerBlock(args.footer),
  });

/**
 * Cover note for the monthly PDF report: one line of standing totals,
 * the attached report does the talking.
 */
export const reportHtml = (args: {
  tenantName: string;
  monthlySpend: string;
  monthlyWaste: string;
  openFindings: number;
  appUrl: string;
  footer: EmailFooter;
}): string =>
  emailShell({
    baseUrl: args.appUrl,
    title: `Monthly report: ${args.tenantName}`,
    body: `${emailHeading(`Monthly report: ${escapeHtml(args.tenantName)}`)}
${totalsBlock(args)}
${emailText("The full report is attached as PDF: board-ready, with every finding priced.", { tone: "ink" })}
${emailButton(emailAppLink(args.appUrl, "/app"), "Open LicenseMeter")}`,
    footer: footerBlock(args.footer),
  });

/**
 * Immediate alert when a sync inserts new offboarding-leak findings: seats
 * that keep billing after the user was disabled or removed. The wording stays
 * careful on purpose. A first scan reports leaks that are months old, so the
 * figure is an estimate from the price book, not a measured bill increase,
 * and a finding is a license to review, not a distinct person. With
 * "requested" the same figures are framed as a summary an admin asked for,
 * because no sync ran for it.
 */
export const leakAlertHtml = (args: {
  tenantName: string;
  leakCount: number;
  totalImpact: string;
  /** Highest cost first, at most ten; the rest is the omitted subtotal. */
  items: { title: string; impact: string }[];
  shownImpact: string;
  omittedCount: number;
  omittedImpact: string;
  /** Findings that add nothing to the estimate. */
  zeroCount: number;
  appUrl: string;
  /** Asked for in Settings instead of triggered by a sync. */
  requested?: boolean;
}): string =>
  emailShell({
    baseUrl: args.appUrl,
    title: `Potential license leaks: ${args.tenantName}`,
    body: `${emailHeading(`Potential license leaks: ${escapeHtml(args.tenantName)}`)}
${emailText(`${
  args.requested
    ? `You asked for this summary of ${args.leakCount} open finding${args.leakCount === 1 ? "" : "s"} involving`
    : `The latest sync detected ${args.leakCount} finding${args.leakCount === 1 ? "" : "s"} involving`
}
licenses associated with disabled accounts or application accounts without a
matching directory user. Combined estimated monthly impact:
${emailWaste(`${args.totalImpact}/mo`)}. Review each finding before reclaiming
licenses. Findings are not a count of distinct people.`)}
${emailText(
  `${
    args.requested
      ? `These findings are open right now and may have existed for months.`
      : `Newly detected findings may reflect existing issues, especially on a first
scan.`
  } This is not a measured increase in your bill. Estimates depend on your
price book and are not confirmed savings. Highest-cost findings appear first.`,
  { size: "small" },
)}
${emailRows(args.items.map((f) => ({ label: f.title, value: `${f.impact}/mo` })))}
${emailText(
  `${args.items.length} displayed finding${args.items.length === 1 ? "" : "s"}: ${escapeHtml(args.shownImpact)}/mo estimated.`,
  { tone: "ink", size: "small" },
)}
${
  args.omittedCount > 0
    ? emailText(
        `${args.omittedCount} additional finding${args.omittedCount === 1 ? "" : "s"}: ${escapeHtml(args.omittedImpact)}/mo estimated. View them in the app.`,
        { size: "small" },
      )
    : ""
}
${
  args.zeroCount > 0
    ? emailText(
        `${args.zeroCount} finding${args.zeroCount === 1 ? "" : "s"} currently contribute${args.zeroCount === 1 ? "s" : ""} zero to this estimate. Check the price book: zero may mean a free license or missing pricing.`,
        { size: "small" },
      )
    : ""
}
${emailButton(emailAppLink(args.appUrl, "/app/findings"), "Open the findings")}`,
    footer: args.requested
      ? `An admin of this workspace asked for this email in
${emailFooterLink(emailAppLink(args.appUrl, "/app/settings"), "Settings")}. No email setting was changed.`
      : `Immediate alert for new offboarding leaks. Turn these off in
${emailFooterLink(emailAppLink(args.appUrl, "/app/settings"), "Settings")}.`,
  });

/**
 * Workspace-deleted notice to the remaining owners/admins. Essential
 * transactional mail: no unsubscribe, sent once on an irreversible deletion so
 * other admins are not surprised that the data is gone.
 */
export const workspaceDeletedHtml = (args: {
  tenantName: string;
  /** Who triggered the deletion; shown so admins know it was a human action. */
  actor: string;
  appUrl: string;
}): string =>
  emailShell({
    baseUrl: args.appUrl,
    title: `Workspace deleted: ${args.tenantName}`,
    body: `${emailHeading(`Workspace deleted: ${escapeHtml(args.tenantName)}`)}
${emailText(`The LicenseMeter workspace ${emailStrong(args.tenantName)} was
deleted by ${emailStrong(args.actor)}. Every synced record (users, findings,
prices, history) has been removed from the live database. Copies in the
database provider's daily backups expire after ${BACKUP_RETENTION_DAYS} days.`)}
${emailText("If this was not expected, reply to this email and we will help.")}`,
    footer: "A required notice about your workspace. Not a marketing email.",
  });

/**
 * Renewal reminder 90, 60 or 30 days before one paid renewal: when it renews,
 * the last day to change the seat count, and what the renewal savings plan
 * recommends. Every figure arrives pre-formatted; the calendar file with the
 * same plan rides along as an attachment.
 */
export const renewalAlertHtml = (args: {
  tenantName: string;
  vendor: string;
  label: string;
  /** "Contract" or "Subscription". */
  kind: string;
  /** "renews in 60 days", "renews tomorrow". Plain text. */
  when: string;
  renewalDate: string;
  noticeDate: string;
  /** The notice deadline is already behind us. */
  noticePassed: boolean;
  /** Label and figure rows of the plan: paid, active, renew at, cut. */
  rows: { label: string; value: string }[];
  /** "Cut 12 seats and save €4,032 a year." or a confirm line. Plain text. */
  verdict: string;
  /** Per-user activity is hidden, so the cut is a floor. */
  estimate: boolean;
  appUrl: string;
  footer: EmailFooter;
}): string =>
  emailShell({
    baseUrl: args.appUrl,
    title: `${args.vendor} renewal: ${args.label}`,
    preheader: `${args.label} ${args.when}. ${args.verdict}`,
    body: `${emailHeading(`${escapeHtml(args.label)} ${escapeHtml(args.when)}`)}
${emailText(`${escapeHtml(args.vendor)} ${escapeHtml(args.kind.toLowerCase())} in
${emailStrong(args.tenantName)}, renewing on ${emailStrong(args.renewalDate)}.
${
  args.noticePassed
    ? `The notice deadline (${escapeHtml(args.noticeDate)}) has passed, so the seat count may already be fixed for this term.`
    : `Decide on the seat count by ${emailStrong(args.noticeDate)}.`
}`)}
${emailText(escapeHtml(args.verdict), { tone: "ink", size: "lead" })}
${emailRows(args.rows)}
${
  args.estimate
    ? emailText(
        "Conservative estimate: per-user activity is hidden in this workspace, so more seats may be reclaimable.",
        { size: "small" },
      )
    : ""
}
${emailText("The attached calendar file (.ics) puts the decision date and the renewal on your calendar.", { size: "small" })}
${emailButton(emailAppLink(args.appUrl, "/app/renewals"), "Open the renewal plan")}`,
    footer: footerBlock(args.footer),
  });

/**
 * To a finance recipient an owner or admin added for the monthly executive
 * report. The confirmation proves that somebody reading that mailbox agreed
 * to receive it; nothing is sent there before.
 */
export const reportRecipientVerifyHtml = (args: {
  tenantName: string;
  /** Public confirm page; carries the one-use token, so never a link into /app. */
  confirmUrl: string;
  appUrl: string;
  hours: number;
  savings?: boolean;
}): string => {
  const title = args.savings
    ? "Confirm the monthly savings report"
    : "Confirm the monthly executive report";
  const details = args.savings
    ? "monthly savings report, a PDF with realized license savings and remaining waste."
    : "monthly executive savings report: a one-page PDF with license spend, open waste, realized savings and the renewal actions due in the next 90 days.";
  return emailShell({
    baseUrl: args.appUrl,
    title,
    preheader: `Confirm that ${args.tenantName} may send you its ${args.savings ? "monthly savings report" : "monthly executive report"}.`,
    body: `${emailHeading(title)}
${emailText(`An administrator of ${emailStrong(args.tenantName)} asked LicenseMeter
to email this address the workspace's ${details} It names no employees.`)}
${emailText(
  `Opening the link changes nothing: you confirm on the page it opens. The link
expires in ${args.hours} hours and works once. Every report carries a one-click
unsubscribe link.`,
  { size: "small" },
)}
${emailButton(escapeHtml(args.confirmUrl), "Confirm and receive the report")}`,
    footer: `If you did not expect this, ignore this email and nothing is sent
here. Never forward this email.`,
  });
};

/**
 * The monthly executive report to a confirmed finance recipient: a short
 * cover note with the headline figures, the one-page PDF attached. The
 * recipient has no LicenseMeter account, so the footer carries only their own
 * unsubscribe link, never a link into the app.
 */
export const execReportHtml = (args: {
  tenantName: string;
  /** The run date, "1 December 2026": the figures are as of that day. */
  asOf: string;
  /** Label and pre-formatted figure rows: spend, waste, savings, renewals. */
  rows: { label: string; value: string }[];
  appUrl: string;
  unsubscribeUrl: string;
}): string =>
  emailShell({
    baseUrl: args.appUrl,
    title: `Executive savings report: ${args.tenantName}`,
    preheader: `${args.tenantName}: the one-page executive savings report as of ${args.asOf}.`,
    body: `${emailHeading(`Executive savings report: ${escapeHtml(args.tenantName)}`)}
${emailText(`The one-page report as of ${escapeHtml(args.asOf)} is attached as PDF.`, { tone: "ink" })}
${emailRows(args.rows)}
${emailText("Figures are monthly unless marked otherwise and come from the workspace's license data. The report names no employees.", { size: "small" })}`,
    footer: `You get this because an administrator of ${escapeHtml(args.tenantName)}
added this address for the monthly executive report and it was confirmed from
this mailbox.<br>
${emailFooterLink(escapeHtml(args.unsubscribeUrl), "Unsubscribe from the executive report")}`,
  });

/**
 * The reverse trial emails: start, a few days left, last day, ended. Short,
 * plain and factual. Every one carries the way to buy Pro, the extension
 * (or why there is none) and the support address.
 */
export const trialEmailHtml = (args: {
  heading: string;
  preheader: string;
  /** Plain-text paragraphs, escaped here. */
  paragraphs: string[];
  primary: { path: string; label: string };
  secondary?: { path: string; label: string };
  supportEmail: string;
  appUrl: string;
  footer: EmailFooter;
}): string =>
  emailShell({
    baseUrl: args.appUrl,
    title: args.heading,
    preheader: args.preheader,
    body: `${emailHeading(escapeHtml(args.heading))}
${args.paragraphs.map((p) => emailText(escapeHtml(p))).join("\n")}
${emailButton(emailAppLink(args.appUrl, args.primary.path), args.primary.label)}
${args.secondary ? emailText(emailTextLink(emailAppLink(args.appUrl, args.secondary.path), args.secondary.label)) : ""}
${emailText(
  `Questions? Reply to this email or write to <a href="mailto:${escapeHtml(args.supportEmail)}" style="color:inherit">${escapeHtml(args.supportEmail)}</a>.`,
  { size: "small" },
)}`,
    footer: footerBlock(args.footer),
  });
