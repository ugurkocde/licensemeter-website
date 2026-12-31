---
title: "Settings and sync history"
description: "Check data freshness, detection capabilities, currency, and workspace preferences."
---

Open **Settings** to review your workspace's data coverage, recent syncs and administrative preferences.

<figure>

![Settings showing workspace information, detection capabilities and sync history](../../../assets/settings.webp)

<figcaption><p>LicenseMeter sample workspace. All names, costs and findings shown are demonstration data.</p></figcaption>

</figure>

## Data and detection

**Currency** controls the workspace's license-price presentation. Review your entered contract prices when changing it. AI API costs remain in USD on the AI costs pages.

**Inactivity threshold** determines the time window used for inactivity findings. Change it to reflect your review policy, then review the recalculated results. A threshold is a screening rule, not proof that a person no longer needs access.

**Detection capabilities** explains whether sign-in activity, identifiable usage reports and Copilot usage are available. A missing capability can limit a rule without making the entire connector unusable.

## On-premises sign-in dates

Microsoft 365 cannot see sign-ins that only reach an on-premises domain controller. When a sync finds accounts from Active Directory, Owners and Admins of the workspace see **On-premises sign-in dates** in Settings.

1. Run the PowerShell command from the card on a computer with the Active Directory module. It exports `UserPrincipalName` and `LastLogon` for enabled users to `ad-logons.csv`.
2. Upload the file. LicenseMeter matches it to synced accounts by user principal name and recalculates the findings.

An imported date counts as activity. A recent date clears **Licensed but never active** and **Inactive seat**. An old date stays visible in the finding. A recent on-premises sign-in shows that the person is active, not that they use Microsoft 365, so still check whether they need the assigned license.

The dates are kept across syncs until you import newer ones. They do not refresh by themselves, so repeat the import before a license review. Active Directory can update `lastLogonTimestamp` up to 14 days late. LicenseMeter stores only the date for each matching account, not the file. Disconnecting Microsoft 365 deletes the dates.

## Refresh and investigate

Use **Sync now** when available to refresh a connected workspace. Scheduled live sync runs daily at 03:00 UTC. Imported data requires a fresh import; an instant scan requires another scan.

For your first refresh, use the [first-sync checklist](/getting-started/first-sync/). A partial run may still redirect to Overview. Check **Sync history** after a failed or partial refresh. Record the provider, timestamp and error before seeking help. Expired credentials, missing permissions and provider-side report availability need different fixes.

## Members and joining

Use **Members** to invite colleagues, resend expired invitations and manage their roles. Where company-domain joining is available, **Access requests** lets Admins and Owners approve or decline requests, and **Who can join** lets an Owner choose the policy. See the [membership walkthrough](/workspace/members/).

## Preferences and history

Settings exposes leak alert emails and monthly PDF report preferences where supported. [Emails from LicenseMeter](/workspace/emails/) shows each email, who receives it and how to turn it off. Self-hosted email delivery also depends on the operator's configured email service and scheduler. Use **Product tour** to replay the walkthrough.

**Shared notification address** lets Owners and Admins add one team mailbox that receives the workspace email in addition to the Owners and Admins, who all keep their own copy. The address is confirmed by email before anything is sent to it, and it has its own switches for the weekly digest, the monthly report and leak alerts. Everyone who can read that mailbox sees account names and license costs, so choose it deliberately. [Emails from LicenseMeter](/workspace/emails/) describes the confirmation and the switches in full.

**Email delivery** shows Owners and Admins what the mail provider reported for recent emails, and holds the two recovery controls: **Send the current findings** emails the offboarding leaks that are open right now, and **Clear block** lets a blocked address receive mail again once its mailbox works. [Emails from LicenseMeter](/workspace/emails/) describes both, including their limits.

The activity log records workspace actions. Its purpose is to explain changes inside LicenseMeter; it is not a replacement for a provider's own audit trail.

See [Troubleshooting](/troubleshooting/) for common symptoms.

## Teams, Slack and webhook alerts

Owners and Admins can send new waste findings and reclaim approval requests to Teams, Slack or a custom HTTPS endpoint. The section includes event switches, a minimum waste threshold, test notifications, and recent delivery history with retries. See [Teams, Slack and webhooks](/workspace/webhooks/) for setup, signing and delivery behavior.
