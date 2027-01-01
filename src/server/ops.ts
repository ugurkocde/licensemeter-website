import { and, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { after } from "next/server";

import { env } from "~/env";
import { db } from "~/server/db";
import { opsAlerts, tenants } from "~/server/db/schema";
import { emailEnabled, sendEmail } from "~/server/email";
import { OPS_ALERT_TAG } from "~/server/emailDeliveryPolicy";
import { withoutQueryParams } from "~/server/opsError";

/**
 * Ops alerts may carry workspace IDs, counts and workspace or organization
 * display names (organization data for the owner only). They never carry
 * personal data such as person names, emails or UPNs. For uncontrolled text
 * such as provider errors and crash messages, email-shaped values
 * (UPNs included) and the bound parameters Drizzle appends to a failed query
 * are replaced before anything is logged, posted or emailed.
 */
// The lookbehind anchors a match at the start of a run of address characters,
// which keeps the scan linear on long text without an "@".
const EMAIL_PATTERN =
  /(?<![A-Za-z0-9._%+'#-])[A-Za-z0-9._%+'#-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
/**
 * Drizzle's "params:" line holds the bound values verbatim, and a value can
 * span lines and imitate anything, a stack frame included. No boundary after
 * it can be trusted, so everything from "params:" to the end of the text goes
 * (fail closed). The crash handler keeps stack frames by rebuilding query
 * errors from their structured fields first (instrumentation.ts).
 */
const QUERY_PARAMS_PATTERN = /(^|\n)([ \t]*params:)[\s\S]*$/i;
export const redactForOps = (s: string): string =>
  s
    .replace(QUERY_PARAMS_PATTERN, "$1$2 <redacted>")
    .replace(EMAIL_PATTERN, "<email>");

const escapeHtml = (s: string): string =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

const WORKSPACE_PATTERN =
  /\bworkspace ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/gi;
type WorkspaceFacts = { name: string | null; tid: string | null };

const sanitizeWorkspaceName = (name: string): string =>
  redactForOps(name).replace(/\s+/g, " ").trim().slice(0, 80).trimEnd();

export const labelWorkspaces = (
  text: string,
  known: ReadonlyMap<string, WorkspaceFacts>,
): { text: string; ids: string[] } => {
  const workspaces = new Map(
    Array.from(known, ([id, facts]) => [id.toLowerCase(), facts] as const),
  );
  const context = new Map<string, string>();
  const labelled = text.replace(
    WORKSPACE_PATTERN,
    (match: string, id: string) => {
      const key = id.toLowerCase();
      const workspace = workspaces.get(key);
      const name = sanitizeWorkspaceName(workspace?.name ?? "");
      if (!name) return match;
      if (!context.has(key)) {
        context.set(
          key,
          `workspace ${id}${workspace?.tid ? ` · tenant ${workspace.tid}` : ""}`,
        );
      }
      return name;
    },
  );
  return { text: labelled, ids: [...context.values()] };
};

// System scope: alert labels and deduplication can span multiple workspaces.
const loadWorkspaces = async (
  text: string,
): Promise<Map<string, WorkspaceFacts>> => {
  try {
    const ids = [
      ...new Set(
        Array.from(text.matchAll(WORKSPACE_PATTERN), (match) =>
          match[1]!.toLowerCase(),
        ),
      ),
    ];
    if (!ids.length) return new Map();
    const rows = await db
      .select({ id: tenants.id, name: tenants.name, tid: tenants.tid })
      .from(tenants)
      .where(inArray(tenants.id, ids));
    return new Map(rows.map(({ id, name, tid }) => [id, { name, tid }]));
  } catch {
    console.error("[ops] workspace name lookup failed");
    return new Map();
  }
};

export type NotifyOptions = {
  /** Unhandled request errors have a separate email opt-in. */
  rawError?: true;
  /** Console log level. Defaults to error. */
  logLevel?: "error" | "info";
  /** Dedup key: identical keys within the cooldown are suppressed and counted. */
  key?: string;
  /** Cooldown window in ms; only meaningful together with key. */
  cooldownMs?: number;
  /** Count this keyed event for a later digest without notifying immediately. */
  countForDigest?: boolean;
  /** Longer context (stack excerpt, commit) shown in the email body only. */
  detail?: string;
  /** Email subject override; defaults to "LicenseMeter alert: <text>". */
  subject?: string;
  /** Facts already available to the caller for one workspace. */
  workspace?: { id: string; name?: string | null; tid?: string | null };
};

/**
 * Operational alerting, fan-out to whatever is configured:
 * - ALERT_WEBHOOK_URL (Teams/Slack incoming webhook, {text} payload)
 * - ALERT_EMAIL via Resend (requires RESEND_API_KEY + EMAIL_FROM)
 * DB-backed cooldown dedup keeps incident storms from flooding either channel.
 * Never throws: alerting must not take down the thing it alerts about.
 */
// System scope: alert deduplication is shared across workspaces.
export const notifyOps = (
  text: string,
  opts: NotifyOptions = {},
): Promise<void> => {
  const delivery = deliver(redactForOps(text), {
    ...opts,
    key: opts.key === undefined ? undefined : redactForOps(opts.key),
    detail: opts.detail === undefined ? undefined : redactForOps(opts.detail),
    subject:
      opts.subject === undefined ? undefined : redactForOps(opts.subject),
    workspace: opts.workspace && {
      ...opts.workspace,
      name:
        typeof opts.workspace.name === "string"
          ? redactForOps(opts.workspace.name)
          : opts.workspace.name,
    },
  });
  // Most callers fire and forget. Once the response is sent the platform
  // suspends the function, so a bare promise dies mid-flight (Resend and the
  // dedup query then time out). after() keeps the invocation alive until the
  // alert is out. Outside a request scope (tests, scripts) it throws and the
  // promise simply runs on its own.
  try {
    after(delivery);
  } catch {
    // no request scope
  }
  return delivery;
};

const isProductionDeployment = () =>
  process.env.NODE_ENV === "production" &&
  (!process.env.VERCEL_ENV || process.env.VERCEL_ENV === "production");

const alertChannels = () => ({
  webhook: Boolean(env.ALERT_WEBHOOK_URL),
  email: Boolean(env.ALERT_EMAIL) && emailEnabled(),
});

// Use fresh rows because the old keys counted only suppressed alerts.
const digestKey = (key: string) => `daily-digest:${key}`;

const countDigestEvent = async (key: string): Promise<void> => {
  try {
    await db
      .insert(opsAlerts)
      .values({
        key: digestKey(key),
        lastSentAt: new Date(0),
        suppressedCount: 1,
      })
      .onConflictDoUpdate({
        target: opsAlerts.key,
        set: { suppressedCount: sql`${opsAlerts.suppressedCount} + 1` },
      });
  } catch (err) {
    console.error("[ops] digest count failed", withoutQueryParams(err));
  }
};

const demoDigestRow = () => eq(opsAlerts.key, digestKey("demo-session"));

const claimDemoOpenDigest = async () => {
  // Use the scheduled UTC boundary so cron jitter cannot skip a day.
  const windowStart = sql`date_bin('24 hours', now(), '2000-01-01 05:00:00+00'::timestamptz)`;
  // Lock the row before reading its count. A concurrent open is either in
  // this claim or increments the reset counter for the next digest.
  const pending = db.$with("pending").as(
    db
      .select({
        key: opsAlerts.key,
        count: opsAlerts.suppressedCount,
        lastSentAt: opsAlerts.lastSentAt,
      })
      .from(opsAlerts)
      .where(
        and(
          demoDigestRow(),
          gt(opsAlerts.suppressedCount, 0),
          lt(opsAlerts.lastSentAt, windowStart),
        ),
      )
      .for("update"),
  );
  const [claimed] = await db
    .with(pending)
    .update(opsAlerts)
    .set({ lastSentAt: windowStart, suppressedCount: 0 })
    .from(pending)
    .where(eq(opsAlerts.key, pending.key))
    .returning({
      count: pending.count,
      previousSentAt: pending.lastSentAt,
      claimedWindow: opsAlerts.lastSentAt,
    });
  return claimed;
};

export const sendDemoOpenDigest = async (): Promise<void> => {
  if (!isProductionDeployment()) return;
  const channels = alertChannels();
  if (!channels.webhook && !channels.email) return;

  const claimed = await claimDemoOpenDigest().catch((err: unknown) => {
    console.error("[ops] digest claim failed", withoutQueryParams(err));
  });
  if (!claimed) return;

  const { count, previousSentAt, claimedWindow } = claimed;
  const period =
    previousSentAt.getTime() === 0 ? "tracking began" : "the last digest";
  const summary = `opened ${count} ${count === 1 ? "time" : "times"} since ${period}`;
  const accepted = await sendToChannels(
    `Demo workspace ${summary}`,
    "",
    { subject: `LicenseMeter: demo workspace ${summary}`, digest: true },
    channels,
  );
  if (accepted) return;

  console.error("[ops] digest delivery failed");
  try {
    // Add to new opens and leave a newer window claim intact.
    await db
      .update(opsAlerts)
      .set({
        suppressedCount: sql`${opsAlerts.suppressedCount} + ${count}`,
        lastSentAt: sql`case
          when ${opsAlerts.lastSentAt} = ${claimedWindow.toISOString()}::timestamptz
          then ${previousSentAt.toISOString()}::timestamptz
          else ${opsAlerts.lastSentAt}
        end`,
      })
      .where(demoDigestRow());
  } catch (err) {
    console.error("[ops] digest count restore failed", withoutQueryParams(err));
  }
};

const ALERT_WINDOW_MS = 15 * 60_000;
const MAX_ALERT_SENDS = 10;
const MAX_LOCAL_KEYS = 256;
type SendSlot = { at: number };
let alertSends: SendSlot[] = [];
/**
 * Per-instance cooldowns, recorded on every keyed send (database or
 * fallback path), so switching paths mid-incident cannot repeat an alert.
 */
const localCooldowns = new Map<
  string,
  { expiresAt: number; suppressedCount: number }
>();

/**
 * Reserves send slots synchronously, before any await, so concurrent alerts
 * cannot overshoot the cap. Returns a release for paths that end up not
 * sending, or null when the cap is reached.
 */
const reserveAlertSends = (count: number): (() => void) | null => {
  const now = Date.now();
  alertSends = alertSends.filter((slot) => slot.at > now - ALERT_WINDOW_MS);
  if (alertSends.length + count > MAX_ALERT_SENDS) {
    console.error("[ops] instance alert send limit reached");
    return null;
  }
  const slots = Array.from({ length: count }, () => ({ at: now }));
  alertSends.push(...slots);
  return () => {
    alertSends = alertSends.filter((slot) => !slots.includes(slot));
  };
};

const deliver = async (text: string, opts: NotifyOptions): Promise<void> => {
  // Keyed info notices are also deduplicated in the logs, where teams
  // without an ops delivery channel still see them.
  const dedupInfo =
    opts.logLevel === "info" &&
    Boolean(opts.key && opts.cooldownMs) &&
    !opts.countForDigest;
  if (opts.logLevel === "info") {
    if (!dedupInfo) console.info(`[ops] ${text}`);
  } else {
    console.error(`[ops] ${text}`);
  }

  // Only production deployments send to Teams, Slack or email.
  const production = isProductionDeployment();
  if (!production && !dedupInfo) return;
  if (opts.countForDigest) {
    if (opts.key) return countDigestEvent(opts.key);
    console.error("[ops] digest event requires a key");
    return;
  }

  const channels = alertChannels();
  if (opts.rawError && env.OPS_ERROR_EMAIL_ENABLED !== "true")
    channels.email = false;
  if (!dedupInfo && !channels.webhook && !channels.email) return;

  const channelCount = Number(channels.webhook) + Number(channels.email);
  const release = reserveAlertSends(channelCount);
  if (!release) return;

  let suffix = "";
  if (opts.key && opts.cooldownMs) {
    const key = opts.key;
    const now = Date.now();
    const local = localCooldowns.get(key);
    for (const [k, entry] of localCooldowns) {
      if (entry.expiresAt <= now) localCooldowns.delete(k);
    }
    let suppressed = 0;
    let outcome: "send" | "suppressed" | "unavailable";
    try {
      // Single atomic upsert: the row is claimed (last_sent_at reset, the
      // suppressed counter zeroed) only when the cooldown has elapsed;
      // otherwise the conflict branch changes nothing and RETURNING yields no
      // row, so concurrent callers cannot both win. The subselect in
      // RETURNING sees the pre-statement snapshot, i.e. the count suppressed
      // since the previous alert.
      const cooldownSeconds = opts.cooldownMs / 1000;
      const claimed = await db
        .insert(opsAlerts)
        .values({ key, lastSentAt: new Date(), suppressedCount: 0 })
        .onConflictDoUpdate({
          target: opsAlerts.key,
          set: { lastSentAt: new Date(), suppressedCount: 0 },
          setWhere: sql`${opsAlerts.lastSentAt} < now() - make_interval(secs => ${cooldownSeconds}::double precision)`,
        })
        .returning({
          previousSuppressed: sql<number>`coalesce((select o.suppressed_count from ${opsAlerts} o where o.key = ${key}), 0)`,
        });
      const row = claimed[0];
      outcome = row ? "send" : "suppressed";
      if (row) suppressed += Number(row.previousSuppressed);
    } catch {
      // Fail closed: without the shared ledger, the local cooldown decides.
      console.error("[ops] dedup bookkeeping failed");
      outcome = "unavailable";
    }
    if (outcome === "suppressed") {
      release();
      try {
        await db
          .update(opsAlerts)
          .set({ suppressedCount: sql`${opsAlerts.suppressedCount} + 1` })
          .where(eq(opsAlerts.key, key));
      } catch {
        console.error("[ops] dedup bookkeeping failed");
      }
      return;
    }
    if (outcome === "unavailable") {
      // Fail closed on this instance: a send from either path within the
      // cooldown suppresses, and a full map drops rather than sends.
      // Re-read after the await: a concurrent alert may have sent meanwhile.
      const current = localCooldowns.get(key) ?? local;
      if (current && current.expiresAt > now) {
        current.suppressedCount++;
        release();
        return;
      }
      if (localCooldowns.size >= MAX_LOCAL_KEYS) {
        release();
        return;
      }
      suppressed = current?.suppressedCount ?? 0;
    }
    if (localCooldowns.size >= MAX_LOCAL_KEYS && !localCooldowns.has(key)) {
      // Only a database-path send gets here with a full map: it must still
      // be recorded, so the oldest entry makes room. Bounded either way.
      const oldest = localCooldowns.keys().next().value;
      if (oldest !== undefined) localCooldowns.delete(oldest);
    }
    localCooldowns.set(key, {
      expiresAt: now + opts.cooldownMs,
      suppressedCount: 0,
    });
    if (suppressed > 0) {
      suffix = ` (${suppressed} similar suppressed since the last alert)`;
    }
  }

  if (dedupInfo) console.info(`[ops] ${text}${suffix}`);
  if (!production || (!channels.webhook && !channels.email)) return;

  const known = await loadWorkspaces(`${text}\n${opts.subject ?? ""}`);
  const workspace = opts.workspace;
  if (workspace) {
    const id = workspace.id.toLowerCase();
    const stored = known.get(id);
    known.set(id, {
      name: workspace.name?.trim() ? workspace.name : (stored?.name ?? null),
      tid: workspace.tid === undefined ? (stored?.tid ?? null) : workspace.tid,
    });
  }
  const labelled = labelWorkspaces(text, known);
  const labelledSubject =
    opts.subject === undefined
      ? undefined
      : labelWorkspaces(opts.subject, known);
  await sendToChannels(
    labelled.text,
    suffix,
    { ...opts, subject: labelledSubject?.text },
    channels,
    [...new Set([...labelled.ids, ...(labelledSubject?.ids ?? [])])],
  );
};

const sendToChannels = async (
  text: string,
  suffix: string,
  opts: Pick<NotifyOptions, "subject" | "detail"> & { digest?: true },
  channels: ReturnType<typeof alertChannels>,
  context: readonly string[] = [],
): Promise<boolean> => {
  const message = `${text}${suffix}`;
  let webhookAccepted = false;
  let emailAccepted = false;

  if (channels.webhook) {
    try {
      const response = await fetch(env.ALERT_WEBHOOK_URL!, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: [`LicenseMeter: ${message}`, ...context].join("\n"),
        }),
        signal: AbortSignal.timeout(5000),
      });
      webhookAccepted = response.ok;
      if (opts.digest && !response.ok) {
        console.error(
          "[ops] digest delivery failed (webhook)",
          response.status,
        );
      }
    } catch (err) {
      console.error(
        opts.digest
          ? "[ops] digest delivery failed (webhook)"
          : "[ops] alert webhook failed",
        withoutQueryParams(err),
      );
    }
  }

  if (channels.email) {
    try {
      emailAccepted = await sendEmail({
        to: [env.ALERT_EMAIL!],
        tags: [OPS_ALERT_TAG],
        subject: opts.subject ?? `LicenseMeter alert: ${text.slice(0, 80)}`,
        html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1c1a16;max-width:560px">
  <p>${escapeHtml(message)}</p>${
    context.length
      ? `\n  <p style="font-size:12px;color:#6b665c">${context.map(escapeHtml).join("<br>")}</p>`
      : ""
  }${
    opts.detail
      ? `\n  <pre style="font-family:Consolas,monospace;font-size:12px;white-space:pre-wrap;background:#f4f2ee;padding:12px">${escapeHtml(opts.detail)}</pre>`
      : ""
  }${
    opts.digest
      ? ""
      : '\n  <p style="font-size:11px;color:#a39d8f">Operational alert from licensemeter.com. Sync failures and crashes are deduplicated per 30-minute window.</p>'
  }
</div>`,
      });
    } catch (err) {
      console.error(
        opts.digest
          ? "[ops] digest delivery failed (email)"
          : "[ops] alert email failed",
        withoutQueryParams(err),
      );
    }
  }
  return webhookAccepted || emailAccepted;
};
