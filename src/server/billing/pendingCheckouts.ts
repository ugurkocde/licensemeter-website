import "server-only";

import { and, eq, gt, gte, sql } from "drizzle-orm";

import type { PolarProduct } from "~/server/billing/polar";
import { db, type Db } from "~/server/db";
import { pendingCheckouts } from "~/server/db/schema";

const MIN_REMAINING_MS = 10 * 60 * 1000;

type Checkout = { id: string; url: string; expiresAt: Date };

export async function reusableCheckout(
  owner: string,
  product: PolarProduct,
  allowTrial: boolean,
  notBefore?: Date,
  connection: Pick<Db, "select"> = db,
): Promise<string | null> {
  const [row] = await connection
    .select({ url: pendingCheckouts.url })
    .from(pendingCheckouts)
    .where(
      and(
        eq(pendingCheckouts.ownerRef, owner),
        eq(pendingCheckouts.plan, product.plan),
        eq(pendingCheckouts.interval, product.interval),
        eq(pendingCheckouts.allowTrial, allowTrial),
        gte(
          pendingCheckouts.expiresAt,
          new Date(Date.now() + MIN_REMAINING_MS),
        ),
        ...(notBefore ? [gt(pendingCheckouts.createdAt, notBefore)] : []),
      ),
    );
  return row?.url ?? null;
}

export async function createOrReuseCheckout(
  owner: string,
  product: PolarProduct,
  allowTrial: boolean,
  create: () => Promise<Checkout>,
  notBefore?: Date,
): Promise<{ url: string; reused: boolean }> {
  // System scope: pending provider checkouts are keyed by billing owner.
  return db.transaction(async (tx) => {
    // The short rate-limit window may end while a request is still in flight.
    // Hold the owner lock through the provider call and the database commit.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${"pending-checkout:" + owner}, 0))`,
    );
    const url = await reusableCheckout(
      owner,
      product,
      allowTrial,
      notBefore,
      tx,
    );
    if (url) return { url, reused: true };

    const checkout = await create();
    const values = {
      allowTrial,
      providerCheckoutId: checkout.id,
      url: checkout.url,
      expiresAt: checkout.expiresAt,
      createdAt: new Date(),
    };
    await tx
      .insert(pendingCheckouts)
      .values({ ownerRef: owner, ...product, ...values })
      .onConflictDoUpdate({
        target: [
          pendingCheckouts.ownerRef,
          pendingCheckouts.plan,
          pendingCheckouts.interval,
        ],
        set: values,
      });
    return { url: checkout.url, reused: false };
  });
}
