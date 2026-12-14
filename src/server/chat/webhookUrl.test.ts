import { describe, expect, it } from "vitest";

import { parseChatWebhookUrl, type ChatProvider } from "./webhookUrl";

describe("chat webhook URLs", () => {
  it.each([
    [
      "slack",
      " https://hooks.slack.com/services/example/path/private-tail?sig=example-secret ",
    ],
    [
      "teams",
      "https://example.logic.azure.com:443/workflows/example/triggers/manual/paths/invoke?sig=example-secret",
    ],
    [
      "teams",
      "https://example.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/example?sig=example-secret",
    ],
  ] as const)(
    "accepts %s and keeps secrets out of the hint",
    (provider, raw) => {
      const result = parseChatWebhookUrl(provider, raw);
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(result.error);
      expect(result.url.search).toBe("?sig=example-secret");
      expect(result.hint).toBe(`${result.url.hostname}/…`);
    },
  );

  it.each<[ChatProvider, string]>([
    ["slack", "http://hooks.slack.com/services/example"],
    ["slack", "https://127.0.0.1/services/example"],
    ["slack", "https://0x7f000001/services/example"],
    ["teams", "https://[::1]/workflows/example"],
    ["slack", "https://example:secret@hooks.slack.com/services/example"],
    ["slack", "https://hooks.slack.com:444/services/example"],
    ["slack", "https://hooks.slack.com.evil.test/services/example"],
    ["slack", "https://hooks.slack.com/not-services/example"],
    ["teams", "https://evil-logic.azure.com/workflows/example"],
    ["teams", "https://example.logic.azure.com.evil.test/workflows/example"],
    ["teams", "https://example.logic.azure.com/no-workflow/example"],
    ["teams", `https://example.logic.azure.com/workflows/${"a".repeat(2048)}`],
  ])("rejects a malformed or unapproved %s URL (%s)", (provider, input) => {
    expect(parseChatWebhookUrl(provider, input)).toMatchObject({ ok: false });
  });

  it("explains how to replace a retired connector", () => {
    expect(
      parseChatWebhookUrl(
        "teams",
        "https://example.webhook.office.com/webhookb2/example",
      ),
    ).toEqual({
      ok: false,
      error:
        "Office 365 connector webhooks have retired. Create a webhook in Teams Workflows instead.",
    });
  });
});

it("accepts custom HTTPS endpoints but refuses credentials, IPs, insecure URLs and fragments", () => {
  expect(
    parseChatWebhookUrl(
      "webhook",
      "https://automation.example.test/events?token=secret",
    ),
  ).toMatchObject({ ok: true, hint: "automation.example.test/…" });
  for (const url of [
    "http://automation.example.test/events",
    "https://127.0.0.1/events",
    "https://user:pass@automation.example.test/events",
    "https://automation.example.test:8443/events",
    "https://automation.example.test/events#secret",
  ]) {
    expect(parseChatWebhookUrl("webhook", url)).toMatchObject({ ok: false });
  }
});
