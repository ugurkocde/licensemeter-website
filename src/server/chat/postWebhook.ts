import { createHmac } from "node:crypto";
import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { BlockList } from "node:net";

import { parseChatWebhookUrl, type ChatProvider } from "./webhookUrl";

const blockedV4 = new BlockList();
for (const [network, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const) {
  blockedV4.addSubnet(network, bits, "ipv4");
}

const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const blockedV6 = new BlockList();
for (const [network, bits] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const) {
  blockedV6.addSubnet(network, bits, "ipv6");
}

const isPublic = ({ address, family }: { address: string; family: number }) =>
  family === 4
    ? !blockedV4.check(address, "ipv4")
    : family === 6 &&
      globalV6.check(address, "ipv6") &&
      !blockedV6.check(address, "ipv6");

export type ChatDelivery = { ok: true } | { ok: false; error: string };

export async function postChatWebhook(
  provider: ChatProvider,
  raw: string,
  payload: unknown,
  signing?: { secret: string; id: string; timestamp?: number },
): Promise<ChatDelivery> {
  const parsed = parseChatWebhookUrl(provider, raw);
  if (!parsed.ok) return { ok: false, error: "invalid webhook URL" };

  const signal = AbortSignal.timeout(10_000);
  let abortLookup: (() => void) | undefined;
  try {
    const body = JSON.stringify(payload);
    if (provider === "webhook" && !signing)
      return { ok: false, error: "signing secret unavailable" };
    const signatureHeaders = signing
      ? webhookSignatureHeaders(body, signing)
      : {};
    if (Buffer.byteLength(body) > 24_000)
      return { ok: false, error: "payload too large" };

    const addresses = await Promise.race([
      lookup(parsed.url.hostname, { all: true }),
      new Promise<never>((_, reject) => {
        abortLookup = () => reject(new Error("timeout"));
        signal.addEventListener("abort", abortLookup, { once: true });
      }),
    ]);
    const [target] = addresses;
    if (!target || addresses.some((address) => !isPublic(address)))
      return { ok: false, error: "blocked address" };

    // Pin the TLS connection to the checked DNS answer while keeping the
    // webhook host for SNI and certificate verification. Core HTTPS does
    // not follow redirects or perform another lookup with this callback.
    return await new Promise<ChatDelivery>((resolve, reject) => {
      const req = request(
        parsed.url,
        {
          method: "POST",
          agent: false,
          family: target.family,
          lookup: (_host, _options, callback) =>
            callback(null, target.address, target.family),
          headers: {
            "content-type": "application/json",
            "content-length": Buffer.byteLength(body),
            ...signatureHeaders,
          },
          signal,
        },
        (response) => {
          const status = response.statusCode ?? 0;
          response.destroy();
          resolve(
            status >= 200 && status < 300
              ? { ok: true }
              : {
                  ok: false,
                  error: status ? `HTTP ${status}` : "delivery failed",
                },
          );
        },
      );
      req.once("error", reject);
      req.end(body);
    });
  } catch {
    return {
      ok: false,
      error: signal.aborted ? "timeout" : "connection failed",
    };
  } finally {
    if (abortLookup) signal.removeEventListener("abort", abortLookup);
  }
}

/** Sign the exact UTF-8 bytes sent, with an attempt timestamp and stable delivery id. */
export function webhookSignatureHeaders(
  body: string,
  signing: { secret: string; id: string; timestamp?: number },
) {
  const timestamp = String(signing.timestamp ?? Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", signing.secret)
    .update(`${signing.id}.${timestamp}.${body}`, "utf8")
    .digest("hex");
  return {
    "webhook-id": signing.id,
    "webhook-timestamp": timestamp,
    "webhook-signature": `v1=${signature}`,
  };
}
