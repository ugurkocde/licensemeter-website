import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as schema from "~/server/db/schema";
import type * as EmailModule from "~/server/email";
import {
  freshDb,
  seedProPlan,
  seedTenant,
  type TestDb,
} from "~/server/mcp/testHarness";

/**
 * The reverse trial emails against a real database: who gets them, the
 * ledger, the 24-hour gap and the cap, and the cases that send nothing (a
 * purchase, an early end, an unsubscribe, the switch off). Only the Resend
 * call and ops notifications are stubbed.
 */

let currentDb: TestDb;
let enabled = true;

type SendArgs = {
  to: string[];
  subject: string;
  html: string;
  headers?: Record<string, string>;
  replyTo?: string;
};
let receipts = 0;
const sendEmailMock = vi.fn((_args: SendArgs) =>
  Promise.resolve({ id: `re_${++receipts}` }),
);
const notifyOpsMock = vi.fn((_text: string, _opts?: unknown) =>
  Promise.resolve(),
);

vi.mock("server-only", () => ({}));
vi.mock("~/env", () => ({
  env: { NODE_ENV: "test", AUTH_SECRET: "test-secret-test-secret-test-secret" },
  siteUrl: () => "https://licensemeter.test",
  billingEnabled: () => true,
  reverseTrialEnabled: () => enabled,
}));
vi.mock("~/server/db", () => ({
  db: new Proxy(
    {},
    {
      get: (_t, prop) =>
        (currentDb as unknown as Record<string | symbol, unknown>)[prop],
    },
  ),
  schema,
}));
vi.mock("~/server/email", async (original) => ({
  ...(await original<typeof EmailModule>()),
  emailEnabled: () => true,
  sendEmailWithReceipt: (args: SendArgs) => sendEmailMock(args),
}));
vi.mock("~/server/ops", () => ({
  notifyOps: (text: string, opts?: unknown) => notifyOpsMock(text, opts),
}));

const { runTrialEmailJob } = await import("./trialEmails");
const store = await import("./trialStore");
const { POST: unsubscribe } = await import("~/app/api/unsubscribe/route");

const DAY = 86_400_000;
const START = new Date("2026-12-01T09:00:00Z");
const at = (days: number) => new Date(START.getTime() + days * DAY);
const TID = "aaaaaaaa-1111-2222-3333-444444444444";

let tenant: schema.TenantRow;

const member = (
  email: string,
  role: "owner" | "admin" | "viewer",
  overrides: Partial<typeof schema.memberships.$inferInsert> = {},
) =>
  currentDb
    .insert(schema.memberships)
    .values({
      tenantId: tenant.id,
      email,
      oid: `oid-${email}`,
      role,
      ...overrides,
    })
    .returning()
    .then((r) => r[0]!);

const subjects = () => sendEmailMock.mock.calls.map(([a]) => a.subject);

beforeEach(async () => {
  currentDb = await freshDb();
  enabled = true;
  sendEmailMock.mockClear();
  notifyOpsMock.mockClear();
  tenant = await seedTenant(currentDb, 1, { tid: TID, name: "Contoso" });
  await currentDb.insert(schema.syncRuns).values({
    tenantId: tenant.id,
    status: "success",
    steps: [],
    finishedAt: START,
  });
  await store.startTrial(tenant, "first_sync", START);
});

describe("runTrialEmailJob", () => {
  it("emails owners and admins at the start, once, and tells Ugur about the trial", async () => {
    await member("owner@contoso.test", "owner");
    await member("admin@contoso.test", "admin");
    await member("viewer@contoso.test", "viewer");
    await member("pending@contoso.test", "admin", { oid: null });

    expect(notifyOpsMock).toHaveBeenCalledWith(
      expect.stringContaining("new reverse trial"),
      expect.objectContaining({ logLevel: "info" }),
    );
    const first = await runTrialEmailJob({ now: at(0.1) });
    expect(first).toMatchObject({ sent: 2, failed: 0 });
    expect(sendEmailMock.mock.calls.map(([a]) => a.to[0]).sort()).toEqual([
      "admin@contoso.test",
      "owner@contoso.test",
    ]);
    expect(subjects()[0]).toBe("Pro is on for Contoso: 14 days, no card");
    const [args] = sendEmailMock.mock.calls[0]!;
    expect(args.replyTo).toBe("support@licensemeter.com");
    expect(args.headers?.["List-Unsubscribe"]).toContain("j=trial");

    expect(await runTrialEmailJob({ now: at(0.2) })).toMatchObject({ sent: 0 });
    expect(sendEmailMock).toHaveBeenCalledTimes(2);
  });

  it("keeps 24 hours between emails and sends each step once", async () => {
    await member("owner@contoso.test", "owner");
    await runTrialEmailJob({ now: at(0.1) });
    // Day 9.5 is inside the ending window; the start went out 9 days ago.
    await runTrialEmailJob({ now: at(9.5) });
    await runTrialEmailJob({ now: at(9.6) });
    await runTrialEmailJob({ now: at(13.2) });
    await runTrialEmailJob({ now: at(13.3) });
    await runTrialEmailJob({ now: at(15) });
    expect(subjects()).toEqual([
      "Pro is on for Contoso: 14 days, no card",
      "5 days left on your Pro trial",
      "Your Pro trial ends tomorrow",
      "Your Pro trial has ended",
    ]);
  });

  it("holds the next step back until a day has passed since the last email", async () => {
    await member("owner@contoso.test", "owner");
    // Ending email with 1.1 days left; the last-day email falls due 0.2 days
    // later but has to wait for the gap.
    await runTrialEmailJob({ now: at(12.9) });
    await runTrialEmailJob({ now: at(13.1) });
    expect(subjects()).toEqual(["1 day left on your Pro trial"]);
    await runTrialEmailJob({ now: at(13.95) });
    expect(subjects()).toEqual([
      "1 day left on your Pro trial",
      "Your Pro trial ends today",
    ]);
  });

  it("retries a recipient whose send failed without mailing the others again", async () => {
    await member("owner@contoso.test", "owner");
    await member("admin@contoso.test", "admin");
    sendEmailMock.mockImplementation((args: SendArgs) =>
      args.to[0] === "admin@contoso.test"
        ? Promise.reject(new Error("provider down"))
        : Promise.resolve({ id: `re_${++receipts}` }),
    );
    await runTrialEmailJob({ now: at(0.1) });
    sendEmailMock.mockImplementation(() =>
      Promise.resolve({ id: `re_${++receipts}` }),
    );
    sendEmailMock.mockClear();
    // Next day, still inside the start window: only the admin is retried.
    await runTrialEmailJob({ now: at(1.1) });
    expect(sendEmailMock.mock.calls.map(([a]) => a.to[0])).toEqual([
      "admin@contoso.test",
    ]);
  });

  it("takes over a claim left by a run that died mid-send", async () => {
    await member("owner@contoso.test", "owner");
    await currentDb.insert(schema.emailDeliveries).values({
      tenantId: tenant.id,
      job: "trial",
      periodKey: `trial:${START.toISOString()}:start`,
      recipient: "owner@contoso.test",
      status: "claimed",
      claimedAt: at(0.05),
    });
    await runTrialEmailJob({ now: at(0.1) });
    expect(subjects()).toEqual(["Pro is on for Contoso: 14 days, no card"]);
  });

  it("sends nothing after a purchase or an early end", async () => {
    await member("owner@contoso.test", "owner");
    await seedProPlan(currentDb, tenant.id);
    await runTrialEmailJob({ now: at(0.1) });
    expect(sendEmailMock).not.toHaveBeenCalled();

    await currentDb.delete(schema.entitlements);
    await store.endTrialEarly(tenant, at(1));
    await runTrialEmailJob({ now: at(10) });
    await runTrialEmailJob({ now: at(15) });
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("sends nothing with the switch off", async () => {
    await member("owner@contoso.test", "owner");
    enabled = false;
    expect(await runTrialEmailJob({ now: at(0.1) })).toMatchObject({
      tenants: 0,
      sent: 0,
    });
  });

  it("respects the unsubscribe link and the personal opt-out", async () => {
    await member("owner@contoso.test", "owner");
    await member("admin@contoso.test", "admin", { trialOptOut: true });
    await runTrialEmailJob({ now: at(0.1) });
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    const link = sendEmailMock.mock.calls[0]![0].headers![
      "List-Unsubscribe"
    ]!.slice(1, -1);
    const res = await unsubscribe(new NextRequest(link, { method: "POST" }));
    expect(res.status).toBe(200);
    await runTrialEmailJob({ now: at(9.5) });
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
  });

  it("never emails a workspace that has not synced", async () => {
    await currentDb.delete(schema.syncRuns);
    await member("owner@contoso.test", "owner");
    expect(await runTrialEmailJob({ now: at(0.1) })).toMatchObject({
      tenants: 0,
      sent: 0,
    });
  });
});
