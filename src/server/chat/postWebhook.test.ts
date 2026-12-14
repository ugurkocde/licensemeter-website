import { lookup } from "node:dns/promises";
import type { LookupAddress, LookupAllOptions } from "node:dns";
import { EventEmitter } from "node:events";
import { request } from "node:https";
import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { postChatWebhook } from "./postWebhook";

vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));
vi.mock("node:https", () => ({ request: vi.fn() }));

const resolveHost = vi.mocked(
  lookup as (
    host: string,
    options: LookupAllOptions,
  ) => Promise<LookupAddress[]>,
);
const makeRequest = vi.mocked(request);
const url =
  "https://example.logic.azure.com/workflows/example?sig=example-secret";
const publicAddress = { address: "8.8.8.8", family: 4 };

beforeEach(() => {
  vi.resetAllMocks();
  resolveHost.mockResolvedValue([publicAddress]);
});

function respond(statusCode: number) {
  const destroy = vi.fn();
  const req = Object.assign(new EventEmitter(), { end: vi.fn() });
  makeRequest.mockImplementation((...args) => {
    const callback = args[2] as (response: IncomingMessage) => void;
    queueMicrotask(() =>
      callback({ statusCode, destroy } as unknown as IncomingMessage),
    );
    return req as unknown as ReturnType<typeof request>;
  });
  return { req, destroy };
}

describe("webhook delivery", () => {
  it.each([
    "0.0.0.0",
    "10.0.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "192.168.0.1",
    "100.64.0.1",
    "224.0.0.1",
    "::",
    "::1",
    "::ffff:127.0.0.1",
    "fd12::1",
    "fe80::1",
    "ff02::1",
  ])("blocks %s even alongside a public address", async (address) => {
    resolveHost.mockResolvedValue([
      publicAddress,
      { address, family: isIP(address) },
    ]);
    await expect(postChatWebhook("teams", url, {})).resolves.toEqual({
      ok: false,
      error: "blocked address",
    });
    expect(makeRequest).not.toHaveBeenCalled();
  });

  it("rechecks the destination and caps the body before DNS", async () => {
    await expect(postChatWebhook("slack", url, {})).resolves.toEqual({
      ok: false,
      error: "invalid webhook URL",
    });
    await expect(
      postChatWebhook("teams", url, "x".repeat(24_001)),
    ).resolves.toEqual({ ok: false, error: "payload too large" });
    expect(resolveHost).not.toHaveBeenCalled();
  });

  it("pins the checked address for TLS and accepts a Teams 202", async () => {
    const { req, destroy } = respond(202);
    await expect(
      postChatWebhook("teams", url, { text: "example" }),
    ).resolves.toEqual({ ok: true });
    expect(resolveHost).toHaveBeenCalledWith("example.logic.azure.com", {
      all: true,
    });
    const [target, opts] = makeRequest.mock.calls[0]!;
    expect(target).toEqual(new URL(url));
    expect(opts).toMatchObject({
      method: "POST",
      agent: false,
      headers: { "content-type": "application/json" },
    });
    const connect = vi.fn();
    (
      opts as {
        lookup: (
          hostname: string,
          opts: object,
          callback: typeof connect,
        ) => void;
      }
    ).lookup("example.logic.azure.com", {}, connect);
    expect(connect).toHaveBeenCalledWith(
      null,
      publicAddress.address,
      publicAddress.family,
    );
    expect(req.end).toHaveBeenCalledWith('{"text":"example"}');
    expect(destroy).toHaveBeenCalledOnce();
  });

  it.each([302, 404])(
    "reports only HTTP %i with no follow-up request",
    async (status) => {
      respond(status);
      await expect(postChatWebhook("teams", url, {})).resolves.toEqual({
        ok: false,
        error: `HTTP ${status}`,
      });
      expect(makeRequest).toHaveBeenCalledOnce();
    },
  );

  it("substitutes a generic error for URL-bearing network errors", async () => {
    resolveHost.mockRejectedValue(new Error(url));
    await expect(postChatWebhook("teams", url, {})).resolves.toEqual({
      ok: false,
      error: "connection failed",
    });
  });
});

it("signs the exact generic request bytes with a stable id and fresh attempt timestamp", async () => {
  const { createHmac } = await import("node:crypto");
  const { req } = respond(204);
  const payload = { id: "event-id", data: "Unicode € and spaces" };
  const signing = {
    secret: "a".repeat(32),
    id: "event-id",
    timestamp: 1234567890,
  };
  expect(
    await postChatWebhook(
      "webhook",
      "https://automation.example.test/events",
      payload,
      signing,
    ),
  ).toEqual({ ok: true });
  const body = JSON.stringify(payload);
  expect(req.end).toHaveBeenCalledWith(body);
  expect(makeRequest.mock.calls[0]?.[1]).toMatchObject({
    headers: {
      "webhook-id": signing.id,
      "webhook-timestamp": "1234567890",
      "webhook-signature": `v1=${createHmac("sha256", signing.secret).update(`${signing.id}.${signing.timestamp}.${body}`).digest("hex")}`,
    },
  });
});

it("requires generic signatures and enforces public DNS and no redirects for custom endpoints", async () => {
  const url = "https://automation.example.test/events";
  expect(await postChatWebhook("webhook", url, {})).toMatchObject({
    ok: false,
  });
  expect(makeRequest).not.toHaveBeenCalled();
  resolveHost.mockResolvedValue([{ address: "127.0.0.1", family: 4 }]);
  const signing = { secret: "a".repeat(32), id: "event-id" };
  expect(await postChatWebhook("webhook", url, {}, signing)).toEqual({
    ok: false,
    error: "blocked address",
  });
  expect(makeRequest).not.toHaveBeenCalled();
  resolveHost.mockResolvedValue([publicAddress]);
  respond(302);
  expect(await postChatWebhook("webhook", url, {}, signing)).toEqual({
    ok: false,
    error: "HTTP 302",
  });
  expect(makeRequest).toHaveBeenCalledTimes(1);
});
