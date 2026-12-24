import {
  CONNECTORS,
  MICROSOFT_CONNECTOR,
  connectorSpec,
} from "~/lib/connectors";

/**
 * Public setup guides for every connector, rendered at /connectors/<slug>
 * and linked from the settings subpages. One entry per connector including
 * Adobe (which predates the CONNECTORS spec array). Every doc href was
 * verified against the live vendor page before being added here; keep step
 * bodies self-sufficient so a moved vendor page never strands an admin.
 */

export type GuideStep = {
  title: string;
  body: string;
  /** Official vendor documentation for this step. */
  doc?: { label: string; href: string };
};

export type ConnectorGuide = {
  slug: string;
  name: string;
  kind: "api" | "import";
  /** One sentence for metadata descriptions and index cards. */
  summary: string;
  intro: string;
  steps: GuideStep[];
  reads: string[];
  neverReads: string[];
  detects: string[];
  settingsPath: string;
};

/** Detects bullets come from the connector spec so the copy can never fork. */
const detectsOf = (provider: string): string[] =>
  CONNECTORS.find((c) => c.provider === provider)?.detects ?? [];

export const CONNECTOR_GUIDES: ConnectorGuide[] = [
  {
    slug: "microsoft",
    name: "Microsoft 365",
    kind: "api",
    summary:
      "Connect your Microsoft 365 tenant read-only: one-click admin consent, or bring your own Entra app registration (client secret or certificate).",
    intro:
      "Microsoft 365 is the core directory LicenseMeter reads to find license waste. Most teams use the managed one-click path: a Global Administrator or Privileged Role Administrator grants read-only application permissions once. If you prefer to own the app registration, the BYO path takes your own Entra app's credentials, stored encrypted and used only for the nightly read-only sync.",
    steps: [
      {
        title: "Managed (recommended): one-click admin consent",
        body: "On the Microsoft connector page, choose Grant admin consent. A Global Administrator or Privileged Role Administrator approves LicenseMeter's read-only application permissions for your tenant in the Microsoft dialog. Nothing is stored on your side and this connector never writes to your tenant. This is the default and needs no app registration.",
      },
      {
        title: "BYO (advanced): create your own app registration",
        body: "Prefer to own the credential? Run the setup-byo-connector.ps1 script (Microsoft.Graph PowerShell module required) as a Global Administrator of your tenant. It creates a single-tenant, read-only app registration with exactly the application permissions LicenseMeter requires, grants admin consent, and prints your Directory (tenant) ID, Application (client) ID and a client secret to paste. Add -UseCertificate to register a certificate instead.",
        doc: {
          label: "Register an application in Microsoft Entra ID",
          href: "https://learn.microsoft.com/entra/identity-platform/quickstart-register-app",
        },
      },
      {
        title: "BYO manual route (portal)",
        body: "If you cannot run the script: in Entra ID > App registrations, create an app (single tenant). Under API permissions add the exact application permissions LicenseMeter lists on the connector page (all read-only), then Grant admin consent. Under Certificates & secrets create a client secret (or upload a certificate). Paste the tenant ID, client ID and the secret (or the certificate private key and certificate, both PEM) into the connector's Advanced section. The least-privilege rationale: every permission is *.Read.All and scoped to directory, license and usage-report reads only - no write scopes, no mail or file content.",
        doc: {
          label: "Grant admin consent to an application",
          href: "https://learn.microsoft.com/entra/identity/enterprise-apps/grant-admin-consent",
        },
      },
      {
        title: "Verify",
        body: "On save, LicenseMeter acquires an app-only token and checks the token's roles claim contains every required permission, showing a green/red row per permission and blocking the save if any are missing. It also runs one live call against the usage Reports API. Switching between managed and BYO re-points the sync with no data loss.",
      },
    ],
    reads: [
      "Directory users: name, UPN, enabled state and assigned licenses",
      "Subscribed SKUs: purchased vs assigned seat counts",
      "Sign-in activity (with Entra ID P1) and usage / Copilot activity reports",
      "Whether report display names are concealed (a tenant setting)",
    ],
    neverReads: [
      "Mailbox, calendar, Teams, OneDrive or SharePoint content: no content scopes are requested",
      "Anything writable: every permission of this connector is read-only (*.Read.All)",
    ],
    detects: MICROSOFT_CONNECTOR.detects.slice(),
    settingsPath: "/app/connectors/microsoft",
  },
  {
    slug: "adobe",
    name: "Adobe",
    kind: "api",
    summary:
      "Find Creative Cloud seats held by people who are disabled or gone, via Adobe's User Management API. Entitlements only, read-only.",
    intro:
      "To find Adobe seats that should no longer be assigned, connect Adobe's User Management API and let LicenseMeter cross-check every seat against Entra ID. It reads the user list, filters memberships to product-profile entitlements, and flags active Adobe seats held by accounts that are disabled in Entra ID or have no matching Entra account. The cross-check needs your Microsoft 365 connection. Adobe's API exposes entitlements only, so there is no inactivity signal, and purchased seats that were never assigned to anyone do not appear. Adobe seats are expensive and offboarding rarely reaches the Admin Console.",
    steps: [
      {
        title: "Create the API project",
        body: "In the Adobe Developer Console, create or open a project and add the User Management API with OAuth Server-to-Server credentials. This requires the Adobe System Administrator role; the Developer role alone cannot create the User Management API integration.",
        doc: {
          label: "Adobe User Management API documentation",
          href: "https://adobe-apiplatform.github.io/umapi-documentation/en/",
        },
      },
      {
        title: "Copy the credentials",
        body: "The credential details page shows the organization ID, client ID and client secret: the three values LicenseMeter asks for.",
      },
      {
        title: "Connect",
        body: "Paste the three values on the Adobe connector page. LicenseMeter validates them against the API before storing anything; the secret is encrypted at rest (AES-256-GCM).",
      },
    ],
    reads: [
      "The user list: email, name and account status",
      "Product profile entitlements per user, filtered from Adobe group memberships",
    ],
    neverReads: [
      "Files, libraries or any Creative Cloud content",
      "Usage data: Adobe's API exposes entitlements only, so there is no inactivity signal",
    ],
    detects: [
      "Creative Cloud seats held by accounts that are disabled in Entra ID.",
      "Seats with no matching directory account at all.",
    ],
    settingsPath: "/app/connectors/adobe",
  },
  {
    slug: "zoom",
    name: "Zoom",
    kind: "api",
    summary:
      "Find licensed Zoom seats held by departed or long-inactive people. A Server-to-Server OAuth app with one read scope.",
    intro:
      "Zoom licenses linger after Teams takes over and after people leave. LicenseMeter lists licensed users and their last login and cross-checks each seat against Entra ID.",
    steps: [
      {
        title: "Create the Server-to-Server OAuth app",
        body: "In the Zoom App Marketplace under Develop > Build App, a Zoom account admin creates a Server-to-Server OAuth app and activates it. The app stays internal to your account. Nothing is published.",
        doc: {
          label: "Zoom Server-to-Server OAuth guide",
          href: "https://developers.zoom.us/docs/internal-apps/s2s-oauth/",
        },
      },
      {
        title: "Grant the scope",
        body: "Add the user:read:list_users:admin scope (the granular scope that lists all users). Nothing else is required. Note that the similarly named user:read:user:admin reads only one user at a time and will not authorize the sync.",
      },
      {
        title: "Connect",
        body: "Copy the account ID, client ID and client secret from the app credentials page and paste them on the Zoom connector page. They are validated before storage and encrypted at rest.",
      },
    ],
    reads: [
      "Licensed users: email, name, status and plan type",
      "Last sign-in where Zoom reports it",
    ],
    neverReads: ["Meetings, recordings, chat or any content"],
    detects: detectsOf("zoom"),
    settingsPath: "/app/connectors/zoom",
  },
  {
    slug: "slack",
    name: "Slack",
    kind: "api",
    summary:
      "Find paid Slack seats held by inactive members and former employees using a workspace user token.",
    intro:
      "LicenseMeter matches billable Slack members to Microsoft Entra ID by email and checks their latest sign-in where Slack makes access logs available.",
    steps: [
      ...(connectorSpec("slack").setupSteps ?? []).map((step, index) => ({
        ...step,
        doc: [
          {
            label: "Slack member list and email scopes",
            href: "https://docs.slack.dev/reference/methods/users.list",
          },
          {
            label: "Slack billing permissions",
            href: "https://docs.slack.dev/reference/methods/team.billableInfo",
          },
          {
            label: "Slack access logs and token requirements",
            href: "https://docs.slack.dev/reference/methods/team.accessLogs",
          },
        ][index],
      })),
    ],
    reads: [
      "Workspace members, including email addresses and names",
      "Whether billing is active for each member",
      "Latest sign-in time per member where access logs are available",
    ],
    neverReads: ["Messages, channels or files"],
    detects: detectsOf("slack"),
    settingsPath: "/app/connectors/slack",
  },
  {
    slug: "atlassian",
    name: "Atlassian",
    kind: "api",
    summary:
      "Find Jira and Confluence seats that outlived their users. One organization API key, read-only.",
    intro:
      "Atlassian product access survives offboarding more often than most. LicenseMeter reads managed users and their product access through the organization admin API and cross-checks each seat against Entra ID.",
    steps: [
      {
        title: "Create an organization API key",
        body: "In Atlassian Administration (admin.atlassian.com) under Organization settings > API keys, create a key. Only users with the organization admin role can do this. If the key offers API scopes, include read:accounts:admin (or create it without scopes). The connector reads managed accounts, so your organization needs at least one verified domain; unverified accounts are not returned.",
        doc: {
          label: "Atlassian organization admin API documentation",
          href: "https://support.atlassian.com/organization-administration/docs/manage-an-organization-with-the-admin-apis/",
        },
      },
      {
        title: "Note the organization ID",
        body: "It is part of the Atlassian Administration URL (admin.atlassian.com/o/<organization-id>) and shown alongside the API key.",
      },
      {
        title: "Connect",
        body: "Paste the organization ID and the API key on the Atlassian connector page. Validated before storage, encrypted at rest.",
      },
    ],
    reads: [
      "Managed users: email, name and account status",
      "Product access per user (Jira, Confluence) and last activity where Atlassian reports it",
    ],
    neverReads: ["Issues, pages, projects or any content inside the products"],
    detects: detectsOf("atlassian"),
    settingsPath: "/app/connectors/atlassian",
  },
  {
    slug: "github",
    name: "GitHub Copilot",
    kind: "api",
    summary:
      "Review Copilot Business and Enterprise seats with stale or missing activity using a read-only GitHub connection.",
    intro:
      "GitHub only returns Copilot seats to organization owners. Your organization may need to allow fine-grained tokens or approve the token request before LicenseMeter can read the roster.",
    steps: [
      ...(connectorSpec("github").setupSteps ?? []),
      {
        title: "Check the reported activity",
        body: "After syncing, review the seat findings. GitHub only reflects Copilot activity from an IDE when the user has IDE telemetry enabled.",
        doc: {
          label: "GitHub Copilot seat assignment API",
          href: "https://docs.github.com/en/rest/copilot/copilot-user-management?apiVersion=2026-03-10#list-all-copilot-seat-assignments-for-an-organization",
        },
      },
    ],
    reads: [
      "Copilot seat list, including assignee logins, assignment dates and last activity",
      "Copilot billing summary for the organization plan type",
    ],
    neverReads: ["Repositories, source code, prompts or suggestions"],
    detects: detectsOf("github"),
    settingsPath: "/app/connectors/github",
  },
  {
    slug: "salesforce",
    name: "Salesforce",
    kind: "api",
    summary:
      "Find Salesforce licenses still assigned to departed people, usually the single most expensive leak. Connected App with client credentials, read-only.",
    intro:
      "At Salesforce prices, one forgotten seat pays for a lot of tooling. LicenseMeter queries the user list with license type and last login and cross-checks every license against Entra ID.",
    steps: [
      {
        title: "Create a Connected App",
        body: "In Setup > App Manager, create a Connected App with OAuth enabled and Enable Client Credentials Flow checked. Under Selected OAuth Scopes, add 'Manage user data via APIs (api)' - without it the token issues but the user query is rejected, so the connection validates yet reads nothing.",
        doc: {
          label:
            "Salesforce: Configure a Connected App for the Client Credentials Flow",
          href: "https://help.salesforce.com/s/articleView?id=xcloud.connected_app_client_credentials_setup.htm&type=5",
        },
      },
      {
        title: "Set a read-only run-as user",
        body: "Under Manage > Edit Policies > Client Credentials Flow, set the execution user. Use a dedicated integration user with API Enabled and View All Users (read-only) - View All Users is what lets the single query return every active user when User Sharing is on; without it the list comes back empty or partial. LicenseMeter's only query is the user list.",
      },
      {
        title: "Connect",
        body: "Paste your production My Domain URL (https://<org>.my.salesforce.com) or sandbox My Domain URL (https://<org>.sandbox.my.salesforce.com), plus the consumer key and consumer secret, on the Salesforce connector page. Validated before storage, encrypted at rest.",
      },
    ],
    reads: [
      "The user list: email, name, active flag and license type",
      "Last login per user",
    ],
    neverReads: [
      "CRM records: no accounts, contacts, opportunities or reports",
    ],
    detects: detectsOf("salesforce"),
    settingsPath: "/app/connectors/salesforce",
  },
  {
    slug: "openai",
    name: "OpenAI",
    kind: "api",
    summary:
      "Track your organization's OpenAI API spend by day and catch departed employees still on the console. One admin key, read-only.",
    intro:
      "API spend is invisible until the invoice, and console membership outlives offboarding. With one Admin API key, LicenseMeter backfills up to 180 days of daily cost data and cross-checks every console member against Entra ID.",
    steps: [
      {
        title: "Create an Admin API key",
        body: "An Organization Owner opens platform.openai.com under Settings > Organization > Admin keys and creates a key. Only Owners can create admin keys; regular project API keys do not work here.",
        doc: {
          label: "OpenAI Admin APIs guide",
          href: "https://developers.openai.com/api/docs/guides/admin-apis",
        },
      },
      {
        title: "Connect",
        body: "Paste the key into the single field on the OpenAI connector page. It is validated read-only before storage and encrypted at rest (AES-256-GCM).",
      },
      {
        title: "Let the first sync backfill",
        body: "Up to 180 days of daily cost data and the current console member list arrive with the first sync. Spend appears on the AI costs page in USD, exactly as billed, never converted.",
      },
    ],
    reads: [
      "Console organization members: email and name",
      "Daily cost totals by line item",
    ],
    neverReads: [
      "Prompts, completions or any request content",
      "Your project API keys' secrets or project data",
    ],
    detects: detectsOf("openai"),
    settingsPath: "/app/connectors/openai",
  },
  {
    slug: "anthropic",
    name: "Anthropic",
    kind: "api",
    summary:
      "Track your organization's Claude API spend by model and catch departed employees still on the console. One admin key, read-only.",
    intro:
      "With one Admin API key, LicenseMeter backfills around 90 days of daily Claude API cost data and cross-checks every console member against Entra ID.",
    steps: [
      {
        title: "Create an Admin API key",
        body: "An organization admin opens the Claude Console (platform.claude.com) under Organization settings > Admin keys and provisions a key, which starts with sk-ant-admin. Admin keys exist on organization accounts, not on individual ones.",
        doc: {
          label: "Anthropic Admin API documentation",
          href: "https://platform.claude.com/docs/en/manage-claude/admin-api",
        },
      },
      {
        title: "Connect",
        body: "Paste the key into the single field on the Anthropic connector page. Validated read-only before storage, encrypted at rest (AES-256-GCM).",
      },
      {
        title: "Let the first sync backfill",
        body: "Around 90 days of daily cost data by model plus the console member list arrive with the first sync. Spend shows on the AI costs page in USD, exactly as billed.",
        doc: {
          label: "Anthropic Usage and Cost API",
          href: "https://platform.claude.com/docs/en/api/usage-cost-api",
        },
      },
    ],
    reads: [
      "Console organization members: email and name",
      "Daily cost totals by model",
    ],
    neverReads: [
      "Prompts, responses or any request content",
      "Your workspace API keys' secrets",
    ],
    detects: detectsOf("anthropic"),
    settingsPath: "/app/connectors/anthropic",
  },
  {
    slug: "chatgpt",
    name: "ChatGPT",
    kind: "import",
    summary:
      "Match your ChatGPT Enterprise or Business member list against Entra ID with a CSV paste. No credentials, no API.",
    intro:
      "ChatGPT seats are bought fast and reviewed rarely. Paste a member table or analytics export if your workspace provides one, and LicenseMeter prices every seat held by someone who is disabled, gone or inactive when the pasted data includes activity dates.",
    steps: [
      {
        title: "Prepare the member data",
        body: "In ChatGPT workspace settings or analytics, use a member table or CSV export if it is available for your workspace. Include the header row so LicenseMeter can detect the available columns.",
        doc: {
          label: "OpenAI: Managing members in ChatGPT Enterprise",
          href: "https://help.openai.com/en/articles/8266401-managing-members-seat-types-roles-and-access-in-chatgpt-enterprise",
        },
      },
      {
        title: "Paste it",
        body: "On the ChatGPT connector page, paste the table or export. Email is required; name, seat type, status and last activity are detected when those columns are present. Comma, semicolon and tab formats all work.",
      },
      {
        title: "Price the seats",
        body: "Set your per-seat price under Licenses & prices (chatgpt:<seat type>) so findings carry your real numbers. Re-import the complete member export in one paste. Each import replaces the entire roster.",
      },
    ],
    reads: [
      "Only what is in your paste: member emails, names, seat types, and status or last-active dates when included",
    ],
    neverReads: [
      "Conversations, prompts or anything inside ChatGPT: no ChatGPT credentials are stored at all",
    ],
    detects: detectsOf("chatgpt"),
    settingsPath: "/app/connectors/chatgpt",
  },
  {
    slug: "claude",
    name: "Claude",
    kind: "import",
    summary:
      "Match your Claude Team or Enterprise member list against Entra ID with a CSV paste. No credentials, no API.",
    intro:
      "Claude seats follow the same offboarding physics as every other subscription. Paste the member list from the admin settings and LicenseMeter prices every seat held by someone who is disabled, gone or inactive.",
    steps: [
      {
        title: "Export the member list",
        body: "In Claude under Organization settings > Members, copy or export the member table including its header row. Admins on Team and Enterprise plans can access it.",
        doc: {
          label: "Claude: Manage members on Team and Enterprise plans",
          href: "https://support.claude.com/en/articles/13133750-manage-members-on-team-and-enterprise-plans",
        },
      },
      {
        title: "Paste it",
        body: "On the Claude connector page, paste the table. Columns for email, name, status, seat type and last activity are detected automatically; comma, semicolon and tab formats all work.",
      },
      {
        title: "Price the seats",
        body: "Set your per-seat price under Licenses & prices (claude:<seat type>). Re-import the complete member export in one paste. Each import replaces the entire roster.",
      },
    ],
    reads: [
      "Only what is in your paste: member emails, names, seat types, status and last-active dates",
    ],
    neverReads: [
      "Conversations, prompts or anything inside Claude: no Claude credentials are stored at all",
    ],
    detects: detectsOf("claude"),
    settingsPath: "/app/connectors/claude",
  },
];

export const connectorGuide = (slug: string): ConnectorGuide | undefined =>
  CONNECTOR_GUIDES.find((g) => g.slug === slug);
