import { desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";

import { apiAccess } from "~/server/access";
import { audit } from "~/server/audit";
import { isSameOrigin } from "~/server/auth/origin";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { syncRuns } from "~/server/db/schema";
import { rateLimitDurable } from "~/server/rateLimit";
import { requestDeadline } from "~/server/sync/deadline";
import { runSync } from "~/server/sync/runSync";

export const maxDuration = 300;

/** Latest sync run for the caller's workspace (used for status polling). */
export const GET = async () => {
  const ctx = await apiAccess("viewer");
  if (!ctx)
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const latest = await withTenant(db, ctx.tenant.id, (session) =>
    session.query.syncRuns.findFirst({
      where: eq(syncRuns.tenantId, ctx.tenant.id),
      orderBy: desc(syncRuns.startedAt),
    }),
  );
  return NextResponse.json({
    run: latest
      ? {
          id: latest.id,
          status: latest.status,
          startedAt: latest.startedAt,
          finishedAt: latest.finishedAt,
          steps: latest.steps,
          error: latest.error,
        }
      : null,
  });
};

/** Manual "Sync now". Mirrors the triggerSync server action's guards. */
export const POST = async (req: Request) => {
  const deadline = requestDeadline();
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const ctx = await apiAccess("admin");
  if (!ctx)
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (ctx.tenant.isDemo)
    return NextResponse.json({ error: "demo_readonly" }, { status: 403 });
  // runSync holds its own concurrency lock; this only blunts hammering the
  // endpoint with costly Graph pulls.
  if (!(await rateLimitDurable(`sync:${ctx.tenant.id}`, 3, 10 * 60 * 1000))) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  await audit(ctx, "sync_triggered", {});
  let result;
  try {
    result = await runSync(ctx.tenant.id, { deadline });
  } catch (err) {
    // runSync records per-step failures itself; anything that still throws
    // (credential resolution, lock bookkeeping) becomes a clean 500.
    console.error(
      "[api/sync]",
      err instanceof Error ? err.message : String(err),
    );
    return NextResponse.json({ error: "sync_failed" }, { status: 500 });
  }
  if (result.runId === null) {
    return NextResponse.json({ error: "sync_in_progress" }, { status: 409 });
  }
  revalidatePath("/app", "layout");
  return NextResponse.json(result);
};
