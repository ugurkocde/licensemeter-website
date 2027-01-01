import { createHmac } from "node:crypto";
import { after } from "next/server";

import { opsErrorCodes } from "./opsError";

// Stay independent of the alert ledger even when the database is down.
const cooldowns = new Map<string, number>();

type Crash = {
  route: string;
  kind: string | null;
  message: string;
  stack: string | null;
};

export async function sendErrorWebhook(
  key: string,
  cooldownMs: number,
  rawErr: unknown,
  crash: Crash,
) {
  const url = process.env.OPS_ERROR_WEBHOOK_URL;
  if (!url) return;
  const now = Date.now();
  for (const [k, expiry] of cooldowns) {
    if (expiry <= now) cooldowns.delete(k);
  }
  if (cooldowns.has(key) || cooldowns.size >= 20) return;
  cooldowns.set(key, now + cooldownMs);

  const delivery = (async () => {
    try {
      const body = JSON.stringify({
        ...crash,
        commit: process.env.VERCEL_GIT_COMMIT_SHA ?? null,
        deployment: process.env.VERCEL_URL ?? null,
        timestamp: new Date(now).toISOString(),
        ...opsErrorCodes(rawErr),
      });
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      const secret = process.env.OPS_ERROR_WEBHOOK_SECRET;
      if (secret) {
        const t = Math.floor(now / 1000);
        const signature = createHmac("sha256", secret)
          .update(`${t}.${body}`)
          .digest("hex");
        headers["X-LicenseMeter-Signature"] = `t=${t},v1=${signature}`;
      }
      const response = await fetch(url, {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(5000),
        redirect: "error",
      });
      if (response.ok) return;
    } catch {
      // Network errors can include the destination URL.
    }
    cooldowns.set(key, Date.now() + 60_000);
    console.error("[ops] error webhook delivery failed");
  })();
  try {
    after(delivery);
  } catch {
    // Without a request scope the caller must keep the invocation alive.
    await delivery;
  }
}
