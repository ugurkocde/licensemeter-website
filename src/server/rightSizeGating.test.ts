import { describe, expect, it } from "vitest";

import type { findings } from "~/server/db/schema";
import { entitlementOf, hasFeature } from "./entitlement";
import { generateRemediationScript } from "./waste/remediation";

const NOW = new Date("2026-12-04T12:00:00Z");

describe("rightSizing entitlement gating", () => {
  it("gates rightSizing on Pro and MSP, and locks it on Free", () => {
    const tenant = { isDemo: false };
    const free = entitlementOf({
      tenant,
      record: null,
      covered: true,
      trial: null,
      billingEnabled: true,
      now: NOW,
    });
    const pro = entitlementOf({
      tenant,
      record: {
        plan: "pro",
        source: "polar",
        status: "active",
        trialEnd: null,
        currentPeriodEnd: new Date("2027-12-04T00:00:00Z"),
        cancelAtPeriodEnd: false,
      },
      covered: true,
      trial: null,
      billingEnabled: true,
      now: NOW,
    });
    const msp = entitlementOf({
      tenant,
      record: {
        plan: "msp",
        source: "polar",
        status: "active",
        trialEnd: null,
        currentPeriodEnd: new Date("2027-12-04T00:00:00Z"),
        cancelAtPeriodEnd: false,
      },
      covered: true,
      trial: null,
      billingEnabled: true,
      now: NOW,
    });

    expect(hasFeature(free, "rightSizing")).toBe(false);
    expect(hasFeature(pro, "rightSizing")).toBe(true);
    expect(hasFeature(msp, "rightSizing")).toBe(true);
  });
});

describe("generateRemediationScript for right_size", () => {
  it("generates a Set-MgUserLicense swap that preserves disabled plans and includes caution", () => {
    const row = {
      id: "f-rs-1",
      tenantId: "t-1",
      dedupeKey: "right_size|u1|cbdc14ab-d96c-4c30-b9f4-6ada7cdc1d46",
      rule: "right_size",
      status: "open",
      graphUserId: "u1",
      skuId: "cbdc14ab-d96c-4c30-b9f4-6ada7cdc1d46",
      title: "Right-size Alex Rivera: Business Premium to Business Standard",
      monthlyImpactCents: 950,
      firstSeenAt: NOW,
      lastSeenAt: NOW,
      resolvedAt: null,
      resolutionReason: null,
      detail: {
        upn: "alex@northwind.example",
        fromSkuId: "cbdc14ab-d96c-4c30-b9f4-6ada7cdc1d46",
        fromName: "Microsoft 365 Business Premium",
        toSkuId: "f245ecc8-75af-4f8e-b61f-27d8114de5f3",
        toName: "Microsoft 365 Business Standard",
        caution:
          "Business Standard drops Entra ID P1 (Conditional Access stops applying), Intune, and Defender for Business.",
        assignedByGroup: null,
        assignedVia: [null],
      },
    } as unknown as typeof findings.$inferSelect;
    const script = generateRemediationScript([row]);
    expect(script).toContain("Set-MgUserLicense");
    expect(script).toContain("cbdc14ab-d96c-4c30-b9f4-6ada7cdc1d46");
    expect(script).toContain("f245ecc8-75af-4f8e-b61f-27d8114de5f3");
    expect(script).toContain("DisabledPlans = $keepDisabled");
    expect(script).toContain("Entra ID P1");
  });
});
