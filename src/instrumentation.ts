/**
 * Next.js server-error hook: every unhandled error in route handlers, server
 * components and server actions lands here. Always logs; in production it
 * sends deduplicated crash reports and operational alerts.
 * Uses raw process.env: instrumentation runs before env validation.
 */
import {
  isDatabaseOutageError,
  opsErrorText,
  withoutQueryParams,
} from "~/server/opsError";

export function register(): void {
  // No startup instrumentation needed yet.
}

type RequestInfo = { path: string; method: string };
type ErrorContext = {
  routerKind?: string;
  routePath?: string;
  routeType?: string;
  renderSource?: string;
};

const CRASH_COOLDOWN_MS = 30 * 60 * 1000;
const STACK_LINES = 10;
/** Bounds the email body when a message or stack frame is huge (SQL, JSON). */
const MAX_DETAIL_CHARS = 4000;

/**
 * Route pattern (for example /app/findings/[id]): stable for dedup and free
 * of user data. The request path is caller-controlled, so it is never used;
 * without a pattern the route is reported as unknown.
 */
const crashContext = (request: RequestInfo, context?: ErrorContext) => ({
  route: `${request.method} ${context?.routePath ?? "unknown route"}`,
  kind: context?.routeType
    ? [context.routerKind, context.routeType, context.renderSource]
        .filter(Boolean)
        .join(" / ")
    : null,
});

/**
 * Dedup signature of a message: ids, emails and numbers vary per occurrence
 * (a Postgres "Key (id)=(...)" error, a not-found id), so they are masked, or
 * every repeat of one bug would get its own key and bypass the cooldown.
 */
export const crashSignature = (firstLine: string): string =>
  firstLine
    .replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
      "<id>",
    )
    .replace(/[^\s@()"'<>]+@[^\s@()"'<>]+/g, "<email>")
    .replace(/\b[0-9a-f]*\d[0-9a-f]*\b/gi, "<n>")
    .slice(0, 120);

/**
 * The stack frames of an error without its message: the frames that follow
 * the message verbatim. Text inside the message cannot pose as a frame, and a
 * stack that does not contain the message yields no frames.
 */
export const stackFrames = (err: unknown): string[] => {
  if (!(err instanceof Error) || !err.stack) return [];
  const at = err.stack.indexOf(err.message);
  if (at === -1) return [];
  return err.stack
    .slice(at + err.message.length)
    .split("\n")
    .filter((line) => /^\s+at /.test(line))
    .slice(0, STACK_LINES);
};

/** FNV-1a: a short, stable dedup token that stores no message text. */
const shortHash = (text: string): string => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
};

export const crashDetail = (
  err: unknown,
  request: RequestInfo,
  context?: ErrorContext,
): string => {
  const { route, kind } = crashContext(request, context);
  const lines = [
    `Route: ${route}`,
    kind ? `Kind: ${kind}` : null,
    process.env.VERCEL_GIT_COMMIT_SHA
      ? `Commit: ${process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 7)}`
      : null,
    process.env.VERCEL_URL ? `Deployment: ${process.env.VERCEL_URL}` : null,
    `Time: ${new Date().toISOString()}`,
    "",
    // Allowlisted fields and frames only: the message is free text and stays
    // in the function log (see opsError.ts).
    opsErrorText(err),
    ...stackFrames(err),
  ];
  return lines
    .filter((l) => l !== null)
    .join("\n")
    .slice(0, MAX_DETAIL_CHARS);
};

export const onRequestError = async (
  rawErr: unknown,
  request: RequestInfo,
  context?: ErrorContext,
): Promise<void> => {
  const err = withoutQueryParams(rawErr);
  const message = err instanceof Error ? err.message : String(err);
  const { route, kind } = crashContext(request, context);
  // Route without query string, allowlisted fields and frames. Next.js logs
  // the error itself as well; this line adds the alert's view of it.
  console.error(
    `[onRequestError] ${route}: ${opsErrorText(err)}\n${stackFrames(err).join("\n")}`,
  );

  // Same production gate as notifyOps: dev and preview deploys stay quiet,
  // self-hosted production installs (no VERCEL_ENV) alert.
  if (process.env.NODE_ENV !== "production") return;
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production") return;

  // Edge/middleware runtime can't load the db module notifyOps needs. The
  // import must sit inside this constant branch: the bundler strips it from
  // the edge build only there (an early return still gets traced).
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const firstLine = (message.split("\n")[0] ?? "").slice(0, 200);
    // Collapse outages across routes and store no message text in the key.
    const dbDown = isDatabaseOutageError(rawErr);
    const key = dbDown
      ? "crash:database-unavailable"
      : `crash:${route}:${shortHash(crashSignature(firstLine))}`;
    let webhook: Promise<void> | undefined;
    try {
      const { sendErrorWebhook } = await import("~/server/opsErrorWebhook");
      webhook = sendErrorWebhook(key, CRASH_COOLDOWN_MS, rawErr, {
        route,
        kind,
        message: opsErrorText(err),
        stack: stackFrames(err).join("\n").slice(0, MAX_DETAIL_CHARS) || null,
      }).catch(() => undefined);
    } catch {
      // The other channels can still deliver.
    }
    try {
      const { notifyOps } = await import("~/server/ops");
      await notifyOps(`unhandled error on ${route}: ${opsErrorText(err)}`, {
        rawError: true,
        key,
        cooldownMs: CRASH_COOLDOWN_MS,
        subject: dbDown
          ? "LicenseMeter error: database unavailable"
          : `LicenseMeter error: ${route}`,
        detail: crashDetail(err, request, context),
      });
    } catch {
      // alerting must never cascade
    }
    await webhook;
  }
};
