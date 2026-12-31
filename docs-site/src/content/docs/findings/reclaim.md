---
title: "One-click reclaim"
description: "Remove unused Microsoft 365 licenses from LicenseMeter with approval and a 14-day undo, through a separate opt-in app. The connector stays read-only."
---

One-click reclaim removes unused Microsoft 365 licenses from LicenseMeter instead of a PowerShell script. A request needs approval, every user is checked again in Microsoft right before anything changes, and every removal can be undone for 14 days. It is included in the Pro and MSP plans and is off until a workspace Owner connects it.

Your Microsoft 365 connector never gains write access. Reclaim uses its own Microsoft app with exactly one permission, so connecting it is a separate decision from connecting Microsoft 365.

## What it can and cannot do

- It holds one Microsoft Graph application permission: `LicenseAssignment.ReadWrite.All`. Microsoft documents it as the least privileged permission for [assigning and removing licenses](https://learn.microsoft.com/en-us/graph/api/user-assignlicense?view=graph-rest-1.0). It cannot change users, groups, mailboxes or files.
- It removes only licenses assigned **directly** to a user. See [Group-assigned licenses](#group-assigned-licenses).
- It changes nothing without an approved request.
- Every request, approval, removal and undo is recorded in the activity log.
- It stores no names, addresses or notes. A request records the users' Microsoft Entra object IDs and the licenses removed. Names come from your synced directory when a page is shown. Once a removal can no longer be undone, the object ID is replaced by a one-way hash.

## Connect reclaim

Open **Reclaim** in the sidebar. Only an **Owner** can connect it. Any Admin can disconnect it, also after a downgrade.

### Use LicenseMeter's reclaim app

Select **Approve in Microsoft**. A Global Administrator or Privileged Role Administrator approves the app in Microsoft's consent dialog, which lists the one permission. Back in LicenseMeter the page shows **Connected**.

If you approved the app directly in Microsoft Entra, or consent is still taking effect, select **Verify consent** after a few minutes.

### Use your own app registration

If your security policy requires an app you own, register one yourself:

1. In the [Microsoft Entra admin center](https://entra.microsoft.com/), open **App registrations** and select **New registration**. Use a new, single-tenant app. Do not reuse the app of your Microsoft 365 connector, the sign-in app or a metering app; LicenseMeter refuses them.
2. Under **API permissions**, add the Microsoft Graph **application** permission `LicenseAssignment.ReadWrite.All` and no other permission. A Global Administrator or Privileged Role Administrator selects **Grant admin consent**.
3. Do not assign the app any Microsoft Entra role (built-in, custom or scoped to an application).
4. Under **Certificates & secrets**, create a client secret or upload a certificate.
5. In LicenseMeter, open **Reclaim**, expand **Use your own app registration**, and enter the application (client) ID and the secret, or the certificate and private key.
6. Tick **This app has no Microsoft Entra role assignments**. LicenseMeter does not connect the app without it.

LicenseMeter tests the app before saving anything. It refuses an app whose token carries any other Microsoft Graph application permission or a built-in Entra administrator role. Microsoft does not include custom or app-scoped roles in the token, so LicenseMeter cannot check those itself: that is what your confirmation covers. The activity log records who confirmed it, when, and for which application ID. The secret or private key is stored encrypted.

## Choose who approves

Owners choose one approval rule per workspace:

- **Two people** (default): one admin requests a reclaim, and a different admin or owner approves it in LicenseMeter. The other admins and owners get an email that names nobody and links to the request. Approval is never possible from the email itself.
- **One admin**: the admin who requests a reclaim confirms it by typing the number of licenses to remove.

If only one admin or owner has signed in, a two-person request cannot be approved. The Reclaim page warns about this.

## Request a reclaim

1. On the **Findings** page, select the findings for the users whose licenses should go, and choose **Request reclaim**. Up to 50 users fit in one request.
2. The review page lists each user with the licenses to remove and the monthly saving. Users that cannot be reclaimed show why:
   - a license comes through a group;
   - the user no longer holds the license, or is no longer in the directory;
   - Microsoft did not report how the license is assigned in the last sync;
   - the user matches a finding exclusion, or is already in an open request.
3. Select **Send for approval**, or under one-admin approval type the count and confirm.

A request that is not approved and run within 14 days expires. Disconnecting reclaim cancels every request that has not started.

## What happens on approval

Approving removes the licenses right away, one user at a time. For each user LicenseMeter:

1. Reads the user's current licenses through your read-only Microsoft 365 connector.
2. Skips any license that is no longer assigned directly, for example because it now comes through a group.
3. Records the license's disabled service plans, so an undo can restore them exactly.
4. Removes the license through the reclaim app.

The request page shows each user as **Removed**, **Skipped** or **Failed**, with the reason. If Microsoft is busy or the run reaches its time limit, the remaining users wait; select **Continue** to remove them. A request part-way through can be stopped: users not reached yet stay as they are.

Each removed license is counted once in the [savings ledger](/findings/workflow/#understand-the-outcome), and the findings it resolves are closed as **License removed**. The nightly sync does not count it again.

### Exchange mailboxes

Removing a license that includes Exchange Online starts Microsoft's 30-day countdown before the user's mailbox is deleted. Undo within 14 days restores the license and the mailbox with it. Check retention and downstream access before you approve, as you would for a manual removal.

## Undo a removal

For 14 days after a removal, the request page and the **Undo available** list on the Reclaim page offer **Undo**. Undo:

- gives the user the same licenses back, with the same disabled service plans;
- checks first that a seat is free (seats in Microsoft's grace period count);
- leaves a license alone that someone already assigned again by hand;
- reverses the savings-ledger credit and reopens the findings the removal closed.

Undo works on every plan, also after a downgrade to Free, as long as reclaim is still connected. If no seat is free, the removal stays undoable: free or buy a seat in Microsoft 365, then undo again. After disconnecting reclaim, restore licenses in the Microsoft 365 admin center instead.

## Group-assigned licenses

Reclaim skips any license assigned through a group. When a license has both a direct and group assignment, removing the direct assignment leaves the seat assigned. The review links to the group in Microsoft Entra and shows its type, with guidance for dynamic, on-premises, role-assignable and mail-enabled groups.

The read-only connector needs `GroupMember.Read.All` to identify group types. Older consents continue to sync and show the group type as **Unknown**. To update consent, open **Connectors → Microsoft 365** or grant the permission to your own connector app in Microsoft Entra.

## Reclaim policies

Open **Reclaim → Reclaim policies** to select a finding rule, set a user limit and optionally limit the policy to specific SKUs. Run a dry-run to check the matches. A workspace Owner can then enable approval requests. Editing the settings returns the policy to dry-run mode.

Nightly sync queues a request for eligible licenses. An admin must still approve it, including typing the seat count when the workspace uses one-admin approval. Under two-person approval a different admin or owner must approve it.

If the Copilot usage report is unavailable, nightly policies skip Copilot inactivity checks and leave users whose inactivity evidence depends on that report out of requests. Users with current evidence can still qualify. The policy history shows the missing report when it prevents the entire run.

Use Entra object IDs to exclude users and groups. Policies can exclude up to 10 groups with up to 20,000 members across the selected groups. LicenseMeter checks membership at evaluation time and skips the run when it cannot verify every exclusion.

Select **Skip accounts synced from on-premises Active Directory** to leave every synced account out of a policy, whatever its finding rule. The option is off by default. It uses the directory data from the last sync and does not count toward the 10 groups.

## Disconnect reclaim

On the Reclaim page, select **Disconnect reclaim**. LicenseMeter stops changing licenses at once, deletes its stored settings and credential, and cancels requests that have not started. To remove the app from your tenant as well, delete it under **Enterprise applications** in Microsoft Entra.
