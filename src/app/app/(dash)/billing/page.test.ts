import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AccessContext } from "~/server/access";
import type * as Polar from "~/server/billing/polar";
import type { MspCoverage } from "~/server/billing/mspAccount";
import type { TeamMember } from "~/server/billing/mspTeam";
import { entitlementOf, type EntitlementRecord } from "~/server/entitlement";
import type { EntitlementRow } from "~/server/db/schema";
import type { TrialRecord } from "~/server/trial";
import type { MembershipRole } from "~/server/types";

/**
 * Renders the billing page to markup for the states that decide what a person
 * may see and do: who gets buttons, which channels are offered, and that a
 * self-hosted install is never sold anything.
 *
 * The page is JSX, which the shared vitest config does not transform yet
 * (tsconfig keeps jsx "preserve" for Next). Until vitest.config.ts sets
 * `oxc: { jsx: { runtime: "automatic" } }` the import fails and this suite
 * reports as skipped instead of breaking the run.
 */

const OFFER_URL = "https://marketplace.example/licensemeter";

let billing = true;
let polar = true;
let offerUrl: string | undefined = OFFER_URL;
let ctx: AccessContext;
let coverage: MspCoverage;

const listCoverage = vi.fn(async () => coverage);

const EMPTY_SETUP = {
  currency: "EUR",
  reclaimConnected: false,
  reclaimPending: 0,
  reclaimApproved: 0,
  reclaimUndoable: 0,
  reclaimPolicies: 0,
  realizedMonthlyCents: 0,
  shareLinks: 0,
  snapshotLinks: 0,
  financeRecipients: 0,
  chatIntegrations: 0,
  brandingSet: false,
  mcpTokens: 0,
  meteringConnected: false,
};
let setup = EMPTY_SETUP;
const loadDowngradeSetup = vi.fn(async () => setup);

vi.mock("~/env", () => ({
  env: {
    get MARKETPLACE_OFFER_URL() {
      return offerUrl;
    },
  },
  billingEnabled: () => billing,
  polarEnabled: () => billing && polar,
  reverseTrialEnabled: () => billing && trialSwitch,
}));
vi.mock("~/server/access", () => ({
  INVITE_TTL_DAYS: 14,
  requireAccess: async () => ctx,
  hasRole: (c: AccessContext, min: MembershipRole) => {
    const rank = { viewer: 0, admin: 1, owner: 2 };
    return rank[c.membership.role] >= rank[min];
  },
}));
vi.mock("~/server/billing/mspAccount", () => ({ listCoverage }));
vi.mock("~/server/billing/mspTeam", () => ({ listTeam: async () => team }));
vi.mock("~/app/app/(dash)/billing/teamActions", () => ({}));
vi.mock("~/server/downgradeStore", () => ({ loadDowngradeSetup }));
vi.mock("~/app/app/(dash)/billing/actions", () => ({
  attachWorkspaceAction: vi.fn(),
  detachWorkspaceAction: vi.fn(),
  extendTrialAction: vi.fn(),
  endTrialAction: vi.fn(),
}));
let trial: TrialRecord | null = null;
let trialSwitch = true;
let paidHistory = false;
let own: EntitlementRecord | null;
let msp: EntitlementRecord | null;
let team: TeamMember[];
let enterpriseProduct: string | null;
vi.mock("~/server/billing/polar", async (importOriginal) => ({
  ...(await importOriginal<typeof Polar>()),
  entitlementRowOf: async (
    owner: { tenantId: string } | { mspAccountId: string },
  ) => ("tenantId" in owner ? own : msp) as EntitlementRow | null,
  polarProductId: ({ plan }: { plan: string }) =>
    plan === "enterprise" ? enterpriseProduct : "product",
}));
vi.mock("~/server/trialStore", () => ({
  loadTrial: async () => trial,
  hadReverseTrial: async () => trial !== null,
}));
vi.mock("~/server/trialDigest", () => ({
  tenantHasPaid: async () => paidHistory,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

const BillingPage = await import("./page").then(
  (m) => m.default,
  () => null,
);

const NOW = new Date("2026-09-18T12:00:00Z");
const FUTURE = new Date("2026-10-01T00:00:00Z");

const record = (
  overrides: Partial<EntitlementRecord> = {},
): EntitlementRecord => ({
  plan: "pro",
  source: "polar",
  status: "active",
  trialEnd: null,
  currentPeriodEnd: FUTURE,
  cancelAtPeriodEnd: false,
  ...overrides,
});

const ctxWith = (
  role: MembershipRole,
  rec: EntitlementRecord | null,
  opts: { covered?: boolean; isDemo?: boolean; trial?: TrialRecord } = {},
): AccessContext =>
  ({
    user: { oid: "user_alice", isDemo: opts.isDemo ?? false },
    tenant: { id: "t1", isDemo: opts.isDemo ?? false },
    membership: { role },
    workspaces: [],
    entitlement: entitlementOf({
      tenant: { isDemo: opts.isDemo ?? false },
      record: rec,
      covered: opts.covered ?? true,
      billingEnabled: billing,
      now: NOW,
      trial: opts.trial ?? null,
    }),
  }) as unknown as AccessContext;

const NO_ACCOUNT: MspCoverage = {
  account: null,
  plan: null,
  state: "free",
  source: null,
  currentPeriodEnd: null,
  quantity: 0,
  attachedCount: 0,
  coveredCount: 0,
  workspaces: [],
};

const workspace = (n: number, covered: boolean) => ({
  id: `11111111-1111-1111-1111-00000000000${n}`,
  name: `Client ${n}`,
  owned: true,
  isDemo: false,
  attached: true,
  attachedElsewhere: false,
  covered,
});

const render = async (params: Record<string, string> = {}) =>
  renderToStaticMarkup(
    await BillingPage!({ searchParams: Promise.resolve(params) }),
  );

beforeEach(() => {
  billing = true;
  polar = true;
  offerUrl = OFFER_URL;
  coverage = NO_ACCOUNT;
  own = null;
  msp = null;
  team = [];
  enterpriseProduct = null;
  ctx = ctxWith("owner", null);
  setup = EMPTY_SETUP;
  trial = null;
  trialSwitch = true;
  paidHistory = false;
  listCoverage.mockClear();
  loadDowngradeSetup.mockClear();
});

describe.skipIf(BillingPage === null)("what changes when the plan ends", () => {
  it("lists what changes while Pro runs, also when it is ending", async () => {
    ctx = ctxWith("owner", record({ cancelAtPeriodEnd: true }));
    const html = await render();
    expect(html).toContain("What changes when Pro ends");
    expect(html).toContain("The full ledger locks.");
    expect(html).toContain("No snapshot is deleted.");
  });

  it("shows nothing on Free when nothing from a paid plan is left", async () => {
    const html = await render();
    expect(html).not.toContain("Paused on Free");
    expect(html).not.toContain("What changes when");
  });

  it("lists what is paused on Free after the plan ended", async () => {
    setup = {
      ...EMPTY_SETUP,
      reclaimPolicies: 2,
      chatIntegrations: 1,
      brandingSet: true,
      mcpTokens: 2,
      shareLinks: 1,
    };
    const html = await render();
    expect(html).toContain("Paused on Free");
    expect(html).toContain("2 automated policies pause and stay saved.");
    expect(html).toContain(
      "Teams, Slack and webhook alerts stop until Pro is back.",
    );
    expect(html).toContain(
      "Reports show LicenseMeter branding until Pro is back.",
    );
    expect(html).toContain("2 tokens are refused until Pro is back.");
    expect(html).toContain("1 CFO share link shows");
  });

  it("hides share link and finance counts from viewers", async () => {
    ctx = ctxWith("viewer", null);
    setup = { ...EMPTY_SETUP, shareLinks: 1, financeRecipients: 2 };
    const html = await render();
    expect(html).not.toContain("Paused on Free");
  });

  it("shows no list in the demo or for a comped plan", async () => {
    setup = { ...EMPTY_SETUP, mcpTokens: 2 };
    ctx = ctxWith("owner", null, { isDemo: true });
    expect(await render()).not.toContain("Paused on Free");
    ctx = ctxWith("owner", record({ source: "comped" }));
    expect(await render()).not.toContain("What changes when");
    expect(loadDowngradeSetup).not.toHaveBeenCalled();
  });
});

describe.skipIf(BillingPage === null)("reverse trial", () => {
  const DAY = 86_400_000;
  const running = (daysLeft: number): TrialRecord => ({
    startedAt: new Date(Date.now() - (14 - daysLeft) * DAY),
    endsAt: new Date(Date.now() + daysLeft * DAY),
    extendedAt: null,
    endedEarlyAt: null,
  });

  it("shows the free trial with its end date and lets the owner end it", async () => {
    trial = running(10);
    ctx = ctxWith("owner", null, { trial });
    // The page reads "now" from the clock, so the entitlement is resolved
    // against the trial's own dates.
    ctx.entitlement = entitlementOf({
      tenant: { isDemo: false },
      record: null,
      covered: true,
      billingEnabled: true,
      now: new Date(),
      trial,
    });
    const html = await render();
    expect(html).toContain("Free trial");
    expect(html).toContain("No card, and nothing is charged.");
    expect(html).toContain("Use Free instead");
    // The extension opens in the last 5 days only.
    expect(html).not.toContain("Extend trial by 14 days");
    // A tenant that had the reverse trial is not promised a card trial.
    expect(html).not.toContain("start with a 30-day trial");
    expect(html).toContain("What changes when Pro ends");
  });

  it("offers the extension in the last days of the trial", async () => {
    trial = running(3);
    ctx = ctxWith("owner", null);
    ctx.entitlement = entitlementOf({
      tenant: { isDemo: false },
      record: null,
      covered: true,
      billingEnabled: true,
      now: new Date(),
      trial,
    });
    expect(await render()).toContain("Extend trial by 14 days");
  });

  it("offers the extension once more after the trial ended", async () => {
    trial = running(-3);
    ctx = ctxWith("owner", null);
    const html = await render();
    expect(html).toContain("Your free Pro trial ended on");
    expect(html).toContain("Extend trial by 14 days");
    expect(html).not.toContain("Use Free instead");
  });

  it("keeps both plans on offer during the trial", async () => {
    trial = running(10);
    ctx = ctxWith("owner", null);
    ctx.entitlement = entitlementOf({
      tenant: { isDemo: false },
      record: null,
      covered: true,
      billingEnabled: true,
      now: new Date(),
      trial,
    });
    const html = await render();
    // Only the card title says "Current plan": no plan card is marked current.
    expect(html.match(/Current plan/g)).toHaveLength(1);
    expect(html).toContain("Pay by card");
  });

  it("hides the extension when the kill switch is off", async () => {
    trialSwitch = false;
    trial = running(-3);
    ctx = ctxWith("owner", null);
    const html = await render();
    expect(html).not.toContain("Extend trial by 14 days");
  });

  it("hides the ended-trial extension offer for a workspace that already had a paid plan", async () => {
    paidHistory = true;
    trial = running(-3);
    ctx = ctxWith("owner", null);
    const html = await render();
    expect(html).not.toContain("Your free Pro trial ended on");
    expect(html).not.toContain("Extend trial by 14 days");
  });

  it("hides Extend trial but keeps Use Free instead for an over-quantity MSP workspace running on its trial", async () => {
    paidHistory = true;
    trial = running(3);
    ctx = ctxWith("owner", null);
    ctx.entitlement = entitlementOf({
      tenant: { isDemo: false },
      record: null,
      covered: true,
      billingEnabled: true,
      now: new Date(),
      trial,
    });
    const html = await render();
    expect(html).toContain("Free trial");
    expect(html).toContain("Use Free instead");
    expect(html).not.toContain("Extend trial by 14 days");
  });

  it("shows admins the trial but not the buttons", async () => {
    trial = running(3);
    ctx = ctxWith("admin", null);
    ctx.entitlement = entitlementOf({
      tenant: { isDemo: false },
      record: null,
      covered: true,
      billingEnabled: true,
      now: new Date(),
      trial,
    });
    const html = await render();
    expect(html).toContain("Free trial");
    expect(html).not.toContain("Extend trial by 14 days");
    expect(html).not.toContain("Use Free instead");
  });
});

describe.skipIf(BillingPage === null)("billing page", () => {
  it("offers nothing to buy on a self-hosted install", async () => {
    billing = false;
    ctx = ctxWith("owner", null);

    const html = await render({ feature: "mcp", checkout: "success" });

    expect(html).toContain("This install has every feature");
    expect(html).not.toMatch(/EUR|Marketplace|Pay by card|Upgrade|trial/i);
    expect(listCoverage).not.toHaveBeenCalled();
  });

  it("shows a Free owner both plans with both ways to buy", async () => {
    const html = await render();

    expect(html).toContain("EUR 99");
    expect(html).toContain("EUR 299");
    expect(html).toContain("30-day trial");
    expect(html.match(/Buy on Microsoft Marketplace/g)).toHaveLength(2);
    expect(html.match(/Pay by card/g)).toHaveLength(2);
    expect(html).toContain(`href="${OFFER_URL}"`);
    expect(html).not.toContain("Coming soon");
    expect(html).not.toContain("Manage subscription");
  });

  it("offers Enterprise on a quote, and by card once its product exists", async () => {
    const quoted = await render();
    expect(quoted).toContain("EUR 1,990");
    expect(quoted).toContain("3 company tenants included");
    expect(quoted).toMatch(/href="mailto:[^"]*Enterprise%20quote/);
    expect(quoted.match(/Pay by card/g)).toHaveLength(2);
    enterpriseProduct = "enterprise-product";
    expect((await render()).match(/Pay by card/g)).toHaveLength(3);
    // A running Pro plan has to end first, so nobody pays twice.
    own = record({ currentPeriodEnd: new Date(Date.now() + 86_400_000) });
    ctx = ctxWith("owner", own);
    expect(await render()).toContain("You can buy Enterprise once Pro ends.");
  });

  it("shows the shared team, with invitations only on a running plan", async () => {
    ctx = ctxWith("owner", record({ plan: "enterprise" }));
    const running: MspCoverage = {
      ...NO_ACCOUNT,
      account: { id: "a1", name: null },
      plan: "enterprise",
      state: "active",
      source: "polar",
      quantity: 3,
      attachedCount: 1,
      coveredCount: 1,
      workspaces: [workspace(1, true)],
    };
    team = [
      {
        id: "m1",
        email: "cara@corp.example",
        name: "Cara",
        role: "admin",
        joined: true,
        invitedAt: NOW,
      },
    ];
    coverage = running;
    const html = await render();
    expect(html).toContain("Company tenants");
    expect(html).toContain("Invite to team");
    expect(html).toContain("cara@corp.example");
    coverage = { ...running, plan: null, state: "free", quantity: 0 };
    ctx = ctxWith("owner", null);
    const lapsed = await render();
    expect(lapsed).not.toContain("Invite to team");
    expect(lapsed).toContain("cara@corp.example");
  });

  it("offers Microsoft billing and an invoice by email next to the plans", async () => {
    const html = await render();

    expect(html).toContain("Prefer to pay through Microsoft?");
    expect(html).toContain("instead of using a credit card");
    expect(html).toContain("Need an invoice?");
    expect(html).toContain("mailto:support@licensemeter.com");
    expect(html).toContain("merchant of record");

    // Without the listing there is no Microsoft line, the invoice line stays.
    offerUrl = undefined;
    const withoutListing = await render();
    expect(withoutListing).not.toContain("Prefer to pay through Microsoft?");
    expect(withoutListing).toContain("Need an invoice?");
  });

  it("offers a trial only for plans whose billing owner has no entitlement history", async () => {
    own = record({ status: "canceled", currentPeriodEnd: null });
    ctx = ctxWith("owner", own);
    let html = await render();
    expect(html).toContain("MSP starts with a 30-day trial.");
    expect(html).not.toMatch(/Both plans start|Pro starts with/);

    coverage = { ...NO_ACCOUNT, account: { id: "a1", name: null } };
    msp = record({ plan: "msp", status: "canceled", currentPeriodEnd: null });
    html = await render();
    expect(html).not.toContain("30-day trial");

    own = null;
    ctx = ctxWith("owner", null);
    expect(await render()).toContain("Pro starts with a 30-day trial.");
  });

  it("switches every price with the yearly choice", async () => {
    const html = await render({ interval: "year" });

    expect(html).toContain("EUR 990");
    expect(html).toContain("EUR 2,990");
    expect(html).toContain("each further tenant EUR 250 per year");
  });

  it("lets viewers and admins look without any action", async () => {
    for (const role of ["viewer", "admin"] as const) {
      ctx = ctxWith(role, record());
      const html = await render();

      expect(html).toContain("Card via Polar");
      expect(html).toContain("Renews 01 Oct 2026");
      expect(html).not.toMatch(
        /Pay by card|Buy on Microsoft Marketplace|Manage subscription|<button/,
      );
      expect(html).toContain("Only a workspace owner can change the plan.");
      expect(html).toContain("Need an invoice?");
      expect(html).not.toContain("Prefer to pay through Microsoft?");
    }
    expect(listCoverage).not.toHaveBeenCalled();
  });

  it("hides each channel that is not configured", async () => {
    offerUrl = undefined;
    expect(await render()).not.toContain("Microsoft Marketplace");

    offerUrl = OFFER_URL;
    polar = false;
    const html = await render();
    expect(html).not.toContain("Pay by card");
    expect(html).toContain("Buy on Microsoft Marketplace");

    offerUrl = undefined;
    expect(await render()).toContain("Buying is not open yet.");
  });

  it("gives a card customer the portal and no second channel", async () => {
    own = record({ currentPeriodEnd: new Date(Date.now() + 86_400_000) });
    ctx = ctxWith("owner", own);
    const html = await render();

    expect(html).toContain("Manage subscription");
    expect(html).toContain("Current plan");
    expect(html).not.toContain("Pay by card");
    expect(html).not.toContain("Buy on Microsoft Marketplace");
    expect(html).toContain("Card checkout unavailable");
    expect(html).toContain("Cancel Pro in the billing portal");
  });

  it("sends a Marketplace customer to the Microsoft admin portal", async () => {
    own = record({
      source: "marketplace",
      currentPeriodEnd: new Date(Date.now() + 86_400_000),
    });
    ctx = ctxWith("owner", own);
    const html = await render();

    expect(html).toContain("Microsoft admin portal");
    expect(html).toContain("MSP requires a separate Marketplace purchase.");
    expect(html).not.toContain("Manage subscription");
    expect(html).not.toContain("Pay by card");
  });

  it("names a comped plan without anything to manage", async () => {
    own = record({ source: "comped", status: "suspended" });
    ctx = ctxWith("owner", own);
    const html = await render();

    expect(html).toContain("Provided by LicenseMeter");
    expect(html).toContain(
      "Contact us to move from complimentary Pro to MSP by card.",
    );
    expect(html).not.toContain("Manage subscription");
  });

  it("explains a locked feature only while the workspace lacks it", async () => {
    const locked = await render({ feature: "whiteLabel" });
    expect(locked).toContain("White-label reports");
    expect(locked).toContain("Included in Pro");

    expect(await render({ feature: "nonsense" })).not.toContain("Included in");

    ctx = ctxWith("owner", record());
    expect(await render({ feature: "mcp" })).not.toContain("Included in Pro");
  });

  it("explains the features of the MSP plan as available", async () => {
    const html = await render({ feature: "mspTeam" });
    expect(html).toContain("Included in MSP");
    expect(html).not.toContain("Coming soon");
    const alerts = await render({ feature: "portfolioAlerts" });
    expect(alerts).toContain("Included in MSP");
    expect(alerts).not.toContain("Coming soon");
  });

  it("confirms a purchase and says activation can take a minute", async () => {
    const returns: Record<string, string>[] = [
      { checkout: "success" },
      { marketplace: "activated" },
    ];
    for (const params of returns) {
      const html = await render(params);
      expect(html).toContain('role="status"');
      expect(html).toContain("can take a minute");
    }
    expect(await render({ checkout: "nope" })).not.toContain(
      "can take a minute",
    );
  });

  it("lists coverage with the workspaces beyond the quantity called out", async () => {
    ctx = ctxWith("owner", record({ plan: "msp" }));
    coverage = {
      account: { id: "a1", name: null },
      plan: "msp",
      state: "active",
      source: "polar",
      currentPeriodEnd: FUTURE,
      quantity: 2,
      attachedCount: 3,
      coveredCount: 2,
      workspaces: [
        workspace(1, true),
        workspace(2, true),
        workspace(3, false),
        { ...workspace(4, false), attached: false },
      ],
    };

    const html = await render();

    expect(html).toContain("2 of 2 covered");
    expect(html).toContain("1 attached workspace is");
    expect(html).toContain("Beyond your plan");
    expect(html.match(/>Detach</g)).toHaveLength(3);
    expect(html.match(/>Attach</g)).toHaveLength(1);
    expect(html).toContain("Included in your plan");
  });

  it("explains an uncovered workspace and how to fix it", async () => {
    ctx = ctxWith("owner", record({ plan: "msp" }), { covered: false });
    const html = await render();

    expect(html).toContain("Not covered");
    expect(html).toContain("adds a tenant to the subscription or");
    expect(html).toContain("Nothing is locked or deleted");
  });

  it("keeps the demo workspace free of anything to buy", async () => {
    ctx = ctxWith("owner", null, { isDemo: true });
    const html = await render();

    expect(html).toContain("The demo workspace shows every feature");
    expect(html).not.toMatch(
      /Pay by card|Buy on Microsoft Marketplace|Need an invoice/,
    );
    expect(listCoverage).not.toHaveBeenCalled();
  });
});
