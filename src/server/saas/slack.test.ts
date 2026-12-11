import { afterEach, describe, expect, it, vi } from "vitest";

import { SlackClient } from "~/server/saas/slack";

function mockSlack() {
  const token = "xoxp-test-placeholder";
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
  vi.stubGlobal("fetch", fetch);
  return {
    token,
    fetch,
    client: new SlackClient({ token }),
    reply: (body: object) => fetch.mockResolvedValueOnce(Response.json(body)),
  };
}

const member = (id: string) => ({
  id,
  profile: { email: `${id}@workspace.example` },
});
const billed = { billing_active: true };

afterEach(() => vi.unstubAllGlobals());

describe("SlackClient", () => {
  it("joins paginated members, billing entries and latest sign-ins", async () => {
    const { client, fetch, reply, token } = mockSlack();
    reply({
      ok: true,
      members: [
        { ...member("paid-a"), real_name: "Sample Member" },
        member("free"),
        { ...member("bot"), is_bot: true },
        { ...member("app"), is_app_user: true },
      ],
      response_metadata: { next_cursor: "users next=" },
    });
    reply({
      ok: true,
      members: [
        member("paid-b"),
        { ...member("deleted"), deleted: true },
        { id: "no-email", profile: {} },
        member("missing-billing"),
      ],
      response_metadata: { next_cursor: "" },
    });
    reply({
      ok: true,
      billable_info: { "paid-a": billed, free: { billing_active: false } },
      response_metadata: { next_cursor: "billing next=" },
    });
    reply({
      ok: true,
      billable_info: {
        "paid-b": billed,
        bot: billed,
        app: billed,
        deleted: billed,
        "no-email": billed,
      },
    });
    reply({
      ok: true,
      paging: { pages: 2 },
      logins: [
        { user_id: "paid-a", date_last: 1_700_000_002 },
        { user_id: "paid-b", date_last: 1_700_000_001 },
      ],
    });
    reply({
      ok: true,
      paging: { pages: 2 },
      logins: [
        { user_id: "paid-a", date_last: 1_700_000_000 },
        { user_id: "paid-b", date_last: 1_700_000_003 },
      ],
    });

    await expect(client.getSeats()).resolves.toEqual([
      {
        email: "paid-a@workspace.example",
        displayName: "Sample Member",
        products: ["Slack"],
        status: "active",
        lastActiveAt: new Date(1_700_000_002_000),
      },
      {
        email: "paid-b@workspace.example",
        displayName: null,
        products: ["Slack"],
        status: "active",
        lastActiveAt: new Date(1_700_000_003_000),
      },
    ]);

    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "https://slack.com/api/users.list?limit=200",
      "https://slack.com/api/users.list?limit=200&cursor=users+next%3D",
      "https://slack.com/api/team.billableInfo?limit=200",
      "https://slack.com/api/team.billableInfo?limit=200&cursor=billing+next%3D",
      "https://slack.com/api/team.accessLogs?count=1000&page=1",
      "https://slack.com/api/team.accessLogs?count=1000&page=2",
    ]);
    for (const [, init] of fetch.mock.calls) {
      expect(init?.headers).toEqual({ Authorization: `Bearer ${token}` });
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it("keeps paid seats with unknown activity when access logs are paid only", async () => {
    const { client, reply } = mockSlack();
    reply({ ok: true, members: [member("paid")] });
    reply({ ok: true, billable_info: { paid: billed } });
    reply({ ok: false, error: "paid_only" });
    await expect(client.getSeats()).resolves.toMatchObject([
      { email: "paid@workspace.example", lastActiveAt: null },
    ]);
  });

  it("fails the sync on other access log errors", async () => {
    const { client, reply } = mockSlack();
    reply({ ok: true, members: [member("paid")] });
    reply({ ok: true, billable_info: { paid: billed } });
    reply({ ok: false, error: "missing_scope" });
    await expect(client.getSeats()).rejects.toThrow(
      "Slack team.accessLogs failed (missing_scope)",
    );
  });

  it("reports Slack errors returned with HTTP 200 without exposing the token", async () => {
    const { client, reply, token } = mockSlack();
    reply({ ok: false, error: "invalid_auth", detail: token });
    await expect(client.getSeats()).rejects.toThrow(
      /^Slack users\.list failed \(invalid_auth\)$/,
    );

    reply({ ok: false, error: token });
    await expect(client.getSeats()).rejects.toThrow(
      /^Slack users\.list failed \(unknown_error\)$/,
    );
  });

  it("reports rate limits without retrying", async () => {
    const { client, fetch, token } = mockSlack();
    fetch.mockResolvedValueOnce(new Response(token, { status: 429 }));
    await expect(client.getSeats()).rejects.toThrow(
      /^Slack users\.list failed \(HTTP 429 rate limited\)$/,
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("rejects a repeated cursor instead of returning a partial roster", async () => {
    const { client, fetch, reply } = mockSlack();
    const page = {
      ok: true,
      members: [member("paid")],
      response_metadata: { next_cursor: "same" },
    };
    reply(page);
    reply(page);
    await expect(client.getSeats()).rejects.toThrow(
      "Slack users.list failed (repeated cursor)",
    );
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("caps access logs at 100 pages", async () => {
    const { client, fetch, reply } = mockSlack();
    reply({ ok: true, members: [member("paid")] });
    reply({ ok: true, billable_info: { paid: billed } });
    fetch.mockImplementation(() =>
      Promise.resolve(
        Response.json({ ok: true, paging: { pages: 120 }, logins: [] }),
      ),
    );
    await expect(client.getSeats()).resolves.toMatchObject([
      { email: "paid@workspace.example", lastActiveAt: null },
    ]);
    expect(fetch).toHaveBeenCalledTimes(102);
    expect(fetch.mock.lastCall?.[0]).toContain("count=1000&page=100");
  });

  it("honors the deadline before making requests", async () => {
    const { client, fetch } = mockSlack();
    await expect(client.getSeats(Date.now() - 1)).rejects.toThrow(
      "Slack seat sync ran out of time",
    );
    expect(fetch).not.toHaveBeenCalled();
  });
});
