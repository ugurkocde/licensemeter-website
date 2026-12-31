# Deployment configuration

For Docker, start with [docs/self-hosting.md](docs/self-hosting.md). This reference also covers Vercel and other Node.js hosts.

## Authentication

Everyone signs in with Microsoft Entra ID, using a work or school account. There is no other sign-in method and no provider switch. Sign-in and the Microsoft 365 connector are two separate app registrations with separate credentials.

| Registration | Configuration                                                  | What it is allowed to do                                                                                                                                                   |
| ------------ | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in      | `AUTH_MICROSOFT_ENTRA_ID_ID`, `AUTH_MICROSOFT_ENTRA_ID_SECRET` | OpenID Connect sign-in with the `openid`, `profile` and `email` scopes. It declares no Microsoft Graph permissions, needs no admin rights and reads nothing in the tenant. |
| Connector    | `CONNECTOR_CLIENT_ID`, `CONNECTOR_CLIENT_SECRET`               | Read-only application permissions for the license data, granted later by an administrator through admin consent.                                                           |

At sign-in Microsoft receives the usual OpenID Connect request: the sign-in app's client ID, the redirect URI and the three scopes. LicenseMeter receives an ID token with the person's name, their username, their email address when Microsoft releases it, their object ID and their tenant ID. Membership is keyed on the object ID and tenant ID. The name, username and email are display values and never grant access on their own.

`AUTH_SECRET` signs the session cookie. A sample instance runs without either registration when `DEMO_MODE=true`.

### Linking existing members by verified email

This step is optional. A membership that predates Microsoft sign-in, or an invitation addressed to an email, has to be matched to the person's Entra identity once. LicenseMeter only trusts the email in the ID token for that match when Microsoft marks its domain as verified by the tenant: the token must carry `xms_edov` with the value `true` together with an `email` claim. Microsoft describes `xms_edov` as a "Boolean value indicating whether the user's email domain owner has been verified" in the [optional claims reference](https://learn.microsoft.com/entra/identity-platform/optional-claims-reference).

[scripts/setup-entra.ps1](scripts/setup-entra.ps1) does not configure this. To turn it on, change the sign-in app registration only:

1. In the Microsoft Entra admin center open App registrations, the sign-in app, Token configuration, and add the optional ID token claims `email` and `xms_edov`. The same change in Microsoft Graph is a `PATCH https://graph.microsoft.com/v1.0/applications/{object-id}` with this body:

   ```json
   {
     "optionalClaims": {
       "idToken": [
         { "name": "email", "essential": false },
         { "name": "xms_edov", "essential": false }
       ]
     }
   }
   ```

2. Tell Microsoft to drop email addresses whose domain owner is not verified, so an unverified address never reaches the token. Send `PATCH https://graph.microsoft.com/v1.0/applications/{object-id}/authenticationBehaviors` with this body:

   ```json
   { "removeUnverifiedEmailClaim": true }
   ```

   Microsoft documents the property, and its advisory that apps should never use the email claim for authorization, in [Manage application authenticationBehaviors](https://learn.microsoft.com/graph/applications-authenticationbehaviors).

Both requests need `Application.ReadWrite.All` or ownership of the app, use the application's object ID (not the client ID), and return `204 No Content`. They change what the sign-in app's ID tokens contain for every person who signs in afterwards; they do not touch the connector app or any customer tenant. To undo them, remove the two optional claims and send `{ "removeUnverifiedEmailClaim": null }` to restore Microsoft's default.

A fresh invitation can be accepted across Microsoft tenants only when the token proves the invited email address. Within the workspace's connected Microsoft tenant, the invited UPN or email can also match. Existing memberships are identified by Microsoft object ID. Email recovery for older identities is no longer available.

### Shared Microsoft admin approval links

Set `"groupMembershipClaims": "DirectoryRole"` in the **LicenseMeter Sign-in** manifest under **Microsoft Entra ID > App registrations > LicenseMeter Sign-in > Manifest**, then save. The setup script sets this when it creates the sign-in registration. Update an existing registration in place before enabling shared approval links.

LicenseMeter checks the `wids` claim in the approver's ID token for an eligible directory role. The approver must use a Global Administrator or Privileged Role Administrator account in the requester's Microsoft tenant. If LicenseMeter cannot verify an eligible role, it asks the approver to sign in with an eligible account or contact support if they already did.

## Microsoft registrations

[scripts/setup-entra.ps1](scripts/setup-entra.ps1) creates two multi-tenant app registrations in the tenant you select, each with a service principal and a client secret that expires after 12 months. "LicenseMeter Sign-in" gets the sign-in redirect URI and declares no Microsoft Graph permissions. "LicenseMeter Connector" gets the connector redirect URI and the six read-only application permissions listed below. The script prints the four environment values once. Review the script and its requested permissions before running it.

```powershell
Install-Module Microsoft.Graph.Applications -Scope CurrentUser
Install-Module Microsoft.Graph.Beta.Applications -Scope CurrentUser
./scripts/setup-entra.ps1 -BaseUrl "https://licenses.example.com"
```

Register these Web redirect URIs for your deployment:

- Sign-in: `https://licenses.example.com/api/auth/callback/microsoft-entra-id`
- Connector: `https://licenses.example.com/api/connect/callback`

Store the generated IDs and secrets in deployment environment variables. The connector uses `CONNECTOR_CLIENT_ID` and `CONNECTOR_CLIENT_SECRET`, independently of sign-in. Its setup page also supports bringing your own app registration. `scripts/add-redirect-uris.ps1` requires your own sign-in and connector app IDs explicitly.

The managed connector requests `User.Read.All`, `AuditLog.Read.All`, `Reports.Read.All`, `LicenseAssignment.Read.All`, `ReportSettings.Read.All`, and `GroupMember.Read.All`. Consent and publisher requirements depend on the target tenant's policies. See Microsoft's [admin-consent documentation](https://learn.microsoft.com/entra/identity-platform/v2-admin-consent) and [publisher verification overview](https://learn.microsoft.com/entra/identity-platform/publisher-verification-overview).

## Shared environment

For hosted production on Supabase, use the session pooler on port 5432 with `sslmode=require` or stricter, and size the pooler's Pool Size for the expected number of concurrent function instances (each opens up to 3 connections). Do not use the transaction pooler on port 6543: postgres.js pipelines queries, which Supavisor transaction mode does not support.

| Variable                                                     | Purpose                                                                         |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `DATABASE_URL`                                               | PostgreSQL connection using the limited runtime role                            |
| `AUTH_SECRET`                                                | Session signing secret, at least 32 characters in production                    |
| `DATA_ENCRYPTION_KEY`                                        | Separate encryption key for connector credentials                               |
| `APP_BASE_URL`                                               | App origin for callbacks, consent redirects, and app links                      |
| `PUBLIC_SITE_URL`                                            | Optional HTTP(S) origin for public metadata and status redirects                |
| `CRON_SECRET`                                                | Bearer secret for scheduled-job routes                                          |
| `DEMO_MODE`                                                  | `true` enables credentials-free sample-workspace access                         |
| `SELF_HOSTED`                                                | `true` enables runtime page configuration                                       |
| `RESEND_API_KEY`, `EMAIL_FROM`                               | Optional transactional email                                                    |
| `SUPPORT_TO_EMAIL`                                           | Destination for the self-hosted support form                                    |
| `SUPPORT_TURNSTILE_SITE_KEY`, `SUPPORT_TURNSTILE_SECRET_KEY` | Optional spam verification; configure both for your hostname                    |
| `SUPPORT_FROM_EMAIL`                                         | Optional sender override for the support form; falls back to `EMAIL_FROM`       |
| `ALERT_EMAIL`                                                | Optional recipient for operational alerts; needs `RESEND_API_KEY`, `EMAIL_FROM` |
| `ALERT_WEBHOOK_URL`                                          | Optional Teams/Slack incoming webhook for failed syncs and cron errors          |
| `MS_BYO_ENABLED`                                             | `false` hides the bring-your-own app registration option; on by default         |
| `BILLING_ENABLED`                                            | Hosted paid plans only; unset gives every workspace every feature               |
| `REVERSE_TRIAL_ENABLED`                                      | Hosted only: `true` starts 14-day Pro trials without a card; off by default     |

The hosted service defaults its public origin to `https://www.licensemeter.com`. A custom `APP_BASE_URL` supplies its own public origin even when `SELF_HOSTED` is unset. When `SELF_HOSTED=true`, the public origin defaults to `APP_BASE_URL`, or `http://localhost:3000` if the app URL is unset. Set `PUBLIC_SITE_URL` to override these defaults. Supply an HTTP(S) origin without a path, query, fragment, or credentials.

`DATA_ENCRYPTION_KEY` is required in production and must differ from `AUTH_SECRET`; the app does not start without it. Keep it fixed once connectors are stored: their secrets are encrypted with the key that was active when they were saved, and a new key cannot decrypt them. If the key must change, disconnect and reconnect every connector afterward. Installations that stored secrets before the key was required (encrypted with a key derived from `AUTH_SECRET`) set `ENCRYPTION_LEGACY_FALLBACK=true` until the daily retention job has re-encrypted them, or run `scripts/reencrypt-connector-secrets.ts`; see `docs/encryption-key-rollout.md`.

Never commit environment files, database dumps, or private keys. `SKIP_ENV_VALIDATION` is for builds without secrets, not runtime deployment.

## Database and hosting

Docker initializes its dedicated database automatically. Do not point its initial migration at an existing hosted database; it creates a complete schema and requires an empty database.

For an independently managed PostgreSQL database, provision the schema as the database owner and use a separate login for runtime. Keep administrator connection strings out of the web environment.

The `scripts/db-*.sql` files describe the hosted Supabase deployment: RLS, application-role DML permissions, and denial of Supabase Data API access. Tenant isolation remains in application code. Review these files before applying them, and run `scripts/db-audit-posture.sql` after schema changes. Before setting `BILLING_ENABLED=true`, run `scripts/db-create-entitlements.sql`: with the flag on, every request reads the `entitlements` table. The bundled PostgreSQL service has no Data API and does not need these Supabase-specific scripts.

Before deploying the split renewal and Copilot reporting changes to an existing hosted database, apply [the hosted upgrade](scripts/db-add-renewal-seats-and-copilot-coverage.sql). Docker applies migration 0043 automatically. A successful Microsoft sync fills in the new renewal quantities.

The Vercel production build uses the application’s `DATABASE_URL` to check the two column types in PostgreSQL metadata. It stops before deployment if either column is missing, has the wrong type or cannot be verified. The current deployment stays live. After correcting the schema, connection or permissions, redeploy the same commit. The check never runs migrations. Preview builds and local `npm run build` skip it.

For Vercel, configure the database, authentication, encryption, `APP_BASE_URL`, and `CRON_SECRET`. On hosted production the database connection is TLS only: without `sslmode` the app requires TLS, and `sslmode=disable`, `allow` or `prefer` stop it at startup. `vercel.json` schedules the sync, digest, monthly report, the daily renewal reminders (`/api/cron/renewal-alerts`), the monthly executive report to finance (`/api/cron/exec-report`) and the daily retention job (`/api/cron/retention`), which deletes stale sign-in and rate-limit rows and pseudonymises old resolved findings. An existing hosted database (not the Docker image, which migrates itself) needs `scripts/db-add-renewal-alerts.sql` and then `scripts/db-add-exec-report-sharing.sql`, run in that order before deploying the release with the renewal reminders and the executive report to finance. Then run `scripts/db-add-trial-emails.sql` before deploying the release with the trial emails (it adds `memberships.trial_opt_out`, `tenants.trial_announced_at` and the `trial` delivery job; the digest reads the new column on every run). Run `scripts/db-add-workspace-trials.sql` before deploying the release with the reverse trial, even when `REVERSE_TRIAL_ENABLED` stays unset: checkout reads the `workspace_trials` table either way, and without it no Pro card trial is offered. `SELF_HOSTED=true` is for instances you operate yourself.

## First connection

Sign in, open Connectors, and select Microsoft 365. Review the read-only permissions and complete consent with an account permitted to grant it. After syncing, review findings and set the license price book to your agreements. Invite colleagues through workspace membership controls.

The first workspace created from a company email domain also answers for that domain. Its owner chooses under Settings, Members, Who can join how colleagues get in whose Microsoft sign-in carries a domain-verified email on that domain (see Linking existing members by verified email above): ask to join (the default: an owner or admin approves each request), join automatically as viewer, or invite only. Owners and admins are emailed about requests and automatic joins, and every request, approval, decline and join is written to the activity log. Whoever is not admitted gets a separate workspace of their own, so nobody waits on an approval to use the product. Consumer email domains never qualify, and a sign-in without a domain-verified email is always invite only.

After upgrading a hosted database with `db:push`, run `scripts/db-backfill-domain-join-mode.sql` once: workspaces that used to admit colleagues silently move to approval, all others to invite only. Docker deployments get the same step from the bundled migration.

Some activity signals require additional Microsoft licensing or identifiable reports. The application exposes missing signals and falls back where supported. It does not change report privacy settings on your behalf.

## Removing previous identity compatibility

Before deploying the Microsoft-only identity cleanup, follow [the identity upgrade procedure](docs/retire-legacy-identity.md). This upgrade requires the guarded migration, not `db:push`, and removes older email recovery links. Stop application traffic during the schema and application cutover.
