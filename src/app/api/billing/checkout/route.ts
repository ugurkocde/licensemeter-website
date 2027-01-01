import { NextResponse } from "next/server";
import { z } from "zod";

import { appBaseUrl, polarEnabled } from "~/env";
import { paidPlan } from "~/server/entitlement";
import { apiAccess } from "~/server/access";
import { audit } from "~/server/audit";
import { isSameOrigin } from "~/server/auth/origin";
import {
  ownerRef,
  type EntitlementOwner,
} from "~/server/billing/entitlementWrites";
import {
  checkoutAllowsTrial,
  mspCheckoutBlocker,
} from "~/server/billing/checkoutEligibility";
import {
  createOrReuseCheckout,
  reusableCheckout,
} from "~/server/billing/pendingCheckouts";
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
import { loadTrial } from "~/server/trialStore";
import { logErrorText } from "~/server/opsError";

const bodySchema = z.union([
  z.object({
    plan: z.enum(["pro", "msp"]),
    interval: z.enum(["month", "year"]),
  }),
  z.object({ plan: z.literal("enterprise"), interval: z.literal("year") }),
]);

/**
 * Starts a Polar checkout. Pro is bought for the active workspace, MSP
 * and Enterprise for the caller's account; the owner is always derived from the session, never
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
  if (product.plan !== "pro") {
    // The active workspace becomes a tenant of the MSP or Enterprise plan. While its
    // own Pro plan still runs, that plan would keep billing next to the new
    // one, so it has to end first.
    const own = await mspCheckoutBlocker(ctx.tenant.id);
    if (own) {
      return NextResponse.json(
        { error: "alreadyEntitled", source: own.source },
        { status: 409 },
      );
    }
    try {
      owner = { mspAccountId: (await ensureMspAccount(ctx)).id };
    } catch (err) {
      if (err instanceof MspAccountError) {
        if (err.reason === "attachmentFailed") {
          return NextResponse.json(
            { error: "attachmentFailed" },
            { status: 409 },
          );
        }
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

  const ref = ownerRef(owner);
  const allowTrial = await checkoutAllowsTrial(
    product.plan,
    existing,
    ctx.tenant,
  );
  // A Pro checkout opened before the reverse trial started carried a card
  // trial; never reuse it once the tenant has a trial record. If the trial
  // table could not be read while trials are on (allowTrial failed closed with
  // no trial row and no prior entitlements row), skip reuse completely.
  const checkTrialCutoff =
    product.plan === "pro" && !allowTrial && existing === null;
  const trial = checkTrialCutoff ? await loadTrial(ctx.tenant) : null;
  const skipReuse = checkTrialCutoff && trial === null;
  const notBefore = checkTrialCutoff
    ? (trial?.startedAt ?? new Date())
    : undefined;
  let url = skipReuse
    ? null
    : await reusableCheckout(ref, product, allowTrial, notBefore);
  let reused = url !== null;
  if (!url) {
    if (!(await rateLimitDurable(`checkout-owner:${ref}`, 1, 20_000))) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }
    const base = appBaseUrl();
    try {
      ({ url, reused } = await createOrReuseCheckout(
        ref,
        product,
        allowTrial,
        () =>
          createPolarCheckout({
            product,
            owner,
            customerEmail: ctx.membership.email,
            successUrl: `${base}/app/billing?checkout=success`,
            returnUrl: `${base}/app/billing`,
            allowTrial,
          }),
        notBefore,
      ));
    } catch (err) {
      if (!(err instanceof PolarApiError)) throw err;
      console.error(`[billing] ${logErrorText(err)}`);
      return NextResponse.json({ error: "providerError" }, { status: 502 });
    }
  }

  await audit(
    ctx,
    product.plan === "pro" ? "checkout_started" : "msp_checkout_started",
    {
      provider: "polar",
      plan: product.plan,
      interval: product.interval,
      reused,
    },
  );
  return NextResponse.json({ url });
};
