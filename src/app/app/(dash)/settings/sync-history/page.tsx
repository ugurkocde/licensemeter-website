import { desc, eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";

import { Card, buttonClass } from "~/components/ui";
import { fmtDateTime } from "~/lib/format";
import { SyncStepList } from "~/components/workspace/SyncStepList";
import { requireAccess } from "~/server/access";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { syncRuns } from "~/server/db/schema";

export const metadata: Metadata = {
  title: "Sync history",
  robots: { index: false, follow: false },
};

const PAGE_SIZE = 30;

const statusDot = (status: string): string =>
  status === "success"
    ? "bg-moss"
    : status === "running"
      ? "bg-gold motion-safe:animate-pulse"
      : status === "partial"
        ? "bg-gold"
        : "bg-danger";

export default async function SyncHistoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireAccess("viewer");
  const sp = await searchParams;

  const total = await withTenant(db, ctx.tenant.id, (session) =>
    session
      .select({ n: sql<number>`count(*)::int` })
      .from(syncRuns)
      .where(eq(syncRuns.tenantId, ctx.tenant.id))
      .then((r) => r[0]?.n ?? 0),
  );

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageRaw = typeof sp.page === "string" ? parseInt(sp.page, 10) : 1;
  const page = Math.min(
    Math.max(Number.isFinite(pageRaw) ? pageRaw : 1, 1),
    totalPages,
  );

  const runs = await withTenant(db, ctx.tenant.id, (session) =>
    session.query.syncRuns.findMany({
      where: eq(syncRuns.tenantId, ctx.tenant.id),
      orderBy: desc(syncRuns.startedAt),
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    }),
  );

  const pageHref = (n: number) =>
    `/app/settings/sync-history${n > 1 ? `?page=${n}` : ""}`;

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 pb-8">
      <header className="rise rise-1">
        <nav
          aria-label="Breadcrumb"
          className="text-ink-faint text-xs font-medium tracking-[0.2em] uppercase"
        >
          <Link
            href="/app/settings"
            className="hover:text-ink underline-offset-4 hover:underline"
          >
            Settings
          </Link>{" "}
          /{" "}
          <span aria-current="page" className="text-ink-soft">
            Sync history
          </span>
        </nav>
        <h1 className="font-display mt-2 text-3xl tracking-tight">
          Sync history
        </h1>
        <p className="text-ink-soft mt-1 text-sm">
          {total} {total === 1 ? "run" : "runs"} recorded for this workspace.
        </p>
      </header>

      <div className="rise rise-2">
        <Card title="Runs">
          {runs.length === 0 ? (
            <p className="text-ink-soft text-sm">No syncs yet.</p>
          ) : (
            <ul className="flex flex-col">
              {runs.map((run) => (
                <li
                  key={run.id}
                  className="border-line flex flex-col gap-2 border-b py-3 text-sm first:pt-0 last:border-b-0 last:pb-0"
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span
                      aria-hidden="true"
                      className={`inline-block size-2 rounded-full ${statusDot(run.status)}`}
                    />
                    <span className="font-medium capitalize">{run.status}</span>
                    <span className="text-ink-faint tnum">
                      {fmtDateTime(run.startedAt)}
                    </span>
                  </div>
                  <SyncStepList steps={run.steps} error={run.error} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {total > PAGE_SIZE && (
        <nav
          aria-label="Sync history pages"
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <span className="tnum text-ink-soft text-xs">
            Showing {(page - 1) * PAGE_SIZE + 1} to{" "}
            {Math.min(page * PAGE_SIZE, total)} of {total}
          </span>
          <div className="flex items-center gap-2">
            {page > 1 && (
              <Link href={pageHref(page - 1)} className={buttonClass("micro")}>
                ← Previous
              </Link>
            )}
            {page < totalPages && (
              <Link href={pageHref(page + 1)} className={buttonClass("micro")}>
                Next →
              </Link>
            )}
          </div>
        </nav>
      )}
    </div>
  );
}
