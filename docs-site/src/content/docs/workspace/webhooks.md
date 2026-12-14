---
title: "Teams, Slack and webhooks"
description: "Receive waste findings and approval requests in chat or your own automation endpoint, with retries and delivery history."
---

Open **Settings > Teams, Slack & webhook alerts**. Owners and Admins can configure one Teams destination, one Slack destination and one custom webhook per workspace. These alerts are available with Pro, MSP and self-hosted installations.

## Choose events

- **Waste alerts:** newly detected waste findings after a sync. Optionally require a minimum combined monthly waste amount in the workspace currency.
- **Reclaim approvals:** requests waiting for approval, including requests created by nightly reclaim policies. Requests that are approved immediately do not produce an approval alert.

Messages contain counts, estimated costs, rule labels and a link back to the workspace. They do not contain individual account names or email addresses. Workspace names are included, so choose an endpoint whose operators may see that information.

Renewal reminders, sync failures and reclaim outcomes are not currently available as webhook events.

## Connect Teams or Slack

For **Teams**, create a Teams Workflow using **When a Teams webhook request is received**, with **Anyone** authentication. Choose the channel that receives the Adaptive Card and copy the workflow URL. Legacy Office connector URLs are not supported.

For **Slack**, enable **Incoming Webhooks** in your Slack app, add a webhook for the channel and copy its URL.

Paste the URL, choose the events and save. Select **Send test notification** to check delivery. Use **Enable notifications** to pause a destination.

## Connect a custom webhook

Enter a public HTTPS endpoint on port 443 and a randomly generated signing secret of 32–256 non-space ASCII characters. Configure the identical secret in your receiver. For example, generate a secret locally with `openssl rand -hex 32`. LicenseMeter stores it encrypted and never shows the saved secret again. Leaving the URL or secret blank keeps its saved value.

Private network endpoints and IP-literal URLs are not supported. Requests time out after ten seconds and do not follow redirects. Your endpoint should verify and durably accept the event quickly, return a successful HTTP status, and process its work asynchronously.

Replacing the URL or secret cancels deliveries queued for the previous configuration. An attempt already in progress may still finish. Removing the destination deletes its delivery history. Paused destinations and deselected events cancel queued deliveries when the worker processes them; enabling them later does not backfill those events.

### Event envelope

Every event has this structure:

```json
{
  "id": "delivery-uuid",
  "type": "waste.detected",
  "version": 1,
  "createdAt": "2026-12-14T10:00:00.000Z",
  "workspace": { "id": "workspace-uuid", "name": "Example workspace" },
  "data": {
    "workspace": "Example workspace",
    "count": 2,
    "monthly": "$15",
    "monthlyImpactCents": 1500,
    "currency": "USD",
    "findings": [{ "title": "Licensed guest account", "monthly": "$5" }],
    "url": "https://www.licensemeter.com/app/findings?workspace=workspace-uuid"
  }
}
```

Supported types:

| Type | Data |
| --- | --- |
| `waste.detected` | Total finding `count`, total `monthlyImpactCents`, `currency`, formatted `monthly`, up to five rule summaries in `findings`, workspace label and review `url` |
| `reclaim.approval_requested` | Request `id`, `users`, `seats`, formatted estimated `monthly` savings, workspace label and review `url` |
| `notification.test` | A `message` confirming this is a test |

The delivery UUID stays the same across automatic retries and manual replay. The envelope's creation time remains unchanged.

### Verify signatures

Each POST includes:

- `webhook-id`: the delivery UUID, also present in the JSON envelope.
- `webhook-timestamp`: the attempt time as Unix seconds.
- `webhook-signature`: `v1=` followed by a lowercase hexadecimal HMAC-SHA256 digest.

The signed input is `webhook-id + "." + webhook-timestamp + "." + rawBody`. Use the exact raw UTF-8 request bytes before JSON parsing, the signing secret as UTF-8, and a constant-time signature comparison. Reject timestamps more than five minutes away from your server's time. Each retry has a fresh signature timestamp.

Example receiver-side verification in Node.js:

```js
import { createHmac, timingSafeEqual } from "node:crypto";

function verify(rawBody, headers, secret) {
  const id = headers.get("webhook-id");
  const timestamp = headers.get("webhook-timestamp");
  const supplied = headers.get("webhook-signature") ?? "";
  if (!id || !timestamp || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  if (!/^v1=[a-f0-9]{64}$/.test(supplied)) return false;
  const expected = createHmac("sha256", secret)
    .update(`${id}.${timestamp}.`)
    .update(rawBody)
    .digest();
  return timingSafeEqual(expected, Buffer.from(supplied.slice(3), "hex"));
}
```

After verification, parse the JSON and check that its `id` matches the header. Deduplicate by `webhook-id` in durable storage before applying an action. Accept previously processed IDs with a successful response. Delivery is at least once: a receiver can accept an event even when its response is lost, so retries may deliver it again. Teams and Slack can also show duplicates after ambiguous network failures.

## Delivery history and retries

**Recent deliveries** shows the newest 20 deliveries across destinations, with status, attempts and a safe error summary. History is retained for 30 days. A successful delivery means the endpoint accepted the request; it does not prove that downstream automation finished.

Test notifications make one attempt; use **Retry** or send a new test if it fails. For event notifications, timeouts, connection failures, HTTP 408, 425, 429 and server errors are retried up to five total attempts. The minimum delays are one minute, five minutes, thirty minutes and two hours, processed by a worker every five minutes. Other HTTP failures stop immediately. Failed deliveries less than seven days old have a **Retry** button for Owners and Admins. Each manual replay starts a new retry cycle with the same delivery ID.

Messages more than seven days old are not sent. Before sending, the worker checks the destination, event subscription and workspace plan again. After plan access ends, queued messages are cancelled and saved destinations remain available for later use.

## Self-hosted upgrades

Apply the notification-delivery database migration before running the updated application. Docker applies committed migrations through its normal migration service; the hosted schema follows its operator-managed migration process using the idempotent notification-delivery SQL script.

The updated Docker scheduler invokes `/api/cron/notifications` every five minutes. Other installations must schedule that endpoint with the existing cron bearer secret. Test messages can be sent immediately, but retries require the scheduler. No provider credentials are needed beyond the destination URL and, for custom webhooks, the signing secret.
