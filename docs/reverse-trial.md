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
3. **In-app pieces and emails.** Days-left badge, start card, end screen, the
   trial emails (start, 5 days, last day, ended; at most 5, 24 hours apart, none
   after a purchase or unsubscribe) and the trial line in the weekly digest.
4. **Copy and measuring.** Pricing, FAQ, docs, privacy, changelog, and trial
   counts in the owner's monitoring reports.

## What ends with Pro (step 1)

| Feature | After the plan ends |
| --- | --- |
| One-click reclaim | New requests and approvals pause. Pending requests are cancelled within a day. Approved and running requests can finish. Undo works for 14 days on every plan; write access can always be disconnected. |
| Savings ledger | The full ledger locks. The realized total stays visible. |
| Renewals | The savings plan and the 90/60/30-day reminders stop. Tracked contract dates stay. |
| Executive report | PDF and the monthly finance email stop. Live share links answer "not found" until Pro is back; snapshot links keep serving their copy until they expire. Both can still be revoked. |
| MCP server | Tokens are refused until Pro is back and can still be revoked. |
| Software Metering | Reading from Intune stops. The setup is kept. |
| History | Charts and exports show 12 months instead of 24. No snapshot is deleted. |
