---
title: "Free Pro trial"
description: "How the 14-day free Pro trial works: when it starts, the one extension, what happens when it ends, and the emails it sends."
# Published with the release that sets REVERSE_TRIAL_ENABLED=true: remove
# this line and add the page to the Workspace group in astro.config.mjs.
draft: true
---

Every workspace that never had a paid plan can try Pro free for 14 days. There is no card to enter and nothing to cancel.

## When it starts

The trial starts once per Microsoft Entra tenant:

- for a new workspace, at its first successful sync;
- for an existing workspace that has synced data, the next time an owner or admin signs in or opens LicenseMeter.

Workspaces that already have, or once had, a paid plan (their own or through an MSP account) do not get the trial. Deleting a workspace and creating it again does not start a second one.

The trial covers Pro. The MSP plan is not part of it.

## Extending it

An owner can extend the trial once by 14 days on **Plan and billing**, from five days before the end until 14 days after it. An extension after the trial ended adds 14 days from that moment.

An owner can also end the trial early with **Use Free instead**. The trial then counts as used.

## When it ends

The workspace goes back to Free. Nothing is deleted.

- Pro features pause: one-click reclaim and automated reclaim policies, right-sizing recommendations, the savings ledger, the renewal plan and reminders, the executive report and its live share links, Teams and Slack alerts, report branding, the MCP server and Software Metering. Saved policies, webhooks and branding stay intact, and snapshot share links keep serving their copy until they expire or you revoke them.
- The realized savings total stays visible on the savings ledger page as a read-only figure.
- Reclaim requests that were already approved can still finish, and every removal stays undoable for 14 days.
- **Plan and billing** lists what changes before the trial ends and what is paused after it.

## Buying Pro

You can buy Pro at any time during or after the trial, by card or through Microsoft Marketplace. A tenant that had the free trial starts the paid plan right away when it buys Pro by card; there is no second card trial. The MSP plan keeps its 30-day card trial.

## Emails

Owners and admins of the workspace get at most five emails per trial, at least 23 hours apart:

| Email | When |
| --- | --- |
| Trial started | In the first days of the trial |
| A few days left | Five days before the end |
| Last day | On the last day |
| Trial ended | Within a week after the end |

None are sent after the workspace buys a plan, after **Use Free instead**, or to someone who unsubscribed. Each email has an unsubscribe link, and **Pro trial emails** under **Settings** switches them off for you. Shared notification addresses never get them.

The weekly digest mentions the trial once before it starts, shows the days left during it, and has one line about buying Pro for 30 days after it.
