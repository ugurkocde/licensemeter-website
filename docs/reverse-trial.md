# Reverse trial

Every workspace gets Pro for 14 days without a card, then falls back to Free.
Modelled on the TenuVault reverse trial. Decided by Ugur on 2026-11-29.

## Decisions

- Length: 14 days, plus one self-service extension of 14 days.
- New workspaces get the trial automatically. Existing workspaces get it too;
  their 14 days start at the next sign-in of an Owner or Admin, and one digest
  announces it.
- One trial per Entra tenant (a hashed tenant ID), not per workspace, so
  deleting and recreating a workspace does not start another trial.
- The trial is Pro only. MSP prospects get a personal offer.
- Checkout after a reverse trial opens without a Polar card trial.
- After the downgrade, Free shows the read-only realized savings total with
  Buy Pro.
- No target or stop rule: the trial is monitored only.

## Build order

Each step is its own pull request and waits for Ugur's release gate.

1. **Soft downgrade** (this step). What changes when Pro ends, from each
   workspace's own setup, on Plan and billing. "Paused on Free" notices on the
   reclaim, executive report, MCP and metering pages. Requests that were already
   approved can still finish after the plan ends. Requests still waiting for
   approval are cancelled by the daily retention job. Undo stays available on
   every plan. The savings ledger page on Free keeps the realized total. No
   schema change.
2. **Trial core.** Its own `workspace_trials` table, read by `entitlementOf`
   after a paid row and before Free, so `billing-reconcile` (which only reads
   Polar rows of `entitlements`) is untouched. Kill switch, extension, "use Free
   instead", and `allowTrial: false` at checkout for a tenant that had a reverse
   trial. Needs a hand-run production migration.

   Built as: `src/server/trial.ts` (rules), `src/server/trialStore.ts`
   (storage, starts, extension, ending early), `loadEntitlement` reads the
   trial only when no paid plan covers the workspace. Starts: at the end of a
   successful sync when it is the workspace's first, and in the sign-in
   callback for workspaces where the person is an owner or admin and that have
   synced data. Never for the demo, a workspace without a Microsoft tenant, or
   one that has or had any entitlements row (its own or its MSP account's).
   Owners extend or end it on Plan and billing. Rollout: run
   `scripts/db-add-workspace-trials.sql`, deploy with
   `REVERSE_TRIAL_ENABLED` unset, then set it to `true` when ready; unsetting
   it stops new trials, and running trials keep their end date. The trial key is an
   HMAC derived from `AUTH_SECRET`: rotating `AUTH_SECRET` ends every running
   trial and lets each tenant start a new one, so rotate it only with that in
   mind.

3. **In-app pieces and emails.** Built as:
   - Badge: the plan badge reads "Pro · Trial · N days left".
   - Overview: a start card in the first 3 days (when Pro ends and three
     features to try) and an end card while the trial can still be extended
     (Buy Pro, Extend, Continue on Free). Each hides for that trial once
     dismissed (a cookie per workspace, `lm_trial_card_<workspace id>`).
   - Emails (`src/server/trialEmails.ts`, cron `/api/cron/trial-emails`
     daily 06:30 UTC): start, 5 days left, last day, ended. At most 5 per
     trial and at least 23 hours apart (one per daily run, with an hour of
     slack for cron jitter); none after a purchase, an early end or an
     unsubscribe; owners and admins of workspaces that synced at least once;
     never a shared address. Each has Buy Pro, the extension (or why there is
     none) and support@licensemeter.com. Personal opt-out:
     `memberships.trial_opt_out`, a toggle under Settings.
   - Weekly digest (`src/server/trialDigest.ts`): one announcement per
     workspace before its trial (`tenants.trial_announced_at`), "N days left,
     X seats you could reclaim" during it, one Buy Pro line for 30 days after.
   - Ugur gets an ops notice (`notifyOps`, info) for every new trial.
   - All of it is behind `REVERSE_TRIAL_ENABLED`. Needs the hand-run
     `scripts/db-add-trial-emails.sql`.
4. **Copy and measuring.** Built as:
   - Copy lives in `src/lib/reverseTrialCopy.ts` (English and German) and only
     renders while `REVERSE_TRIAL_ENABLED` is on: the pricing pages (a trial
     band, "Free for 14 days from your first sync" on the Pro card, four FAQ
     entries also in the FAQ JSON-LD), the landing pricing teaser, and the FAQ
     page (two entries). Privacy section 5a always renders because it discloses
     trial records kept after the offer ends.
   - In the app, the upgrade buttons say "Buy Pro" instead of "Start 30-day
     trial" for a tenant that already had the reverse trial.
   - The docs page `docs-site/src/content/docs/workspace/pro-trial.md` ships
     as a Starlight draft (not in production builds) and without a sidebar
     entry.
   - The changelog entry waits in `changelog/pending/reverse-trial-launch.json`;
     the publish workflow reads only `changelog/entries/`.
   - Trial counts in the owner's monitoring reports (local runbooks, not this
     repository): trials started by source, running, extended, ended early,
     ending in 7 days, trial emails sent, digest announcements.

## Enable release checklist

The marketing pages are statically built, so the flag takes effect with a
deploy, not on its own.

1. Production SQL already applied: `scripts/db-add-workspace-trials.sql` and
   `scripts/db-add-trial-emails.sql`.
2. Set `REVERSE_TRIAL_ENABLED=true` in Vercel production for the app, then
   redeploy so the pricing and FAQ pages are rebuilt with the copy.
3. In one small PR merged right after: move
   `changelog/pending/reverse-trial-launch.json` to `changelog/entries/` with
   that day's `publishedOn`; remove `draft: true` from
   `docs-site/src/content/docs/workspace/pro-trial.md` and add it to the
   Workspace group in `docs-site/astro.config.mjs`.
4. Kill switch: unset the variable and redeploy. New trials, extensions and
   trial emails stop; running trials keep their end date; the public trial
   offer disappears with the redeploy, and privacy section 5a stays.

## What ends with Pro (step 1)

| Feature                | After the plan ends                                                                                                                                                                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One-click reclaim      | New requests, approvals and automated policies pause (policies stay saved). Pending requests are cancelled within a day. Approved and running requests can finish. Undo works for 14 days on every plan; write access can always be disconnected. |
| Savings ledger         | The full ledger locks. The realized total stays visible.                                                                                                                                                                                          |
| Right-sizing           | Per-user recommendations lock. The count and monthly total stay visible.                                                                                                                                                                          |
| Renewals               | The savings plan and the 90/60/30-day reminders stop. Tracked contract dates stay.                                                                                                                                                                |
| Executive report       | PDF and the monthly finance email stop. Live share links answer "not found" until Pro is back; snapshot links keep serving their copy until they expire. Both can still be revoked.                                                               |
| Teams and Slack alerts | Webhook alerts stop until Pro is back. The webhooks stay saved.                                                                                                                                                                                   |
| Report branding        | Reports show LicenseMeter branding until Pro is back. Your logo, name and colour stay saved.                                                                                                                                                      |
| MCP server             | Tokens are refused until Pro is back and can still be revoked.                                                                                                                                                                                    |
| Software Metering      | Reading from Intune stops. The setup is kept.                                                                                                                                                                                                     |
| History                | Charts and exports show 12 months instead of 24. No snapshot is deleted.                                                                                                                                                                          |
