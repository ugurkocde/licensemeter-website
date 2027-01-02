import { entitlementRowOf, grantsNow } from "~/server/billing/polar";
import type { EntitlementRow, TenantRow } from "~/server/db/schema";
import { hadReverseTrial } from "~/server/trialStore";
import type { PaidPlan } from "~/server/types";

/** The workspace's own plan must end before its owner can buy MSP or Enterprise by card. */
export async function mspCheckoutBlocker(tenantId: string) {
  const own = await entitlementRowOf({ tenantId });
  return own && grantsNow(own) ? own : null;
}

export async function checkoutAllowsTrial(
  plan: PaidPlan,
  existing: EntitlementRow | null,
  tenant: Pick<TenantRow, "tid" | "isDemo">,
): Promise<boolean> {
  // An Enterprise trial is arranged in person, never by card.
  if (plan === "enterprise") return false;
  return (
    existing === null && (plan === "msp" || !(await hadReverseTrial(tenant)))
  );
}
