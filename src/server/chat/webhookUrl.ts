import { isIP } from "node:net";

export type ChatProvider = "teams" | "slack" | "webhook";

export function parseChatWebhookUrl(
  provider: ChatProvider,
  raw: string,
): { ok: true; url: URL; hint: string } | { ok: false; error: string } {
  const input = raw.trim();
  const url = input.length <= 2048 ? URL.parse(input) : null;
  if (
    url?.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    isIP(url.hostname.replace(/^\[|\]$/g, "")) ||
    url.hash ||
    url.href.length > 2048
  ) {
    return { ok: false, error: "Enter a valid HTTPS webhook URL on port 443." };
  }

  const { hostname, pathname } = url;
  if (
    hostname === "webhook.office.com" ||
    hostname.endsWith(".webhook.office.com")
  ) {
    return {
      ok: false,
      error:
        "Office 365 connector webhooks have retired. Create a webhook in Teams Workflows instead.",
    };
  }
  if (provider === "slack") {
    if (hostname !== "hooks.slack.com" || !pathname.startsWith("/services/")) {
      return {
        ok: false,
        error: "Enter a Slack Incoming Webhook URL from hooks.slack.com.",
      };
    }
  } else if (
    provider === "teams" &&
    (!(
      hostname.endsWith(".logic.azure.com") ||
      hostname.endsWith(".environment.api.powerplatform.com")
    ) ||
      !pathname.includes("/workflows/"))
  ) {
    return { ok: false, error: "Enter a webhook URL from Teams Workflows." };
  }

  return { ok: true, url, hint: `${hostname}/…` };
}
