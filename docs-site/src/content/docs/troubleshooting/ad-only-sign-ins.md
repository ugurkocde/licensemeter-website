---
title: "Users who only sign in to Active Directory"
description: "Why active people can appear as never active or inactive in a hybrid environment, and how to correct it."
---

A license review can list people as **Licensed but never active** although they work every day. The usual cause in a hybrid environment is that they only sign in to on-premises Active Directory (AD), for example to a domain-joined PC. Microsoft 365 does not record those sign-ins, so any tool that reads only Microsoft 365 data misses them.

## What LicenseMeter can see

| Activity | Counts as activity |
| --- | --- |
| Microsoft Entra sign-ins, interactive and non-interactive | Yes, with Entra ID P1 or P2 |
| Exchange, OneDrive, SharePoint, Teams and Copilot use | Yes, when reports show user names |
| Microsoft 365 apps use, such as Word or Outlook | Yes, when reports show user names |
| Sign-in that only reaches an on-premises domain controller | Only after you import the dates |

A person who has no Entra sign-in but uses one of the reported services is not listed as never active. See [Report privacy](/troubleshooting/report-privacy/) if your reports conceal user names.

## Find the affected users

After a sync, findings for accounts that come from AD carry an **AD-synced** label. The label also appears on the user's page, and the findings CSV has a **Synced from on-premises AD** column.

The label does not say that the person is active. It says that LicenseMeter cannot rule out on-premises use. Treat **Licensed but never active** on such an account as "no Microsoft 365 use seen".

## Correct the findings

1. An Admin or Owner opens **Settings > On-premises sign-in dates**. The card appears once a sync has found accounts from AD.
2. Run the PowerShell command from the card on a computer with the Active Directory module, then upload `ad-logons.csv`. [Settings](/workspace/settings/#on-premises-sign-in-dates) describes the file and its limits.
3. Review the findings again:
   - A date inside your inactivity threshold clears **Licensed but never active** and **Inactive seat**.
   - An older date stays visible in the finding as **Last on-premises sign-in**.
   - No date means that AD recorded no sign-in, or that the user principal name in AD differs from the one in Microsoft 365.

Repeat the import before each license review. The dates do not refresh by themselves.

## Decide about the license

A recent AD sign-in shows that the person is active. It does not show that they need the assigned license. Before you remove or change it, check:

- whether the license covers on-premises use, such as Windows Enterprise or client access rights
- whether the person is about to start using Microsoft 365
- whether a smaller license is enough

LicenseMeter does not assess on-premises use rights. Check your agreement or ask your license partner.

## Keep these accounts out of reclaim

Reclaim policies include AD-synced accounts by default. Select **Skip accounts synced from on-premises Active Directory** in the policy to leave them out. See [Reclaim policies](/findings/reclaim/#reclaim-policies).

## If the label or the card is missing

- Run **Sync now**. The label needs a sync after December 31, 2026.
- Check the user in Microsoft Entra. The account must show on-premises sync as enabled. Accounts created in the cloud are never labeled.
- Workspaces filled from a [CSV import](/getting-started/csv-import/) do not have this information. Connect Microsoft 365 instead.
- Viewers do not see the import card. Ask an Admin or Owner.
