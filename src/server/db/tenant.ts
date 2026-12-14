import { AsyncLocalStorage } from "node:async_hooks";
import { sql } from "drizzle-orm";

import { env } from "~/env";
import type { Db } from "./index";

/**
 * Tenant work uses a transaction-local app.tenant_id and optionally switches
 * to the dedicated tenant role. System work (such as workspace resolution and
 * cron fan-out) uses the base connection without a tenant context.
 */
const storage = new AsyncLocalStorage<{ tenantId: string; db: Db }>();

/** The tenant-scoped session for the current async context, if any. */
export const tenantSession = (): Db | undefined => storage.getStore()?.db;

export const withSystemScope = async <T>(fn: () => Promise<T>): Promise<T> => {
  if (tenantSession()) {
    throw new Error("System work cannot run inside a tenant session");
  }
  return fn();
};

/**
 * Runs `fn` pinned to a tenant: sets `app.tenant_id` on the transaction's
 * connection and routes `db` to it for the duration, so queries inside run
 * under RLS as that tenant. A null or undefined tenant leaves the current
 * database scope untouched. Use withSystemScope to require the base connection.
 * Transaction options apply only when opening a new transaction.
 */
export const withTenant = async <T>(
  base: Db,
  tenantId: string | null | undefined,
  fn: (session: Db) => Promise<T>,
  config?: Parameters<Db["transaction"]>[1],
): Promise<T> => {
  if (!tenantId) return fn(tenantSession() ?? base);
  const active = storage.getStore();
  if (active) {
    if (active.tenantId !== tenantId) {
      throw new Error("Cannot switch tenants inside a tenant session");
    }
    return fn(active.db);
  }
  return base.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.tenant_id', ${tenantId}, true)`,
    );
    // Enforcement is opt-in: the app keeps its own role until TENANT_DB_ROLE
    // is configured (and scripts/db-tenant-rls.sql applied). The role name is
    // schema-validated as a bare identifier.
    const role = env.TENANT_DB_ROLE;
    if (role) {
      await tx.execute(sql.raw(`set local role "${role}"`));
    }
    return storage.run({ tenantId, db: tx }, async () => fn(tx));
  }, config);
};

/**
 * Routes queries to the active tenant transaction or to the base database
 * when no tenant scope is active.
 */
export const createTenantDb = <T extends object>(base: T): T =>
  new Proxy(base, {
    get(target, prop) {
      const session: object = tenantSession() ?? target;
      const value: unknown = Reflect.get(session, prop);
      return typeof value === "function"
        ? (value as (...args: unknown[]) => unknown).bind(session)
        : value;
    },
  });
