# One-click reclaim rollout

Status: in review as a stack of four PRs (connection #193, requests and approval #194, license removal, 14-day undo). No tenant writes were made while building it; the Microsoft calls are covered by tests against a faked Graph.

## Permission decision

The reclaim app holds one Microsoft Graph application permission: `LicenseAssignment.ReadWrite.All`.

Checked on 2026-11-28 against Microsoft's v1.0 reference for `POST /users/{id}/assignLicense` (https://learn.microsoft.com/en-us/graph/api/user-assignlicense?view=graph-rest-1.0). Its permissions table lists:

| Permission type            | Least privileged                | Higher privileged                                                                                                |
| -------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Delegated (work or school) | LicenseAssignment.ReadWrite.All | AgentIdUser.ReadWrite.All, AgentIdUser.ReadWrite.IdentityParentedBy, Directory.ReadWrite.All, User.ReadWrite.All |
| Application                | LicenseAssignment.ReadWrite.All | AgentIdUser.ReadWrite.All, AgentIdUser.ReadWrite.IdentityParentedBy, Directory.ReadWrite.All, User.ReadWrite.All |

So `LicenseAssignment.ReadWrite.All` is enough for both removing a license and re-adding it (with `disabledPlans`) on undo. `User.ReadWrite.All` is not needed and is not requested. The reads before a removal (the user's current `assignedLicenses` and `licenseAssignmentStates`, and `subscribedSkus` for free seats before an undo) go through the existing read-only Microsoft 365 connector, which already holds `User.Read.All` and `LicenseAssignment.Read.All`. The reclaim app therefore never needs a read permission of its own.

LicenseMeter refuses a reclaim token that holds any other Microsoft Graph application permission, or any Entra directory role besides the default member role (the `wids` claim), for both the managed and the bring-your-own app. Custom and app-scoped Entra roles never appear in `wids`, so for a bring-your-own app the Owner must confirm on the form that the app has no Entra role assignments; the action refuses without it and the confirmation is recorded in the audit log (`reclaim_connected` with `noRoleAssignmentsConfirmed`), as Ugur decided on 2026-11-28. It cannot see application permissions on other APIs (Exchange Online, SharePoint, Azure Resource Manager), which a Graph token does not list; the setup page tells customers to grant only the one permission. The lab test (step 3) also confirms that an app-only token lists assigned directory roles in `wids`.

## Design

- **The Microsoft 365 connector stays read-only.** Reclaim is a separate, opt-in app registration, like Software Metering. Its app id must differ from the sign-in, connector and metering apps: a managed app that reuses one counts as not configured, and a BYO app that reuses one (or the workspace's own BYO connector app) is refused.
- **Managed mode:** an Owner starts admin consent for `RECLAIM_CLIENT_ID`. The callback is bound to a single-use 15-minute state, the workspace, the Owner who started it and the tenant connected to the workspace. Consent counts only after a token for that tenant shows the permission and nothing else. "Verify consent" finishes consent granted directly in Entra or still propagating.
- **Bring your own app:** an Owner enters an app id with a client secret or certificate. The token check runs before anything is stored; the secret or private key is stored AES-256-GCM encrypted (AAD `tenant:reclaim:secretEnc`) and is covered by the key-rotation job. Hidden when `MS_BYO_ENABLED=false`.
- **Roles:** only an Owner grants write access or changes the approval rule. Any Admin can disconnect (it only takes power away), also after a downgrade to Free.
- **Approval rule:** `two_person` (default) or `single_admin`, per workspace, audited.
- **Plan:** feature flag `reclaim`, Pro and MSP. No Free feature moved.
- Disconnecting Microsoft 365 also deletes the reclaim connection.

## Removal and undo

- Approving a request (or filing it under one-admin approval) removes the licenses right away, one user at a time. Each user is read live through the read-only connector first; only licenses that are still assigned purely directly are removed, and the exact `disabledPlans` are stored. A user whose licenses changed is skipped, Graph errors become short messages, throttling honours Retry-After, and Continue picks up users a run did not reach.
- Each removed, priced license gets one savings-ledger credit with the same pseudonymous subject key the nightly sync uses. The sync skips findings that are already resolved and refuses a second credit for a tracked subject, and it reverses the credit if the seat comes back, as for a license removed by hand.
- Undo is available for 14 days on every plan (also after a downgrade), as long as the reclaim connection exists. It checks for a free seat, re-assigns the same licenses with the same disabled plans, reverses the ledger credit and reopens the findings. A failed undo stays undoable.
- Requests that were not approved and run within 14 days expire.
- Reclaim stores Entra object ids only, never names, addresses or free text (decided by Ugur on 2026-11-28). Names are looked up from the synced directory and the member list when a page is shown. Retention replaces the object id with a keyed one-way hash once an action is settled and its undo window has closed. `scripts/db-reclaim-ids-only.sql` drops the earlier, never-written name and note columns on production.

## Launch steps

1. **Service operator:** register a separate multi-tenant app "LicenseMeter reclaim". Web redirect URI `https://www.licensemeter.com/api/connect/reclaim/callback`. Add exactly one Microsoft Graph application permission, `LicenseAssignment.ReadWrite.All`. Create a secret and set `RECLAIM_CLIENT_ID` and `RECLAIM_CLIENT_SECRET` in Vercel. Never add the permission to the sign-in or connector apps.
2. **Service operator:** run `scripts/db-add-reclaim-connection.sql` (and the later reclaim scripts of this stack) in the Supabase SQL editor before deploying.
3. **Lab test, before release:** in the lab tenant, consent the reclaim app, then on a test user with a directly assigned license run one removal and one undo through LicenseMeter. Confirm in Entra that the license is gone and comes back with the same disabled service plans, that a group-assigned license on the same user is untouched and shown as not reclaimable, and that the Microsoft Graph activity logs (enable their collection in the lab tenant first), filtered by the reclaim app's ID, show only `assignLicense` requests. Use the sign-in logs only to confirm the app's authentication. Record the result here.
4. **Release owner:** merge the stack in order after CI is green. The Changelog workflow publishes the entry.

## Lab test result (29 November 2026)

Lab tenant: `sl6ll.onmicrosoft.com`. The test ran against the production deployment. Times are Europe/Berlin.

**What happened**

- The test found consent bugs. They were fixed in PR #201, squash-merged and deployed to production as `c504536` (full SHA `c504536cd62001a7b3528d06516df96fadcf7671`).
- After that deploy, Verify consent showed the reclaim app as connected.
- Approval was set to One admin.
- A removal of the Developerpack E5 license from the test user Runbook Test (`DiegoS@sl6ll`) showed `DONE, 1 removed` at 12:21.
- Undo was done on the request page and showed `Restored 29 Nov 2026, 12:21`.

**Undo list on `/app/reclaim`.** `/app/reclaim` already has an "Undo available" card with an Undo button per removal (shipped in #196). It lists only removals still inside their 14-day window that have not been undone. In the lab test the removal and the undo ran within the same minute, so the list was empty by the time it could have been checked; undo was done from the request page. This is not a missing feature. #203 later fixed the license names shown in that list and on the confirm screen.

**Not verified**

- The Entra-side license and its disabled plans after undo. The UI reported the restore; it was not confirmed in Entra.
- The service-principal sign-in logs for app `22dd4bf9-2845-43b9-bda0-9a4d1891143e`. The lab admin needs a passkey, and the `lokka-lab` connector secret has expired.
- The group-license check was not run, because the tenant has no group-assigned licenses.
- The Microsoft Graph activity logs check was not run, because Graph activity logs were not enabled in the lab tenant.

Launch step 3 is therefore only partly done. The removal and the undo ran through LicenseMeter, but the Entra-side confirmation, the group-license check and the Graph activity log check are still open.
