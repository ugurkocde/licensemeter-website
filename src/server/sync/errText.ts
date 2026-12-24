import { GraphHttpError } from "~/server/graph/types";
import {
  logErrorText,
  dbErrorFields,
  isQueryError,
  opsErrorText,
} from "~/server/opsError";
import type { SyncStep } from "~/server/types";

type ErrorTextOptions = {
  log?: boolean;
  warning?: { tenantId: string; step: SyncStep["step"] };
};

/**
 * Error text persisted to sync_runs (and therefore visible to workspace
 * members): length-bounded, no stack traces. Logs use a safe message.
 */
export const errText = (
  err: unknown,
  { log = true, warning }: ErrorTextOptions = {},
): string => {
  // Drizzle wraps database errors as "Failed query: <sql>" and keeps the
  // Postgres message on `cause`; the SQL alone tells an admin nothing.
  const cause =
    err instanceof Error && err.cause instanceof Error ? err.cause : null;
  const message =
    err instanceof Error
      ? err.message.startsWith("Failed query:") && cause
        ? `Database error: ${cause.message}`
        : err.message
      : String(err);
  // Log only a message: MSAL/Graph error objects can carry request context
  // (token request bodies, credentials) that must never reach the logs. A
  // database error can echo the value it rejected, so it is logged in its
  // allowlisted form; workspace members still see the full text.
  if (log) {
    const logMessage =
      dbErrorFields(err) || isQueryError(err)
        ? opsErrorText(err)
        : logErrorText(err);
    if (warning) {
      const { tenantId, step } = warning;
      const graphContext =
        err instanceof GraphHttpError
          ? ` status=${err.status} code=${err.code}`
          : "";
      const line = `[sync] step warning tenantId=${tenantId} step=${step}${graphContext} ${logMessage}`;
      console.warn(line.replace(/[\r\n\u2028\u2029]+/g, " "));
    } else {
      console.error("[sync]", logMessage);
    }
  }
  return message.slice(0, 300);
};
