import { and, eq, gt, notExists, or } from "drizzle-orm";

import { CONSENT_MISSING_VERIFY_ERROR } from "~/lib/msAuthError";
import { db } from "~/server/db";
import { msConnections, syncRuns, tenants } from "~/server/db/schema";

export const CONSENT_RECHECK_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

// Pause the whole workspace. A Microsoft authentication failure exits the
// shared sync before it reaches Adobe or SaaS, so enqueuing it sooner would
// not refresh those sources. A recent run means the newest run is still
// inside the pause interval.
// Supplies the eligibility predicate for the system-scoped cron fan-out.
export const eligibleForNightlyConsentCheck = (now: number) =>
  or(
    eq(tenants.isDemo, true),
    notExists(
      db
        .select({ tenantId: msConnections.tenantId })
        .from(msConnections)
        .where(
          and(
            eq(msConnections.tenantId, tenants.id),
            eq(msConnections.mode, "managed"),
            eq(msConnections.lastVerifyError, CONSENT_MISSING_VERIFY_ERROR),
          ),
        ),
    ),
    notExists(
      db
        .select({ tenantId: syncRuns.tenantId })
        .from(syncRuns)
        .where(
          and(
            eq(syncRuns.tenantId, tenants.id),
            gt(syncRuns.startedAt, new Date(now - CONSENT_RECHECK_INTERVAL_MS)),
          ),
        ),
    ),
  );
