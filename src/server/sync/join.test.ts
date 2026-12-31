import { describe, expect, it } from "vitest";

import { DemoGraphClient } from "~/server/graph/demoGraph";
import { skuDefaultPriceCents } from "~/server/graph/skuCatalog";
import {
  PremiumLicenseRequiredError,
  type GraphUser,
} from "~/server/graph/types";
import { analyzeWaste } from "~/server/waste/engine";
import { directoryIdentitiesOf, joinSignals, mailAliasesOf } from "./join";

const NOW = new Date("2026-06-11T00:00:00Z");
const E3 = "05e9a617-0261-4cee-bb44-138d3ef5d965";

const graphUser = (overrides: Partial<GraphUser>): GraphUser => ({
  id: "g-1",
  displayName: "Jane Doe",
  userPrincipalName: "Jane.Doe@contoso.example",
  accountEnabled: true,
  userType: "Member",
  createdDateTime: "2024-01-01T00:00:00Z",
  assignedLicenses: [{ skuId: E3, disabledPlans: [] }],
  licenseAssignmentStates: null,
  signInActivity: null,
  ...overrides,
});

/** Identities exactly as a sync builds them, from the joined users. */
const entraIdentitiesOf = (graphUsers: GraphUser[]) =>
  directoryIdentitiesOf(
    joinSignals({ graphUsers, usageRows: [], copilotRows: [], hasP1: true })
      .users,
  );

describe("mailAliasesOf", () => {
  it("keeps mail and smtp proxies, lowercased and deduped, without the UPN", () => {
    expect(
      mailAliasesOf(
        graphUser({
          mail: "Jane@Contoso.com",
          proxyAddresses: [
            "SMTP:jane@contoso.com",
            "smtp:JANE.DOE@contoso.example",
            "smtp:j.doe@contoso.example",
            "x500:/o=Exchange/ou=Group",
            "smtp:  ",
          ],
        }),
      ),
    ).toEqual(["jane@contoso.com", "j.doe@contoso.example"]);
  });
});

describe("directoryIdentitiesOf", () => {
  it("lists the UPN, mail and every smtp proxy address, lowercased, sorted by address", () => {
    const identities = entraIdentitiesOf([
      graphUser({
        id: "g-1",
        userPrincipalName: "Jane.Doe@contoso.example",
        mail: "jane@contoso.com",
        proxyAddresses: [
          "SMTP:jane@contoso.com",
          "smtp:j.doe@contoso.example",
          "x500:/o=Exchange/ou=Group",
          "smtp:  ",
        ],
      }),
      graphUser({
        id: "g-2",
        displayName: "Second",
        userPrincipalName: "second@contoso.example",
        mail: "JANE@contoso.com",
        accountEnabled: false,
      }),
    ]);
    expect(identities.map((i) => [i.upn, i.graphId])).toEqual([
      ["j.doe@contoso.example", "g-1"],
      ["jane.doe@contoso.example", "g-1"],
      ["jane@contoso.com", "g-1"],
      ["second@contoso.example", "g-2"],
    ]);
    expect(identities[2]).toMatchObject({
      displayName: "Jane Doe",
      accountEnabled: true,
    });
  });

  it("correlates stored rows exactly like the sync that wrote them", () => {
    const users = [
      graphUser({
        mail: "jane@contoso.com",
        proxyAddresses: ["smtp:j.doe@contoso.example"],
      }),
    ];
    const stored = joinSignals({
      graphUsers: users,
      usageRows: [],
      copilotRows: [],
      hasP1: true,
    }).users.map(
      ({ graphId, upn, displayName, accountEnabled, mailAliases }) => ({
        graphId,
        upn,
        displayName,
        accountEnabled,
        mailAliases,
      }),
    );
    expect(directoryIdentitiesOf(stored)).toEqual(entraIdentitiesOf(users));
  });

  const row = (graphId: string, upn: string, mailAliases: string[] = []) => ({
    graphId,
    upn,
    displayName: graphId,
    accountEnabled: true,
    mailAliases,
  });

  it("gives an address to its UPN owner over anyone listing it as an alias", () => {
    const rows = [
      row("u-a", "svc-a@contoso.com", ["b@contoso.com"]),
      row("u-b", "B@contoso.com"),
    ];
    for (const order of [rows, [...rows].reverse()]) {
      const owner = directoryIdentitiesOf(order).find(
        (i) => i.upn === "b@contoso.com",
      );
      expect(owner?.graphId).toBe("u-b");
    }
  });

  it("resolves a shared alias to the lowest graphId in any row order", () => {
    const rows = [
      row("u-2", "two@contoso.com", ["team@contoso.com"]),
      row("u-1", "one@contoso.com", ["team@contoso.com"]),
      row("u-3", "three@contoso.com", ["team@contoso.com"]),
    ];
    const forward = directoryIdentitiesOf(rows);
    expect(directoryIdentitiesOf([...rows].reverse())).toEqual(forward);
    expect(forward.find((i) => i.upn === "team@contoso.com")?.graphId).toBe(
      "u-1",
    );
  });

  it("falls back to the UPN alone when mail and proxy addresses are absent", () => {
    expect(entraIdentitiesOf([graphUser({ mail: null })])).toEqual([
      {
        graphId: "g-1",
        upn: "jane.doe@contoso.example",
        displayName: "Jane Doe",
        accountEnabled: true,
      },
    ]);
  });
});

describe("joinSignals", () => {
  it("joins usage rows by UPN case-insensitively and takes the max activity date", () => {
    const result = joinSignals({
      hasP1: true,
      graphUsers: [
        graphUser({
          signInActivity: {
            lastSignInDateTime: "2026-05-01T08:00:00Z",
            lastNonInteractiveSignInDateTime: null,
          },
        }),
      ],
      usageRows: [
        {
          userPrincipalName: "JANE.DOE@CONTOSO.EXAMPLE",
          exchangeLastActivityDate: "2026-06-01",
          oneDriveLastActivityDate: null,
          sharePointLastActivityDate: null,
          teamsLastActivityDate: "2026-04-01",
        },
      ],
      copilotRows: [],
    });

    expect(result.concealed).toBe(false);
    expect(result.activitySignal).toBe("full");
    expect(result.copilotSignal).toBe("none");
    expect(result.users[0]!.lastActivity?.toISOString().slice(0, 10)).toBe(
      "2026-06-01",
    );
  });

  it("keeps per-user signal on concealed tenants that have P1 sign-ins", () => {
    const result = joinSignals({
      hasP1: true,
      graphUsers: [
        graphUser({
          signInActivity: {
            lastSignInDateTime: "2026-06-01T08:00:00Z",
            lastNonInteractiveSignInDateTime: null,
          },
        }),
      ],
      usageRows: [
        {
          userPrincipalName: "0a1b2c3d4e5f60718293a4b5c6d7e8f9",
          exchangeLastActivityDate: null,
          oneDriveLastActivityDate: null,
          sharePointLastActivityDate: null,
          teamsLastActivityDate: null,
        },
      ],
      copilotRows: [
        {
          userPrincipalName: "ffeeddccbbaa99887766554433221100",
          lastActivityDate: null,
        },
      ],
    });

    expect(result.concealed).toBe(true);
    expect(result.activitySignal).toBe("full");
    expect(result.copilotSignal).toBe("aggregate");
    expect(result.copilotAggregate).toEqual({
      inactiveCount: 1,
      totalCount: 1,
    });
    expect(result.usageAggregate).toEqual({ inactiveCount: 1, totalCount: 1 });
    // Concealed rows must not leak into per-user activity.
    expect(result.users[0]!.lastActivity?.toISOString().slice(0, 10)).toBe(
      "2026-06-01",
    );
  });

  it("degrades to no activity signal without P1 and without usage rows or stored activity", () => {
    const input = {
      hasP1: false,
      graphUsers: [graphUser({})],
      usageRows: [],
      copilotRows: [],
    };
    const result = joinSignals(input);
    // "full" here would flag every user as never active despite zero data.
    expect(result.activitySignal).toBe("none");
    expect(result.copilotSignal).toBe("none");
    expect(result.usageAggregate).toBeUndefined();
    expect(
      joinSignals({ ...input, previousActivity: new Map() }).activitySignal,
    ).toBe("none");
  });

  it("uses unknown coverage when the report is unavailable even without stored users", () => {
    const result = joinSignals({
      hasP1: false,
      graphUsers: [graphUser({})],
      usageRows: [],
      copilotRows: [],
      previousActivity: new Map(),
      reportUnavailable: true,
    });
    expect(result.activitySignal).toBe("unknown");
  });

  it("uses unknown coverage and preserves the Copilot date during an outage without P1", () => {
    const previousCopilot = "2026-05-01";
    const previousCopilotInApp = "2026-04-15";
    const result = joinSignals({
      hasP1: false,
      graphUsers: [graphUser({})],
      usageRows: [],
      copilotRows: [],
      reportUnavailable: true,
      previousActivity: new Map([
        [
          "g-1",
          {
            lastActivity: new Date(previousCopilot),
            workloadActivity: {
              exchange: null,
              oneDrive: null,
              sharePoint: null,
              teams: null,
              copilot: previousCopilot,
              copilotInApp: previousCopilotInApp,
              copilotHasPerAppSignal: true,
            },
          },
        ],
      ]),
    });
    expect(result.activitySignal).toBe("unknown");
    expect(result.users[0]?.workloadActivity.copilot).toBe(previousCopilot);
    expect(result.users[0]?.workloadActivity.copilotInApp).toBe(
      previousCopilotInApp,
    );
    expect(result.users[0]?.copilotInAppLastActivity).toEqual(
      new Date(previousCopilotInApp),
    );
    expect(result.users[0]?.hasCopilotPerAppSignal).toBe(false);
    expect(result.users[0]?.copilotLastActivity).toEqual(
      new Date(previousCopilot),
    );
  });

  it("keeps the full signal without P1 when joinable usage rows exist", () => {
    const result = joinSignals({
      hasP1: false,
      graphUsers: [graphUser({})],
      usageRows: [
        {
          userPrincipalName: "jane.doe@contoso.example",
          exchangeLastActivityDate: "2026-06-01",
          oneDriveLastActivityDate: null,
          sharePointLastActivityDate: null,
          teamsLastActivityDate: null,
        },
      ],
      copilotRows: [],
    });
    expect(result.activitySignal).toBe("full");
  });

  it("degrades to no activity signal without P1 and with concealed reports", () => {
    const result = joinSignals({
      hasP1: false,
      graphUsers: [graphUser({})],
      usageRows: [
        {
          userPrincipalName: "0a1b2c3d4e5f60718293a4b5c6d7e8f9",
          exchangeLastActivityDate: null,
          oneDriveLastActivityDate: null,
          sharePointLastActivityDate: null,
          teamsLastActivityDate: null,
        },
      ],
      copilotRows: [],
    });
    expect(result.activitySignal).toBe("none");
  });

  it("does not treat report rows with a plain non-email UPN as concealed", () => {
    const result = joinSignals({
      hasP1: false,
      graphUsers: [graphUser({})],
      usageRows: [
        {
          userPrincipalName: "jane.doe",
          exchangeLastActivityDate: "2026-06-01",
          oneDriveLastActivityDate: null,
          sharePointLastActivityDate: null,
          teamsLastActivityDate: null,
        },
      ],
      copilotRows: [],
    });
    expect(result.concealed).toBe(false);
    expect(result.activitySignal).toBe("full");
  });

  it("keeps activitySignal and per-user lastActivity intact when activations are concealed but D90 usage is unconcealed", () => {
    const result = joinSignals({
      hasP1: false,
      graphUsers: [graphUser({})],
      usageRows: [
        {
          userPrincipalName: "jane.doe@contoso.example",
          exchangeLastActivityDate: "2026-06-01",
          oneDriveLastActivityDate: null,
          sharePointLastActivityDate: null,
          teamsLastActivityDate: null,
        },
      ],
      copilotRows: [],
      activationRows: [
        {
          userPrincipalName: "0a1b2c3d4e5f60718293a4b5c6d7e8f9",
          productType: "MICROSOFT 365 APPS FOR ENTERPRISE",
          windows: 0,
          mac: 0,
          activatedOnSharedComputer: false,
        },
      ],
    });
    expect(result.concealed).toBe(false);
    expect(result.activitySignal).toBe("full");
    expect(result.users[0]!.lastActivity?.toISOString().slice(0, 10)).toBe(
      "2026-06-01",
    );
    expect(result.users[0]!.usageProfile).toBeNull();
  });

  it("keeps unknown activation counts as null through aggregation while explicit zeros stay 0", () => {
    const result = joinSignals({
      hasP1: true,
      reportRefreshDates: { activations: "2026-12-01" },
      graphUsers: [
        graphUser({
          id: "u-blank",
          userPrincipalName: "blank@contoso.example",
        }),
        graphUser({ id: "u-zero", userPrincipalName: "zero@contoso.example" }),
        graphUser({ id: "u-pos", userPrincipalName: "pos@contoso.example" }),
      ],
      usageRows: [],
      copilotRows: [],
      rightSizeReports: { activations: true, appUsage: false, mailbox: false },
      activationRows: [
        {
          userPrincipalName: "blank@contoso.example",
          productType: "MICROSOFT 365 APPS FOR ENTERPRISE",
          windows: null,
          mac: 0,
          activatedOnSharedComputer: false,
        },
        {
          userPrincipalName: "zero@contoso.example",
          productType: "MICROSOFT 365 APPS FOR ENTERPRISE",
          windows: 0,
          mac: 0,
          activatedOnSharedComputer: false,
        },
        {
          userPrincipalName: "pos@contoso.example",
          productType: "MICROSOFT 365 APPS FOR ENTERPRISE",
          windows: 2,
          mac: null,
          activatedOnSharedComputer: false,
        },
      ],
    });
    const byId = new Map(result.users.map((u) => [u.graphId, u.usageProfile]));
    expect(byId.get("u-blank")).toBeNull();
    expect(byId.get("u-zero")?.desktopActivations).toBe(0);
    expect(byId.get("u-zero")?.activationsObservedAt).toBe("2026-12-01");
    expect(byId.get("u-pos")?.desktopActivations).toBe(2);
  });

  it("maps missing activation rows to 0 only when the activations report was retrieved and unconcealed", () => {
    const retrieved = joinSignals({
      hasP1: true,
      reportRefreshDates: { activations: "2026-12-02" },
      graphUsers: [
        graphUser({ id: "u1", userPrincipalName: "no-row@contoso.example" }),
      ],
      usageRows: [],
      copilotRows: [],
      activationRows: [],
      rightSizeReports: { activations: true, appUsage: false, mailbox: false },
    });
    expect(retrieved.users[0]!.usageProfile?.desktopActivations).toBe(0);
    expect(retrieved.users[0]!.usageProfile?.activationsObservedAt).toBe(
      "2026-12-02",
    );

    const unavailable = joinSignals({
      hasP1: true,
      graphUsers: [
        graphUser({ id: "u1", userPrincipalName: "no-row@contoso.example" }),
      ],
      usageRows: [],
      copilotRows: [],
      activationRows: [],
      rightSizeReports: { activations: false, appUsage: false, mailbox: false },
    });
    expect(unavailable.users[0]!.usageProfile).toBeNull();

    const concealed = joinSignals({
      hasP1: true,
      graphUsers: [
        graphUser({ id: "u1", userPrincipalName: "no-row@contoso.example" }),
      ],
      usageRows: [],
      copilotRows: [],
      activationRows: [],
      rightSizeReports: { activations: true, appUsage: false, mailbox: false },
      reportsConcealed: true,
    });
    expect(concealed.users[0]!.usageProfile).toBeNull();
  });

  it("retains stored fields and observation dates only for failed reports while overwriting successful reports", () => {
    const previousUsageProfiles = new Map([
      [
        "u1",
        {
          desktopActivations: 0,
          desktopAppUse: false,
          appLastActivity: "2026-11-20",
          mailboxBytes: 5_000_000_000,
          hasArchive: false,
          recipientType: "User",
          observedAt: "2026-11-25",
          activationsObservedAt: "2026-11-25",
          appUsageObservedAt: "2026-11-24",
          mailboxObservedAt: "2026-11-25",
        },
      ],
    ]);

    // Activations failed; appUsage succeeded (no row -> clears); mailbox succeeded (updated size).
    const result = joinSignals({
      hasP1: true,
      reportRefreshDates: { mailbox: "2026-12-03" },
      graphUsers: [
        graphUser({ id: "u1", userPrincipalName: "jane.doe@contoso.example" }),
      ],
      usageRows: [],
      copilotRows: [],
      activationRows: [],
      appUsageRows: [],
      mailboxRows: [
        {
          userPrincipalName: "jane.doe@contoso.example",
          storageUsedBytes: 80_000_000_000,
          hasArchive: true,
          recipientType: "User",
        },
      ],
      rightSizeReports: { activations: false, appUsage: true, mailbox: true },
      previousUsageProfiles,
    });

    expect(result.users[0]!.usageProfile).toEqual({
      desktopActivations: 0,
      desktopAppUse: null,
      appLastActivity: null,
      mailboxBytes: 80_000_000_000,
      hasArchive: true,
      recipientType: "User",
      observedAt: "2026-12-03",
      activationsObservedAt: "2026-11-25",
      appUsageObservedAt: null,
      mailboxObservedAt: "2026-12-03",
    });
  });

  it("counts Microsoft 365 apps usage as activity, unless names are concealed", () => {
    const args = {
      hasP1: true,
      graphUsers: [graphUser({})],
      usageRows: [],
      copilotRows: [],
      appUsageRows: [
        {
          userPrincipalName: "jane.doe@contoso.example",
          desktopAppUse: true,
          lastActivityDate: "2026-06-01",
        },
      ],
    };
    expect(joinSignals(args).users[0]!.lastActivity).toEqual(
      new Date("2026-06-01"),
    );
    expect(
      joinSignals({ ...args, reportsConcealed: true }).users[0]!.lastActivity,
    ).toBeNull();
  });

  it("marks only accounts that are currently synced from on-premises AD", () => {
    const synced = [true, false, null].map(
      (onPremisesSyncEnabled) =>
        joinSignals({
          hasP1: true,
          graphUsers: [graphUser({ onPremisesSyncEnabled })],
          usageRows: [],
          copilotRows: [],
        }).users[0]!.workloadActivity.onPremisesSynced,
    );
    expect(synced).toEqual([true, undefined, undefined]);
  });

  it("prefers licenseAssignmentStates (group info) over assignedLicenses", () => {
    const result = joinSignals({
      hasP1: true,
      graphUsers: [
        graphUser({
          licenseAssignmentStates: [
            {
              skuId: E3,
              assignedByGroup: "group-1",
              disabledPlans: null,
              state: "Active",
            },
          ],
        }),
      ],
      usageRows: [],
      copilotRows: [],
    });
    expect(result.users[0]!.licenses).toEqual([
      {
        skuId: E3,
        assignedByGroup: "group-1",
        assignedVia: ["group-1"],
        disabledPlans: [],
        state: "Active",
      },
    ]);
  });
});

describe("demo tenant end-to-end analysis", () => {
  const runDemo = async () => {
    const client = new DemoGraphClient({ now: NOW });
    const [skus, graphUsers, usageReport, copilotRows] = await Promise.all([
      client.getSubscribedSkus(),
      client.listUsers({ includeSignInActivity: true }),
      client.getActiveUserDetail("D90"),
      client.getCopilotUsage("D90"),
    ]);
    const joined = joinSignals({
      graphUsers,
      usageRows: usageReport.rows,
      copilotRows,
      hasP1: true,
    });
    const prices = Object.fromEntries(
      skus.map((s) => [s.skuId, skuDefaultPriceCents(s.skuId)]),
    );
    return analyzeWaste({
      users: joined.users,
      skus: skus.map((s) => ({
        skuId: s.skuId,
        skuPartNumber: s.skuPartNumber,
        prepaidEnabled: s.prepaidUnits.enabled,
        consumedUnits: s.consumedUnits,
      })),
      prices,
      now: NOW,
      activitySignal: joined.activitySignal,
      copilotSignal: joined.copilotSignal,
      usageAggregate: joined.usageAggregate,
      copilotAggregate: joined.copilotAggregate,
    });
  };

  it("produces findings for all six rules with positive total impact", async () => {
    const findings = await runDemo();
    const byRule = (rule: string) => findings.filter((f) => f.rule === rule);

    expect(byRule("disabled_account_with_license")).toHaveLength(8);
    expect(byRule("never_active")).toHaveLength(6);
    expect(byRule("inactive_90d")).toHaveLength(12);
    expect(byRule("licensed_guest")).toHaveLength(3);
    expect(byRule("copilot_unused")).toHaveLength(14);
    expect(byRule("shelfware")).toHaveLength(5);

    const total = findings.reduce((s, f) => s + f.monthlyImpactCents, 0);
    expect(total).toBeGreaterThan(100_000); // > 1,000 EUR/month of demo waste
  });

  it("rejects sign-in activity requests when the demo tenant lacks P1", async () => {
    const client = new DemoGraphClient({ hasP1: false, now: NOW });
    await expect(
      client.listUsers({ includeSignInActivity: true }),
    ).rejects.toBeInstanceOf(PremiumLicenseRequiredError);
    await expect(
      client.listUsers({ includeSignInActivity: false }),
    ).resolves.toHaveLength(155);
  });
});

it.each([
  [null, "group-a"],
  ["group-a", "group-b"],
])("combines assignment paths %s and %s for the same SKU", (first, second) => {
  const joined = joinSignals({
    graphUsers: [
      graphUser({
        licenseAssignmentStates: [first, second].map((assignedByGroup) => ({
          skuId: E3,
          assignedByGroup,
          disabledPlans: [],
          state: "Active",
        })),
      }),
    ],
    usageRows: [],
    copilotRows: [],
    hasP1: true,
  });
  expect(joined.users[0]?.licenses).toEqual([
    expect.objectContaining({ skuId: E3, assignedVia: [first, second] }),
  ]);
});
