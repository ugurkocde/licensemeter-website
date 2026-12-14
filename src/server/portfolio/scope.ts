import type { AccessContext } from "~/server/access";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";

type PortfolioAccess = Pick<AccessContext, "workspaces">;

export const portfolioTenantIds = (ctx: PortfolioAccess) =>
  ctx.workspaces.map(({ id }) => id);

export function assertInPortfolio(
  ctx: PortfolioAccess,
  tenantId: string,
): void {
  if (!ctx.workspaces.some(({ id }) => id === tenantId)) {
    throw new Error("Workspace is outside this portfolio");
  }
}

export async function forEachTenant<T>(
  ids: readonly string[],
  fn: (tenantId: string) => Promise<T>,
  { concurrency = 4 }: { concurrency?: number } = {},
): Promise<T[]> {
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
    throw new RangeError("Concurrency must be a positive integer");
  }
  const results: T[] = [];
  const entries = ids.entries();
  // Wait for all started transactions even if one worker fails.
  const workers = await Promise.allSettled(
    Array.from({ length: Math.min(concurrency, ids.length) }, async () => {
      for (const [index, id] of entries) {
        results[index] = await withTenant(db, id, () => fn(id));
      }
    }),
  );
  for (const worker of workers) {
    if (worker.status === "rejected") throw worker.reason;
  }
  return results;
}
