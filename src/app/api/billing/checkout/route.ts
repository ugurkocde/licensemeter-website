import { NextResponse } from "next/server";
import { z } from "zod";

import { appBaseUrl, polarEnabled } from "~/env";
import { paidPlan } from "~/server/entitlement";
import { hadReverseTrial } from "~/server/trialStore";
import { apiAccess } from "~/server/access";
import { audit } from "~/server/audit";
import { isSameOrigin } from "~/server/auth/origin";
import {
  ownerRef,
  type EntitlementOwner,
} from "~/server/billing/entitlementWrites";
import { ensureMspAccount, MspAccountError } from "~/server/billing/mspAccount";
import {
  createPolarCheckout,
  entitlementRowOf,
  grantsNow,
  PolarApiError,
  polarProductId,
} from "~/server/billing/polar";
import { loadEntitlement } from "~/server/entitlementStore";
import { rateLimitDurable } from "~/server/rateLimit";

const bodySchema = z.object({
  plan: z.enum(["pro", "msp"]),
  interval: z.enum(["month", "year"]),
});

/**
 * Starts a Polar checkout. Pro is bought for the active workspace, MSP for the
 * caller's MSP account; the owner is always derived from the session, never
 * from the request.
 */
export const POST = async (req: Request) => {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  if (!polarEnabled()) {
    return NextResponse.json({ error: "notConfigured" }, { status: 503 });
  }
  const ctx = await apiAccess("owner");
  if (!ctx)
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  // The demo sign-in is shared by every visitor and never buys anything.
  if (ctx.user.isDemo || ctx.tenant.isDemo) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  if (!(await rateLimitDurable(`checkout:${ctx.tenant.id}`, 10, 600_000))) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  const product = body.data;
  if (!polarProductId(product)) {
    return NextResponse.json({ error: "notConfigured" }, { status: 503 });
  }

  let owner: EntitlementOwner;
  if (product.plan === "msp") {
    // The active workspace becomes a client tenant of the MSP plan. While its
    // own Pro plan still runs, that plan would keep billing next to the new
    // one, so it has to end first.
    const own = await entitlementRowOf({ tenantId: ctx.tenant.id });
    if (own && grantsNow(own)) {
      return NextResponse.json(
        { error: "alreadyEntitled", source: own.source },
        { status: 409 },
      );
    }
    try {
      owner = { mspAccountId: (await ensureMspAccount(ctx)).id };
    } catch (err) {
      if (err instanceof MspAccountError) {
        return NextResponse.json({ error: "forbidden" }, { status: 403 });
      }
      throw err;
    }
  } else {
    owner = { tenantId: ctx.tenant.id };
    // The workspace's own row is not the whole story: a plan inherited from an
    // attached MSP account also grants it, and loadEntitlement is the only
    // place that resolves it. Without this check a covered workspace is
    // offered a second, competing Pro plan.
    const resolved = await loadEntitlement(ctx.tenant);
    if (paidPlan(resolved) !== "free") {
      return NextResponse.json(
        { error: "alreadyEntitled", source: "msp" },
        { status: 409 },
      );
    }
  }

  // A plan that is running already, whoever bills it, must not be billed a
  // second time: Marketplace and comped plans are managed where they were set
  // up, a running Polar plan through the customer portal.
  const existing = await entitlementRowOf(owner);
  if (existing && grantsNow(existing)) {
    return NextResponse.json(
      { error: "alreadyEntitled", source: existing.source },
      { status: 409 },
    );
  }

  // Two clicks or two tabs must not each get a payable checkout for the same
  // owner before the first webhook lands. Polar checkouts expire on their
  // own, so a short serialisation per owner is enough.
  if (
    !(await rateLimitDurable(`checkout-owner:${ownerRef(owner)}`, 1, 20_000))
  ) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const base = appBaseUrl();
  let url: string;
  try {
    ({ url } = await createPolarCheckout({
      product,
      owner,
      customerEmail: ctx.membership.email,
      successUrl: `${base}/app/billing?checkout=success`,
      returnUrl: `${base}/app/billing`,
      // One trial per owner, and no Pro card trial on top of the reverse
      // trial: a tenant that already had 14 free days of Pro goes straight
      // to paid. The MSP plan is a different product and keeps its trial.
      allowTrial:
        existing === null &&
        (product.plan !== "pro" || !(await hadReverseTrial(ctx.tenant))),
    }));
  } catch (err) {
    if (!(err instanceof PolarApiError)) throw err;
    console.error(`[billing] ${err.message}`);
    return NextResponse.json({ error: "providerError" }, { status: 502 });
  }

  await audit(
    ctx,
    product.plan === "msp" ? "msp_checkout_started" : "checkout_started",
    { provider: "polar", plan: product.plan, interval: product.interval },
  );
  return NextResponse.json({ url });
};
