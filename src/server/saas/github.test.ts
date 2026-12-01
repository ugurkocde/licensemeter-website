import { afterEach, describe, expect, it, vi } from "vitest";

import { GitHubCopilotClient, mapCopilotSeats } from "./github";
import { githubCopilotDefaultPriceCents } from "./registry";

const assignee = { login: "Demo-Dev-01" };
const token = "github_pat_mock";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("mapCopilotSeats", () => {
  it.each([
    ["business", "enterprise", "Copilot Business"],
    ["enterprise", "business", "Copilot Enterprise"],
    ["unknown", "enterprise", "Copilot Enterprise"],
    ["access", "business", "Copilot Business"],
    [undefined, "enterprise", "Copilot Enterprise"],
    [undefined, "unknown", "Copilot Business"],
    [undefined, undefined, "Copilot Business"],
  ])("maps the %s seat plan with %s billing", (plan_type, billing, product) => {
    expect(
      mapCopilotSeats([{ assignee, plan_type }], billing)[0]?.products,
    ).toEqual([product]);
  });

  it("normalizes the login, dates and status and skips missing assignees", () => {
    expect(
      mapCopilotSeats([
        { assignee: null },
        { assignee: {} },
        {
          assignee: { ...assignee, name: "Demo Developer" },
          created_at: "2026-03-01T00:00:00Z",
          last_activity_at: "2026-03-10T00:00:00Z",
          pending_cancellation_date: "2026-04-01",
        },
        { assignee: { login: "Demo-Dev-02" } },
      ]),
    ).toEqual([
      {
        email: "demo-dev-01",
        displayName: "Demo Developer",
        products: ["Copilot Business"],
        status: "pending_cancellation",
        assignedAt: new Date("2026-03-01T00:00:00Z"),
        lastActiveAt: new Date("2026-03-10T00:00:00Z"),
      },
      {
        email: "demo-dev-02",
        displayName: null,
        products: ["Copilot Business"],
        status: "active",
        assignedAt: null,
        lastActiveAt: null,
      },
    ]);
  });
});

describe("GitHubCopilotClient", () => {
  it.each([
    { total: 151, secondPageSize: 51 },
    { total: 200, secondPageSize: 100 },
    { total: undefined, secondPageSize: 50 },
    { total: "100", secondPageSize: 50 },
  ])(
    "reads two pages when the reported total is $total",
    async ({ total, secondPageSize }) => {
      const fetch = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(Response.json({ plan_type: "enterprise" }))
        .mockResolvedValueOnce(
          Response.json({
            total_seats: total,
            seats: Array.from({ length: 100 }, () => ({ assignee: null })),
          }),
        )
        .mockResolvedValueOnce(
          Response.json({
            total_seats: total,
            seats: Array.from({ length: secondPageSize }, () => ({ assignee })),
          }),
        );
      vi.stubGlobal("fetch", fetch);

      const client = new GitHubCopilotClient({ org: "your org/team", token });
      const seats = await client.getSeats();
      expect(seats).toHaveLength(secondPageSize);
      expect(seats[0]?.products).toEqual(["Copilot Enterprise"]);
      const billing =
        "https://api.github.com/orgs/your%20org%2Fteam/copilot/billing";
      expect(fetch.mock.calls.map(([url]) => url)).toEqual([
        billing,
        `${billing}/seats?per_page=100&page=1`,
        `${billing}/seats?per_page=100&page=2`,
      ]);
      for (const [, init] of fetch.mock.calls) {
        expect(init?.signal).toBeInstanceOf(AbortSignal);
        expect(init).toMatchObject({
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2026-03-10",
            "User-Agent": "LicenseMeter",
          },
        });
      }
    },
  );

  it.each([
    { body: null },
    { body: {} },
    { body: { seats: "invalid" } },
    { body: { seats: [{ assignee }, null] } },
    { body: { seats: [42] } },
    { body: { seats: [[]] } },
  ])("rejects a malformed seats response ($body)", async ({ body }) => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json(body));
    vi.stubGlobal("fetch", fetch);
    const client = new GitHubCopilotClient({ org: "your-org", token });

    await expect(client.getSeats()).rejects.toMatchObject({
      message: "GitHub Copilot returned an unexpected seat response",
    });
  });

  it("stops before requesting another page at the sync deadline", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const deadline = Date.now() + 1_000;
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({}))
      .mockImplementationOnce(async () => {
        vi.setSystemTime(deadline);
        return Response.json({
          total_seats: 151,
          seats: Array.from({ length: 100 }, () => ({ assignee })),
        });
      });
    vi.stubGlobal("fetch", fetch);
    const client = new GitHubCopilotClient({ org: "your-org", token });

    await expect(client.getSeats(deadline)).rejects.toThrow(
      "GitHub Copilot seat sync ran out of time",
    );
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("rejects a short page when the reported total says more seats remain", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(
        Response.json({
          total_seats: 151,
          seats: Array.from({ length: 50 }, () => ({ assignee })),
        }),
      );
    vi.stubGlobal("fetch", fetch);
    const client = new GitHubCopilotClient({ org: "your-org", token });

    await expect(client.getSeats()).rejects.toThrow(
      "GitHub Copilot returned fewer seats than reported",
    );
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([401, 403])(
    "reports only the provider and status on HTTP %i",
    async (status) => {
      const fetch = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(Response.json({ plan_type: "business" }))
        .mockResolvedValueOnce(new Response(token, { status }));
      vi.stubGlobal("fetch", fetch);
      const client = new GitHubCopilotClient({ org: "your-org", token });
      await expect(client.getSeats()).rejects.toMatchObject({
        message: `GitHub Copilot request failed (${status})`,
      });
    },
  );

  it("rejects a partial roster after 200 pages", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({}))
      .mockImplementation(() =>
        Promise.resolve(
          Response.json({
            total_seats: 20001,
            seats: Array.from({ length: 100 }, () => ({ assignee: null })),
          }),
        ),
      );
    vi.stubGlobal("fetch", fetch);
    const client = new GitHubCopilotClient({ org: "your-org", token });
    await expect(client.getSeats()).rejects.toThrow(
      "seat list exceeded the page limit",
    );
    expect(fetch).toHaveBeenCalledTimes(201);
  });
});

it("converts EUR reference prices for a non-USD workspace", () => {
  expect(
    githubCopilotDefaultPriceCents("github:Copilot Business", "GBP", 850_000),
  ).toBe(1454);
  expect(
    githubCopilotDefaultPriceCents("github:Copilot Enterprise", "GBP", 850_000),
  ).toBe(2984);
});
