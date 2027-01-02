import { TRIAL_DAYS } from "~/lib/pricing";

/**
 * Posts for /blog, newest first. Content is structured data rather than
 * Markdown so it renders with the site's own components and is checked by
 * the type system. Every product claim in a post must match the code and the
 * docs at docs.licensemeter.com at the time of publishing.
 */

/** Plain text, bold lead-ins and links, in reading order. */
export type Inline =
  string | { strong: string } | { text: string; href: string };

export type BlogBlock =
  | { type: "p"; text: Inline[] }
  | { type: "h2"; id: string; text: string }
  | { type: "list"; items: Inline[][] }
  | { type: "steps"; items: { title: string; body: Inline[] }[] }
  | { type: "note"; title: string; text: Inline[] }
  | {
      type: "table";
      caption: string;
      head: string[];
      rows: Inline[][][];
    }
  | { type: "code"; label: string; code: string }
  | { type: "meteringSample" };

export type BlogPost = {
  slug: string;
  title: string;
  /** Used for the <title> and search snippet. The post title stays the H1. */
  seoTitle?: string;
  seoDescription?: string;
  /** Default search and share description. */
  description: string;
  /** One or two sentences for the index card and the post lede. */
  excerpt: string;
  /** YYYY-MM-DD. */
  publishedOn: string;
  /** YYYY-MM-DD, when the post was last substantively updated. */
  updatedOn?: string;
  author: { name: string; role: string; url: string };
  tag: string;
  body: BlogBlock[];
  /** The closing call to action under the post. */
  cta: {
    title: string;
    body: string;
    primary: { label: string; href: string };
    secondary: { label: string; href: string };
  };
};

const UGUR = {
  name: "Ugur Koc",
  role: "Maintainer, Microsoft MVP for Intune",
  url: "https://ugurkoc.de",
};

const METERING_DOCS =
  "https://docs.licensemeter.com/connectors/windows-metering/";

export const BLOG_POSTS: BlogPost[] = [
  {
    slug: "track-microsoft-365-license-changes",
    title: "How to track Microsoft 365 license changes month over month",
    seoTitle: "Track Microsoft 365 license changes month over month",
    seoDescription:
      "Save a monthly snapshot of enabled and assigned seats per user product in Microsoft 365, then compare two files. Two PowerShell scripts included.",
    description:
      "A guide for Microsoft 365 admins and MSPs: save a monthly snapshot of enabled and assigned seats, compare two files, and read what changed.",
    excerpt:
      "Save a snapshot of enabled and assigned seats for each user-assignable product on a fixed day each month, then compare two files. The subscribedSkus endpoint in Microsoft Graph returns current counts, not history. Two PowerShell scripts do this for one tenant or a list of client tenants.",
    publishedOn: "2027-01-02",
    author: UGUR,
    tag: "Guide",
    body: [
      {
        type: "p",
        text: [
          "Save a snapshot of enabled and assigned seats for each user-assignable product on a fixed day each month, then compare two files. The subscribedSkus endpoint in Microsoft Graph returns ",
          {
            text: "current license counts",
            href: "https://learn.microsoft.com/en-us/graph/api/resources/subscribedsku?view=graph-rest-1.0",
          },
          ", not past ones, so a month without a snapshot is hard to rebuild. Enabled seats are the units of an active subscription. They show capacity, not what you were billed. The two PowerShell scripts below work for one tenant or for a list of client tenants and only read from Microsoft 365.",
        ],
      },
      {
        type: "h2",
        id: "what-microsoft-keeps",
        text: "What Microsoft keeps about past license changes",
      },
      {
        type: "p",
        text: [
          "We found no single documented Microsoft report that gives both enabled and assigned seats for every product, month by month. Each source below shows a part of the picture.",
        ],
      },
      {
        type: "table",
        caption: "Where past license changes can be found",
        head: ["Source", "What it shows", "How far back", "What it lacks"],
        rows: [
          [
            [
              {
                text: "Graph subscribedSkus",
                href: "https://learn.microsoft.com/en-us/graph/api/resources/subscribedsku?view=graph-rest-1.0",
              },
            ],
            [
              "Current enabled and assigned counts for each product. consumedUnits is the number of licenses that have been assigned.",
            ],
            ["Now only."],
            ["The resource has no date or history property."],
          ],
          [
            [
              {
                text: "Microsoft 365 usage analytics",
                href: "https://learn.microsoft.com/en-us/microsoft-365/admin/usage-analytics/usage-analytics?view=o365-worldwide",
              },
              " in Power BI",
            ],
            [
              "A licensing report with the count of users who were assigned each license type and the distribution for each month.",
            ],
            [
              "A rolling 12-month window: month-end counts for completed months and partial data for the current month, per the ",
              {
                text: "data model",
                href: "https://learn.microsoft.com/en-us/microsoft-365/admin/usage-analytics/usage-analytics-data-model?view=o365-worldwide",
              },
              ".",
            ],
            [
              "We saw no field for enabled or purchased seats in the licensing table. It needs Power BI Pro and has to be turned on first.",
            ],
          ],
          [
            [
              {
                text: "Microsoft Entra audit log",
                href: "https://learn.microsoft.com/en-us/entra/identity/monitoring-health/reference-audit-activities",
              },
            ],
            [
              'The activity "Change user license". It is about assignments to users.',
            ],
            [
              "By default seven days on Microsoft Entra ID Free, 30 days on P1 and P2, per the ",
              {
                text: "retention page",
                href: "https://learn.microsoft.com/en-us/entra/identity/monitoring-health/reference-reports-data-retention",
              },
              ". Logs can be kept longer by routing them to Azure storage.",
            ],
            ["It is a list of events. There are no monthly totals."],
          ],
          [
            [
              {
                text: "Microsoft Purview audit log",
                href: "https://learn.microsoft.com/en-us/purview/audit-log-activities",
              },
            ],
            [
              'The activity "Changed user license". To see which licenses changed, Microsoft points to the corresponding Updated user activity.',
            ],
            [
              "By default 180 days with Audit (Standard). With Audit (Premium), one year for Microsoft Entra records of users with Office 365 E5, Microsoft 365 E5 or a listed Purview add-on. For other users it is 180 days. Custom policies can change the period for user records, per the ",
              {
                text: "retention policies page",
                href: "https://learn.microsoft.com/en-us/purview/audit-log-retention-policies",
              },
              ". Records made by apps or system processes are kept for a fixed year, per the ",
              {
                text: "auditing overview",
                href: "https://learn.microsoft.com/en-us/purview/audit-solutions-overview",
              },
              ".",
            ],
            [
              "For changes made by a person, the default period depends on the license of that person, not of the person who got the license. There are no monthly totals.",
            ],
          ],
          [
            [
              {
                text: "Partner Center reconciliation files",
                href: "https://learn.microsoft.com/en-us/partner-center/billing/use-the-reconciliation-files",
              },
              " (direct-bill partners and indirect providers)",
            ],
            [
              "Charges for each billing period, for each customer's subscriptions, and events such as adding licenses mid-term. Charge types for new commerce licenses include addQuantity and removeQuantity, listed on the ",
              {
                text: "charge types page",
                href: "https://learn.microsoft.com/en-us/partner-center/billing/recon-file-charge-types",
              },
              ".",
            ],
            [
              "Files are per billing period, and large invoices can be split into several files. The page does not say how long they stay available.",
            ],
            [
              "It is billing data. It shows billed quantities, not assigned seats.",
            ],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "A Microsoft Q&A moderator answered a question about finding past quantity changes. The advice was to open Billing > Your products, select the subscription and check whether an order history is available for it, then search the Purview audit log, which only helps if auditing was on at the time ",
          {
            text: "(forum answer)",
            href: "https://learn.microsoft.com/en-us/answers/questions/6103997/unexpected-increase-in-microsoft-365-subscription",
          },
          ". It is a forum answer. It does not promise that every subscription has an order history.",
        ],
      },
      {
        type: "p",
        text: [
          "The Your products page shows the product name, assigned licenses, total licenses and status for each subscription. It needs a global or billing admin ",
          {
            text: "(Microsoft documentation)",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/admin-overview/what-subscription-do-i-have?view=o365-worldwide",
          },
          ". That is a view of today, not of last month.",
        ],
      },
      {
        type: "h2",
        id: "save-snapshot",
        text: "Save a license snapshot each month",
      },
      {
        type: "p",
        text: [
          "The script reads the subscribed SKUs of each tenant and writes one CSV file per day. Run it on the same day each month. Save it as save-snapshot.ps1.",
        ],
      },
      {
        type: "code",
        label: "Save a license snapshot for one or more tenants (read-only)",
        code: '$ErrorActionPreference = "Stop"\n\n# One line per tenant: your own, or each client tenant you may read\n$tenants = @("contoso.onmicrosoft.com")\n\n$file = "./licenses-$(Get-Date -Format \'yyyy-MM-dd\').csv"\nif (Test-Path $file) { throw "$file already exists" }\n\n$rows = foreach ($tenant in $tenants) {\n  Connect-MgGraph -TenantId $tenant -Scopes "LicenseAssignment.Read.All" -ContextScope Process -NoWelcome\n  $tenantId = (Get-MgContext).TenantId\n  $skus = @(Get-MgSubscribedSku -All | Where-Object AppliesTo -eq "User")\n  if ($skus.Count -eq 0) { throw "No user products returned for $tenant" }\n  $skus | ForEach-Object {\n    [pscustomobject]@{\n      Tenant    = $tenant\n      TenantId  = $tenantId\n      SkuId     = $_.SkuId\n      Product   = $_.SkuPartNumber\n      Enabled   = $_.PrepaidUnits.Enabled\n      Warning   = $_.PrepaidUnits.Warning\n      Suspended = $_.PrepaidUnits.Suspended\n      LockedOut = $_.PrepaidUnits.LockedOut\n      Assigned  = $_.ConsumedUnits\n    }\n  }\n  Disconnect-MgGraph | Out-Null\n}\n\n# Written only after every tenant was read\n$rows | Export-Csv $file -NoClobber\n"Saved $(@($rows).Count) rows to $file"',
      },
      {
        type: "list",
        items: [
          [
            { strong: "Requirements." },
            " PowerShell 7 and the Microsoft Graph PowerShell SDK.",
          ],
          [
            { strong: "Permission." },
            " The script asks for LicenseAssignment.Read.All. Microsoft lists it as the least privileged permission for ",
            {
              text: "List subscribedSkus",
              href: "https://learn.microsoft.com/en-us/graph/api/subscribedsku-list?view=graph-rest-1.0",
            },
            ". The signed-in user needs a supported role such as Global Reader or Directory Readers. An admin may have to consent to the permission in each tenant.",
          ],
          [
            { strong: "Sign-in." },
            " The script connects to each tenant in $tenants in turn. As written, it works with tenants in the global Microsoft cloud, not in national clouds. Whether you see a sign-in prompt each time depends on your computer and the policies of the tenant. It uses -ContextScope Process, which limits the sign-in to the current PowerShell session ",
            {
              text: "(Microsoft documentation)",
              href: "https://learn.microsoft.com/en-us/powershell/microsoftgraph/authentication-commands?view=graph-powershell-1.0",
            },
            ". Replace contoso.onmicrosoft.com with your tenant.",
          ],
          [
            { strong: "Output." },
            " It writes licenses-YYYY-MM-DD.csv in the current folder. It stops if a file of the same day exists. It writes the file only after every tenant was read, and it stops if a tenant returns no user products. The files contain tenant names and seat counts, no user names.",
          ],
          [
            { strong: "Company-wide SKUs." },
            " The script skips them, so each product in this guide means each product that you can assign to users. A SKU has appliesTo User or Company, and only User SKUs are assignable ",
            {
              text: "(subscribedSku)",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/subscribedsku?view=graph-rest-1.0",
            },
            ".",
          ],
          [
            { strong: "Columns." },
            " Tenant, TenantId, SkuId, Product, Enabled, Warning, Suspended, LockedOut, Assigned. Product is the SkuPartNumber, such as SPE_E3. The ",
            {
              text: "service plan reference",
              href: "https://learn.microsoft.com/en-us/entra/identity/users/licensing-service-plan-reference",
            },
            " maps these names to product names. Assigned is consumedUnits.",
          ],
          [
            { strong: "Unit states." },
            " Enabled is units enabled for the active subscription. Warning means the subscription expired and is in the grace period to renew. Suspended means it was canceled and units cannot be assigned, but can be reactivated before they are deleted. LockedOut means the customer canceled the subscription ",
            {
              text: "(licenseUnitsDetail)",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/licenseunitsdetail?view=graph-rest-1.0",
            },
            ".",
          ],
          [
            { strong: "Keep the keys." },
            " TenantId and SkuId are the matching key in the compare script. Do not edit them.",
          ],
        ],
      },
      { type: "h2", id: "compare-snapshots", text: "Compare two snapshots" },
      {
        type: "p",
        text: [
          "Save this as compare-snapshots.ps1 in the same folder. It needs PowerShell 7. It reads two CSV files and does not connect to Microsoft 365.",
        ],
      },
      {
        type: "code",
        label: "Compare two license snapshots (read-only)",
        code: 'param(\n  [Parameter(Mandatory)] [string] $Before,\n  [Parameter(Mandatory)] [string] $After\n)\n$ErrorActionPreference = "Stop"\n\nfunction Read-Snapshot($path) {\n  $map = @{}\n  foreach ($row in Import-Csv $path) {\n    $key = "$($row.TenantId)|$($row.SkuId)"\n    if ($map.ContainsKey($key)) { throw "Duplicate row in ${path}: $key" }\n    $map[$key] = $row\n  }\n  if ($map.Count -eq 0) { throw "No rows in $path" }\n  $map\n}\n\n$old = Read-Snapshot $Before\n$new = Read-Snapshot $After\n\n# A tenant that is missing from one file is a gap in the data, not a change\n$oldTenants = @($old.Values.TenantId | Sort-Object -Unique)\n$newTenants = @($new.Values.TenantId | Sort-Object -Unique)\nif (Compare-Object $oldTenants $newTenants) { throw "The files contain different tenant IDs" }\n\n@($old.Keys) + @($new.Keys) | Sort-Object -Unique | ForEach-Object {\n  $o = $old[$_]; $n = $new[$_]; $row = $n ?? $o\n  [pscustomobject]@{\n    Tenant         = $row.Tenant\n    Product        = $row.Product\n    EnabledBefore  = [int]$o.Enabled\n    EnabledNow     = [int]$n.Enabled\n    EnabledChange  = [int]$n.Enabled - [int]$o.Enabled\n    AssignedBefore = [int]$o.Assigned\n    AssignedNow    = [int]$n.Assigned\n    AssignedChange = [int]$n.Assigned - [int]$o.Assigned\n    FreeNow        = [int]$n.Enabled - [int]$n.Assigned\n  }\n} | Where-Object { $_.EnabledChange -or $_.AssignedChange } | Sort-Object Tenant, Product',
      },
      {
        type: "p",
        text: ["Run it with the older file first and the newer file second."],
      },
      {
        type: "code",
        label: "Example command",
        code: "./compare-snapshots.ps1 -Before ./licenses-2026-12-01.csv -After ./licenses-2027-01-01.csv",
      },
      {
        type: "list",
        items: [
          [
            "The script shows only products whose Enabled or Assigned changed. No output means that it found no difference in either number.",
          ],
          ["A product missing from one file counts as 0 there."],
          [
            "It stops if the tenant IDs in the rows of the two files differ, if a file has no rows, or if the same TenantId and SkuId appear twice in one file. It does not check edited files for other mistakes, so use the snapshot files as they were saved.",
          ],
          [
            "FreeNow is EnabledNow minus AssignedNow. It is a calculated number, not a billing field.",
          ],
          [
            "It does not compare Warning, Suspended or LockedOut. Look at those columns in the file when Enabled falls.",
          ],
          [
            "A swap is invisible here. If one user loses a seat and another gets it, the count stays the same.",
          ],
        ],
      },
      {
        type: "table",
        caption:
          "Example output, shortened. This is made-up example data, not a real tenant.",
        head: ["Tenant", "Product", "Enabled", "Assigned", "FreeNow"],
        rows: [
          [
            ["a.example"],
            ["POWER_BI_PRO"],
            ["0 to 5 (+5)"],
            ["0 to 5 (+5)"],
            ["0"],
          ],
          [
            ["a.example"],
            ["SPE_E3"],
            ["100 to 110 (+10)"],
            ["96 to 98 (+2)"],
            ["12"],
          ],
          [
            ["a.example"],
            ["VISIOCLIENT"],
            ["10 to 0 (-10)"],
            ["4 to 0 (-4)"],
            ["0"],
          ],
          [
            ["b.example"],
            ["SPE_E3"],
            ["20 to 20 (0)"],
            ["20 to 17 (-3)"],
            ["3"],
          ],
        ],
      },
      { type: "h2", id: "read-the-change", text: "How to read the change" },
      {
        type: "table",
        caption: "What a change can mean and what to check next",
        head: ["What changed", "What it can mean", "What to check next"],
        rows: [
          [
            ["Enabled up more than Assigned"],
            [
              "Capacity grew faster than assignments, for example because seats were bought ahead of need.",
            ],
            ["Check the billing records and ask who ordered the seats."],
          ],
          [
            ["Assigned down, Enabled the same"],
            [
              "Seats were freed. In a paid subscription you still pay for them if the billed quantity did not change.",
            ],
            [
              "Follow ",
              {
                text: "how to find unassigned Microsoft 365 licenses",
                href: "/blog/find-unassigned-microsoft-365-licenses",
              },
              ".",
            ],
          ],
          [
            ["Assigned up, Enabled the same"],
            [
              "More seats are in use, for example by new joiners. The file does not show who received them.",
            ],
            [
              "Check FreeNow before the next order, and the audit log if you need names.",
            ],
          ],
          [
            ["Enabled down"],
            [
              "Seats may have been removed, or a subscription expired or was canceled.",
            ],
            [
              "Check the Warning, Suspended and LockedOut columns and the renewal date. See the ",
              {
                text: "license review before renewal",
                href: "/blog/microsoft-365-license-review-before-renewal",
              },
              ".",
            ],
          ],
          [
            ["A new product"],
            [
              "A new purchase, a trial or a self-service purchase can be the reason.",
            ],
            ["Confirm the owner."],
          ],
          [
            ["Both numbers unchanged"],
            [
              "No net change in these two numbers. People may still have swapped.",
            ],
            [
              "Search the audit logs for single assignment changes that are still within the retention period.",
            ],
          ],
        ],
      },
      { type: "h2", id: "client-tenants", text: "For MSPs: client tenants" },
      {
        type: "list",
        items: [
          [
            "Use one file for all clients. The Tenant column separates them. Run the script on the same day each month.",
          ],
          [
            "Use an account with a role such as Global Reader or Directory Readers in each client tenant. Add only tenants you are allowed to read.",
          ],
          [
            "Expect a stop in the first month with a new client. The compare script stops when the two files list different tenants, so that a client missing from one file does not look like a cancellation. For that month, compare copies of both files that contain only the clients in both. The script cannot notice a client that is missing from both files, or a product row that is missing for a client, so check your client list and the files separately.",
          ],
          [
            "Seat counts are not an invoice. If Microsoft bills you for the licenses of the client as a ",
            {
              text: "direct-bill partner or indirect provider",
              href: "https://learn.microsoft.com/en-us/partner-center/billing/billing-basics",
            },
            ", compare with the ",
            {
              text: "reconciliation file",
              href: "https://learn.microsoft.com/en-us/partner-center/billing/use-the-reconciliation-files",
            },
            " before you bill a client. If you are an indirect reseller, use the invoice or billing data from your provider. If you only manage the tenant, ask the client to check its own billing records.",
          ],
          [
            "If you want a ready-made tool, Office Sentry is a free, open-source, self-hosted reporting tool for MSPs. Its README lists a report on licenses bought and assigned month by month and who was given or lost a license ",
            {
              text: "(Office Sentry on GitHub)",
              href: "https://github.com/JackD99/OfficeSentry",
            },
            ". We have not tested it.",
          ],
          [
            "To see license waste across client tenants in one list, see the LicenseMeter ",
            { text: "page for MSPs", href: "/msp" },
            ".",
          ],
        ],
      },
      {
        type: "h2",
        id: "licensemeter-part",
        text: "What LicenseMeter does and does not do",
      },
      {
        type: "p",
        text: [
          "LicenseMeter reads the tenant with a read-only connector. The Overview page charts monthly spend and estimated waste for each day it recorded, with a CSV export. The chart appears once there are three daily snapshots. You can look back 12 months on Free and 24 months on Pro and MSP. History begins with the first recorded snapshot, so it cannot show months before you connected.",
        ],
      },
      {
        type: "p",
        text: [
          "On Pro and MSP, the ",
          { text: "MCP server", href: "https://docs.licensemeter.com/mcp/" },
          " returns monthly spend, waste, purchased seats and assigned seats as workspace totals. By default it uses the last recorded day of each calendar month. On the MSP plan, the portfolio flags a client when its estimated monthly waste is more than 20% higher than about 30 days earlier. The ",
          {
            text: "license inventory CSV",
            href: "https://docs.licensemeter.com/exports/",
          },
          " has product quantities and prices from the latest data in the workspace. Refresh first if you need current numbers.",
        ],
      },
      {
        type: "p",
        text: [
          "The documented trend views show totals for the workspace, not a comparison of two months product by product. Use the scripts above to compare enabled and assigned seats by product, and your billing records for purchased quantities. For the wider routine, see ",
          {
            text: "how to manage Microsoft 365 licenses",
            href: "/blog/manage-microsoft-365-licenses",
          },
          ", ",
          {
            text: "when a PowerShell license audit is enough",
            href: "/blog/powershell-license-audit-enough",
          },
          ", the ",
          {
            text: "Excel license tracking comparison",
            href: "/compare/excel-license-tracking",
          },
          " and the ",
          {
            text: "comparison of license management tools",
            href: "/compare/best-microsoft-365-license-management-tools",
          },
          ".",
        ],
      },
      { type: "h2", id: "tested", text: "What was tested" },
      {
        type: "p",
        text: [
          "We tested on 2027-01-02 in our test tenant, with PowerShell 7.7.1 and the Microsoft.Graph.Authentication module 2.42.0. We saved a snapshot, assigned one free product to two temporary users and saved a second snapshot. The comparison showed Assigned +2 and Enabled +0 for that product. Comparing a file with itself returned no rows. Made-up files with two tenants and a new, a removed and a resized product gave the example table above. The stop checks worked. A later query of the Microsoft Entra audit log returned a Change user license entry for each of the two temporary users. We did not measure how long entries take to appear. The temporary users were removed.",
        ],
      },
      {
        type: "p",
        text: [
          "Our test connected with an existing access token and skipped the connect and disconnect commands in the script. So we did not test interactive sign-in, consent or switching between tenants. We also did not test a real second tenant, access through GDAP, or a real purchase or cancellation.",
        ],
      },
      { type: "h2", id: "faq", text: "Frequently asked questions" },
      {
        type: "list",
        items: [
          [
            {
              strong:
                "Can I see license counts from last month in the admin center?",
            },
            " Your products lists current assigned and total licenses. A Microsoft Q&A moderator said some subscriptions may have an order history ",
            {
              text: "(forum answer)",
              href: "https://learn.microsoft.com/en-us/answers/questions/6103997/unexpected-increase-in-microsoft-365-subscription",
            },
            ". For assigned licenses by month, Microsoft offers ",
            {
              text: "Microsoft 365 usage analytics",
              href: "https://learn.microsoft.com/en-us/microsoft-365/admin/usage-analytics/usage-analytics?view=o365-worldwide",
            },
            " in Power BI. We found no documented monthly history of enabled seats for every product.",
          ],
          [
            { strong: "How do I find who changed a license?" },
            ' Search the audit logs for "Change user license" in the ',
            {
              text: "Microsoft Entra audit log",
              href: "https://learn.microsoft.com/en-us/entra/identity/monitoring-health/reference-audit-activities",
            },
            ' or "Changed user license" in the ',
            {
              text: "Microsoft Purview audit log",
              href: "https://learn.microsoft.com/en-us/purview/audit-log-activities",
            },
            ". For the Purview log, Microsoft points to the corresponding Updated user activity to see which licenses changed. Check the initiator or actor fields of a record. They can show a user, an app or a system process, and sometimes only an ID. If you find nothing, widen the search to other user and group license activities. An empty result does not prove that nothing changed.",
          ],
          [
            { strong: "How long does Microsoft keep license changes?" },
            " It depends on the log. Microsoft Entra keeps its own audit log seven days on Free and 30 days on P1 and P2 by default ",
            {
              text: "(retention)",
              href: "https://learn.microsoft.com/en-us/entra/identity/monitoring-health/reference-reports-data-retention",
            },
            ". The separate Purview log keeps records 180 days by default with Audit (Standard), and Microsoft Entra records one year with Audit (Premium) if the person who made the change has a qualifying license. Custom policies can change this for user records ",
            {
              text: "(retention policies)",
              href: "https://learn.microsoft.com/en-us/purview/audit-log-retention-policies",
            },
            ". Records made by apps or system processes are kept for a fixed year ",
            {
              text: "(auditing overview)",
              href: "https://learn.microsoft.com/en-us/purview/audit-solutions-overview",
            },
            ". Your own monthly snapshot files stay as long as you keep them.",
          ],
          [
            {
              strong:
                "Can I get last month's numbers if I did not save a snapshot?",
            },
            " Not from subscribedSkus, which has no history. Microsoft 365 usage analytics can show assigned licenses for past months, and audit events show single changes. Partners that Microsoft bills directly can look up billed quantities in the ",
            {
              text: "reconciliation files",
              href: "https://learn.microsoft.com/en-us/partner-center/billing/use-the-reconciliation-files",
            },
            ".",
          ],
          [
            { strong: "Does a lower assigned count reduce my bill?" },
            " Not by itself. You also have to reduce the number of licenses in the subscription. Check first that enough seats are free for the planned reduction. If not, unassign only licenses that people no longer need. With a Microsoft Customer Agreement billing account, recurring billing must be on, and you have seven days after buying or renewing. Seats added in the middle of a term have their own seven days. If that window is closed, the subscription details page lists the date when the change takes effect, and the change appears on the first invoice after the renewal date ",
            {
              text: "(Microsoft documentation)",
              href: "https://learn.microsoft.com/en-us/microsoft-365/commerce/buy-licenses?view=o365-worldwide",
            },
            ".",
          ],
        ],
      },
      { type: "h2", id: "sources", text: "Sources" },
      {
        type: "p",
        text: ["These pages were read on 2027-01-02."],
      },
      {
        type: "list",
        items: [
          [
            {
              text: "List subscribedSkus",
              href: "https://learn.microsoft.com/en-us/graph/api/subscribedsku-list?view=graph-rest-1.0",
            },
            " supports the permission, the $select limit and the role requirement.",
          ],
          [
            {
              text: "subscribedSku resource",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/subscribedsku?view=graph-rest-1.0",
            },
            " supports consumedUnits, appliesTo and the absence of a history property.",
          ],
          [
            {
              text: "licenseUnitsDetail resource",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/licenseunitsdetail?view=graph-rest-1.0",
            },
            " supports the meaning of enabled, warning, suspended and lockedOut.",
          ],
          [
            {
              text: "Service plan reference",
              href: "https://learn.microsoft.com/en-us/entra/identity/users/licensing-service-plan-reference",
            },
            " supports the mapping of SkuPartNumber to product names.",
          ],
          [
            {
              text: "Graph PowerShell authentication commands",
              href: "https://learn.microsoft.com/en-us/powershell/microsoftgraph/authentication-commands?view=graph-powershell-1.0",
            },
            " supports the -ContextScope Process behavior.",
          ],
          [
            {
              text: "Microsoft 365 usage analytics",
              href: "https://learn.microsoft.com/en-us/microsoft-365/admin/usage-analytics/usage-analytics?view=o365-worldwide",
            },
            " and its ",
            {
              text: "data model",
              href: "https://learn.microsoft.com/en-us/microsoft-365/admin/usage-analytics/usage-analytics-data-model?view=o365-worldwide",
            },
            " support the monthly licensing report and the 12-month window. The ",
            {
              text: "setup page",
              href: "https://learn.microsoft.com/en-us/microsoft-365/admin/usage-analytics/enable-usage-analytics?view=o365-worldwide",
            },
            " supports the Power BI Pro requirement.",
          ],
          [
            {
              text: "Microsoft Entra audit activities",
              href: "https://learn.microsoft.com/en-us/entra/identity/monitoring-health/reference-audit-activities",
            },
            ' supports the "Change user license" activity.',
          ],
          [
            {
              text: "Microsoft Entra data retention",
              href: "https://learn.microsoft.com/en-us/entra/identity/monitoring-health/reference-reports-data-retention",
            },
            " supports the seven and 30 day audit log retention.",
          ],
          [
            {
              text: "Purview audit log activities",
              href: "https://learn.microsoft.com/en-us/purview/audit-log-activities",
            },
            ' supports the "Changed user license" activity and the Updated user pointer.',
          ],
          [
            {
              text: "Purview audit log retention policies",
              href: "https://learn.microsoft.com/en-us/purview/audit-log-retention-policies",
            },
            " supports the 180 day and one year retention for user records. The ",
            {
              text: "Purview auditing overview",
              href: "https://learn.microsoft.com/en-us/purview/audit-solutions-overview",
            },
            " supports the fixed year for apps and system processes.",
          ],
          [
            {
              text: "Use the reconciliation files",
              href: "https://learn.microsoft.com/en-us/partner-center/billing/use-the-reconciliation-files",
            },
            " supports what the files contain.",
          ],
          [
            {
              text: "Reconciliation file charge types",
              href: "https://learn.microsoft.com/en-us/partner-center/billing/recon-file-charge-types",
            },
            " supports the addQuantity and removeQuantity charge types.",
          ],
          [
            {
              text: "Microsoft Q&A answer on subscription quantity",
              href: "https://learn.microsoft.com/en-us/answers/questions/6103997/unexpected-increase-in-microsoft-365-subscription",
            },
            " supports the order history and Purview advice. It is a forum answer.",
          ],
          [
            {
              text: "What subscription do I have",
              href: "https://learn.microsoft.com/en-us/microsoft-365/admin/admin-overview/what-subscription-do-i-have?view=o365-worldwide",
            },
            " supports what Your products shows and the admin role needed.",
          ],
          [
            {
              text: "Buy licenses",
              href: "https://learn.microsoft.com/en-us/microsoft-365/commerce/buy-licenses?view=o365-worldwide",
            },
            " supports the rules for removing seats.",
          ],
          [
            {
              text: "Office Sentry on GitHub",
              href: "https://github.com/JackD99/OfficeSentry",
            },
            " supports the description of the third-party tool.",
          ],
          [
            {
              text: "LicenseMeter MCP docs",
              href: "https://docs.licensemeter.com/mcp/",
            },
            " supports the monthly totals from the MCP server.",
          ],
          [
            {
              text: "LicenseMeter exports docs",
              href: "https://docs.licensemeter.com/exports/",
            },
            " supports the license inventory CSV.",
          ],
        ],
      },
    ],
    cta: {
      title: "Find seats you pay for but do not use",
      body: "A monthly snapshot shows how counts move. LicenseMeter flags paid seats that nobody holds, based on the latest sync of its read-only Microsoft 365 connector.",
      primary: {
        label: "See unassigned Microsoft 365 licenses",
        href: "/waste/unassigned-microsoft-365-licenses",
      },
      secondary: { label: "See LicenseMeter for MSPs", href: "/msp" },
    },
  },
  {
    slug: "microsoft-365-license-pools",
    title:
      "Microsoft 365 license pools: what exists and how to approximate them",
    seoTitle: "Microsoft 365 license pools: what exists, what to use",
    seoDescription:
      "We found no built-in department quota for Microsoft 365 user licenses. See what Graph allotments preview and how to track seats by department.",
    description:
      "We found no generally available way to reserve Microsoft 365 user licenses for a department. Microsoft Graph previews pools called allotments. Compare groups, administrative units, a budget script and CoreView.",
    excerpt:
      "We found no documented, generally available way to reserve Microsoft 365 user licenses for a department. Microsoft Graph previews license pools called allotments, but describes no way to create one per department. Track seats with licensed groups, delegate with administrative units and compare assigned seats with a budget.",
    publishedOn: "2027-01-01",
    author: UGUR,
    tag: "Guide",
    cta: {
      title: "Find seats to take back before a department asks for more",
      body: "LicenseMeter does not reserve seats or enforce department budgets. It finds unassigned paid seats, disabled accounts that still hold a paid license, and inactive licensed users where activity data is available. These findings are included in every plan, including Free.",
      primary: {
        label: "See unassigned Microsoft 365 licenses",
        href: "/waste/unassigned-microsoft-365-licenses",
      },
      secondary: {
        label: "Read the license review guide",
        href: "/blog/microsoft-365-license-review-before-renewal",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "For user licenses, the Licenses page in the Microsoft 365 admin center can show ",
          {
            text: "one total for all subscriptions of the same product",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/assign-licenses-to-users?view=o365-worldwide",
          },
          ". We found no documented, generally available way to reserve those seats for a department, group or administrative unit. Microsoft Graph previews license pools called allotments, but the preview describes no way to create one for a department. Groups can organize assignments, administrative units can limit who may assign, and a script can flag a department that is over its budget. None of them reserves seats. A hard limit needs a custom or third-party tool that checks the limit before it assigns, such as CoreView.",
        ],
      },
      {
        type: "h2",
        id: "what-is-a-pool",
        text: "What a license pool is, and what Microsoft offers",
      },
      {
        type: "p",
        text: [
          "A license pool is a share of a product's seats that belongs to one part of the company, such as a department, a country or a subsidiary. That part can assign seats from its share but cannot go over it. CoreView uses the name License Pools for one of its features. Microsoft uses the word allotment.",
        ],
      },
      {
        type: "p",
        text: [
          "In a ",
          {
            text: "Microsoft Entra blog post",
            href: "https://techcommunity.microsoft.com/blog/microsoft-entra-blog/migrate-your-apps-to-access-the-license-managements-apis-from-microsoft-graph/2464366",
          },
          " last updated on July 29, 2022, Microsoft announced a new licensing platform. It said that allotments would let you separate licenses into smaller batches, set limits on how many are used and delegate who manages them. On January 1, 2027, the ",
          {
            text: "cloud licensing API overview",
            href: "https://learn.microsoft.com/en-us/graph/api/resources/cloud-licensing-api-overview?view=graph-rest-beta",
          },
          " still describes allotments as a beta and says that use in production applications is not supported. The ",
          {
            text: "allotment reference",
            href: "https://learn.microsoft.com/en-us/graph/api/resources/cloudlicensing-allotment?view=graph-rest-beta",
          },
          " has methods to list allotments and to assign licenses from them. It has no method to create, split or resize one, and the number of licenses in an allotment is read-only.",
        ],
      },
      {
        type: "p",
        text: [
          "We listed the allotments in our test tenant on the same day. Each of its four products had exactly one allotment, with the scope organization and the full number of licenses. That is one tenant, so yours can differ. You can check it with the read-only request ",
          {
            text: "List allotments",
            href: "https://learn.microsoft.com/en-us/graph/api/cloudlicensing-admincloudlicensing-list-allotments?view=graph-rest-beta",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "Two forum answers describe the same gap. On 2022-08-11 a Microsoft moderator answered a ",
          {
            text: "Microsoft Q&A question about administrative units",
            href: "https://learn.microsoft.com/en-us/answers/questions/955831/can-licenses-be-directly-assigned-to-an-administra",
          },
          " about giving a unit its own seats. The answer was no. The moderator suggested group-based licensing with Privileged Access Groups for the licenses of each business unit, plus access reviews. The answer is about seats. An administrator's permissions can be limited to a unit, as shown below. The asker had described the problem: the seats that several business units bought rest in one tenant-wide count, so one unit can assign seats that another unit paid for.",
        ],
      },
      {
        type: "p",
        text: [
          "On 2024-10-07 a Microsoft MVP replied in the ",
          {
            text: "Microsoft Community Hub",
            href: "https://techcommunity.microsoft.com/discussions/admincenter/limiting-admins-to-specific-domains-and-licenses-quantities/4264336",
          },
          " that you can scope some admin tasks to administrative units, but you cannot create license pools. The reply says to build your own license management tool or use a third-party product.",
        ],
      },
      {
        type: "note",
        title: "How sure is this",
        text: [
          "Both answers are forum posts, not product documentation. The preview can change at any time, and a missing method in the documentation does not prove that Microsoft offers none elsewhere. We checked on 2027-01-01. Look at the current Microsoft pages before you rely on this.",
        ],
      },
      {
        type: "h2",
        id: "options",
        text: "Four options compared",
      },
      {
        type: "table",
        caption: "Ways to get something like license pools",
        head: [
          "Option",
          "What it does",
          "Does it stop an over-assignment",
          "What you need",
        ],
        rows: [
          [
            ["One group per department"],
            [
              "Assigns the product to the members of a department group. Membership shows who should get a seat, not who received one.",
            ],
            [
              "No. A group has no seat limit of its own. Assignments can fail when the tenant does not have enough free seats.",
            ],
            [
              "A subscription that includes group-based licensing and a supported group type. Dynamic membership has extra requirements, described below.",
            ],
          ],
          [
            ["Administrative unit with a scoped License Administrator"],
            ["Limits that role assignment to the unit."],
            [
              "No. It limits where the role applies, not how many seats it can use.",
            ],
            [
              "A Microsoft Entra ID P1 or P2 license for each scoped administrator.",
            ],
          ],
          [
            ["Budget script"],
            [
              "Counts user licenses per department and product and compares them with a budget in a CSV file.",
            ],
            ["No. It reports, it does not block."],
            [
              "PowerShell 7, the Microsoft Graph PowerShell SDK and a CSV file.",
            ],
          ],
          [
            ["CoreView License Pools"],
            [
              "Creates pools from criteria such as department, or from CoreView's own portal attributes, and lets operators assign within them.",
            ],
            [
              "Yes for operators who are limited to a pool, when products are allocated and Reporting only is off. Operators with the Global License role and direct assignments in Microsoft are outside that limit.",
            ],
            ["A CoreView plan or add-on that includes License Pools."],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "The facts in the table come from Microsoft's pages on ",
          {
            text: "group licensing",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/manage-group-licenses?view=o365-worldwide",
          },
          ", ",
          {
            text: "administrative units",
            href: "https://learn.microsoft.com/en-us/entra/identity/role-based-access-control/administrative-units",
          },
          " and ",
          {
            text: "roles with administrative unit scope",
            href: "https://learn.microsoft.com/en-us/entra/identity/role-based-access-control/admin-units-assign-roles",
          },
          ", and from CoreView's help pages on ",
          {
            text: "License Pools",
            href: "https://help.coreview.com/license-pools-get-started/license-pools-overview",
          },
          ", the ",
          {
            text: "License Pools center",
            href: "https://help.coreview.com/license-pools-center",
          },
          " and ",
          {
            text: "Enforce mode",
            href: "https://help.coreview.com/enforce-mode/enforce-mode-overview",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "group-per-department",
        text: "Set up one licensed group per department",
      },
      {
        type: "steps",
        items: [
          {
            title: "Create one group per department",
            body: [
              "First confirm that your subscription includes group-based licensing. Use a Microsoft Entra security group. For a fixed team, add the members by hand. For a department that changes often, use dynamic user membership with a rule such as ",
              { strong: 'user.department -eq "Sales"' },
              ". For that, the tenant needs enough Microsoft Entra ID P1 or Intune for Education licenses to cover each unique user in its dynamic groups. You do not have to assign those licenses to the users, according to ",
              {
                text: "Microsoft's dynamic membership rules page",
                href: "https://learn.microsoft.com/en-us/entra/identity/users/groups-dynamic-membership",
              },
              ". If you want to reuse a mail-enabled or Microsoft 365 group, first check that it can hold licenses. The rule is only as good as the Department text on the user, so keep it clean.",
            ],
          },
          {
            title: "Assign the product to the group",
            body: [
              "In the Microsoft 365 admin center, open ",
              { strong: "Billing > Licenses" },
              ", select ",
              { strong: "Assign licenses" },
              ", pick the group and the subscription. You need at least the Groups Administrator, License Administrator or User Administrator role, as ",
              {
                text: "Microsoft's group licensing page",
                href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/manage-group-licenses?view=o365-worldwide",
              },
              " describes.",
            ],
          },
          {
            title: "Check the result",
            body: [
              "Open the product and select ",
              { strong: "Errors & issues" },
              ". Group licensing records a failure on the user and shows it later. An assignment can also fail while seats are free, for example because of conflicting service plans or an unsupported usage location.",
            ],
          },
        ],
      },
      {
        type: "p",
        text: ["Keep these warnings in mind:"],
      },
      {
        type: "list",
        items: [
          [
            { strong: "No nested groups." },
            " If you assign licenses to a nested group, only users in the first-level group are assigned licenses.",
          ],
          [
            { strong: "Too few free seats." },
            " When too few seats are available, Microsoft lists the error Not enough licenses. Its fixes are to buy more licenses, remove unused direct assignments or free licenses from other groups or users.",
          ],
          [
            { strong: "Mind the order when someone moves." },
            " In groups you manage by hand, add the user to the new group, confirm the new license, and only then remove them from the old group. Removing first can interrupt access. You cannot add or remove members of a dynamic group by hand, so change the attribute, check the result and plan for a possible gap.",
          ],
          [
            { strong: "Check for direct licenses." },
            " A user can hold the same product directly and through the group. Before you remove the direct license, confirm that the group license is active and includes the services the user needs.",
          ],
        ],
      },
      {
        type: "h2",
        id: "administrative-units",
        text: "Delegate with administrative units",
      },
      {
        type: "p",
        text: [
          "An administrative unit is a container for users, groups or devices. If you assign the License Administrator role with the scope of a unit, ",
          {
            text: "Microsoft says",
            href: "https://learn.microsoft.com/en-us/entra/identity/role-based-access-control/admin-units-assign-roles",
          },
          " that this role assignment covers license assignments within the unit only. Each scoped administrator needs a Microsoft Entra ID P1 or P2 license. Microsoft Entra ID Free is enough for members you add by hand. If the unit uses dynamic membership rules, each member needs a Microsoft Entra ID P1 license.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Other roles still count." },
            " The scope applies to this role assignment. It does not take away permissions that the same person has through another role.",
          ],
          [
            { strong: "Group licensing in a unit." },
            " Use Microsoft Graph or PowerShell for this. The ",
            {
              text: "administrative units page",
              href: "https://learn.microsoft.com/en-us/entra/identity/role-based-access-control/administrative-units",
            },
            " lists the Microsoft Entra admin center as supported and the Microsoft 365 admin center as not supported, while the group licensing page sends you to the Microsoft 365 admin center. Test a portal in your own tenant before you rely on it.",
          ],
          [
            { strong: "Adding a group does not add its members." },
            " A group in a unit brings the group into scope, not its users. Add the users to the unit as well.",
          ],
        ],
      },
      {
        type: "note",
        title: "This limits who, not how many",
        text: [
          "The scope limits where the role applies. It does not limit how many of the tenant's available seats the unit can use. As the question above describes, one unit can assign seats that another unit paid for. Use units to decide who may assign, and a budget or a tool to decide how many.",
        ],
      },
      {
        type: "h2",
        id: "budget-script",
        text: "Compare assigned seats with a budget per department",
      },
      {
        type: "p",
        text: [
          "This read-only script counts user licenses per department and product, from direct and group assignments, and compares them with a budget in a CSV file. It reports, it does not block. Run it with PowerShell 7 and the Microsoft Graph PowerShell SDK, from the folder that contains license-budget.csv. Sign in as a member of the tenant, not as a guest, with a work or school account that has a role supported by ",
          {
            text: "List subscribedSkus",
            href: "https://learn.microsoft.com/en-us/graph/api/subscribedsku-list?view=graph-rest-1.0",
          },
          ", such as Directory Readers or Global Reader. The script requests User.Read.All, which needs consent from an admin, and LicenseAssignment.Read.All.",
        ],
      },
      {
        type: "code",
        label: "Compare assigned seats with a department budget (read-only)",
        code: '$ErrorActionPreference = "Stop"\nConnect-MgGraph -Scopes "User.Read.All", "LicenseAssignment.Read.All"\n\n# license-budget.csv has the columns Department, Product and Seats\n$budget = @{}\nImport-Csv ./license-budget.csv | ForEach-Object {\n  if (-not $_.Department.Trim() -or -not $_.Product.Trim()) { throw "Budget row without Department or Product" }\n  $key = "$($_.Department.Trim())|$($_.Product.Trim())"\n  if ($budget.ContainsKey($key)) { throw "Duplicate budget row: $key" }\n  $budget[$key] = [int][uint32]::Parse($_.Seats)\n}\n\n$skuName = @{}\nGet-MgSubscribedSku -All | ForEach-Object { $skuName[$_.SkuId] = $_.SkuPartNumber }\n\n$assigned = @{}\nGet-MgUser -All -Property Id, Department, AssignedLicenses | ForEach-Object {\n  $department = "$($_.Department)".Trim()\n  if ($department -eq "(no department)") { throw "Reserved department name on user $($_.Id)" }\n  if (-not $department) { $department = "(no department)" }\n  foreach ($license in $_.AssignedLicenses) {\n    $product = $skuName[$license.SkuId] ?? $license.SkuId\n    $assigned["$department|$product"]++\n  }\n}\n\n@($budget.Keys) + @($assigned.Keys) | Sort-Object -Unique | ForEach-Object {\n  $department, $product = $_ -split "\\|", 2\n  [pscustomobject]@{\n    Department = $department\n    Product    = $product\n    Assigned   = [int]$assigned[$_]\n    Budget     = $budget[$_]\n    Left       = if ($null -ne $budget[$_]) { $budget[$_] - [int]$assigned[$_] }\n  }\n}',
      },
      {
        type: "code",
        label: "Example license-budget.csv",
        code: "Department,Product,Seats\nSales,SPE_E3,40\nSales,POWER_BI_PRO,10\nLegal,SPE_E3,12\n",
      },
      {
        type: "list",
        items: [
          [
            { strong: "Department, Product, Seats" },
            " are the columns of the CSV file. Product is the SKU part number, the same text that Get-MgSubscribedSku shows as SkuPartNumber. Seats is your budget as a whole number from 0 to 2,147,483,647. Use one row per department and product. The script stops at a duplicate row, an empty Department or Product, or an invalid number. A department name must not contain the | character.",
          ],
          [
            { strong: "Assigned" },
            " counts each user once per product. It uses the Department text on the user and ignores upper and lower case. Users without a department appear as (no department). To give them a budget, use the same text in the CSV file. The script stops if a user has that text as a real department name. A product without a known name appears as its ID.",
          ],
          [
            { strong: "Left" },
            " is Budget minus Assigned. A value below zero means the department is over budget. An empty Budget means that no budget row exists for that department and product.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Keep the Department text clean, because Sale and Sales count as two departments. Keep the budgets for a product within the capacity you want to use. You can read the product total under ",
          { strong: "Billing > Licenses" },
          ". If you budget only paid seats, check the quantity of each subscription under Billing > Your products and leave out trials. The script still counts every assignment of the product, including those on trial seats. The script does not compare budgets with your purchased seats, and it does not see capacity that is bought for the tenant and not assigned to users, such as Windows 365 Flex. ",
          {
            text: "Recent changes can take time to show",
            href: "https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-1.0",
          },
          ", so repeat a check that looks wrong.",
        ],
      },
      {
        type: "h2",
        id: "third-party",
        text: "When a third-party tool fits",
      },
      {
        type: "p",
        text: [
          "If you need a hard limit per department, assignments have to go through a tool that checks the limit, and administrators must not be able to go around it. You can build one or buy one. CoreView's ",
          {
            text: "License Pools overview",
            href: "https://help.coreview.com/license-pools-get-started/license-pools-overview",
          },
          " says its pools distribute licenses to segments such as departments or countries and delegate the management to local administrators. CoreView says the pools are recalculated every 30 minutes.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Limits and Reporting only." },
            " ",
            {
              text: "According to CoreView",
              href: "https://help.coreview.com/enforce-mode/enforce-mode-overview",
            },
            ", Enforce mode builds pools from criteria such as country and department. ",
            {
              text: "Assign mode",
              href: "https://help.coreview.com/assign-mode/assign-mode-overview",
            },
            " builds them from CoreView portal attributes. In both modes you can allocate products to pools. CoreView can then stop an operator who is limited to a pool from going over its allocation. With Reporting only, it shows the licenses in use and enforces nothing. Operators with the Global License role are not held to one pool. They can also change the allocation if an organization setting allows it. Direct assignments in Microsoft do not go through CoreView. The ",
            {
              text: "CoreView pricing page",
              href: "https://www.coreview.com/pricing",
            },
            " lists which plans include License Pools.",
          ],
          [
            { strong: "Direct assignments in Microsoft." },
            " The ",
            {
              text: "License Pools center",
              href: "https://help.coreview.com/license-pools-center",
            },
            " has an over-allocated filter. Its page says that licenses assigned directly in Microsoft, outside CoreView, can be brought into pools with the edit function. Check for those before you trust the counts.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "This can fit a tenant with many delegated administrators. For a smaller tenant, groups and the budget script may be enough. See ",
          {
            text: "LicenseMeter compared with CoreView",
            href: "/compare/coreview",
          },
          " and ",
          {
            text: "the CoreView alternatives",
            href: "/compare/coreview-alternatives",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "licensemeter",
        text: "What LicenseMeter does and does not do",
      },
      {
        type: "p",
        text: [
          "LicenseMeter does not reserve seats, enforce department budgets or offer license pools. It helps you find seats to take back before a department asks for more: ",
          {
            text: "unassigned paid seats",
            href: "/waste/unassigned-microsoft-365-licenses",
          },
          ", ",
          {
            text: "disabled accounts that still hold a paid license",
            href: "/waste/disabled-accounts-still-licensed",
          },
          " and inactive licensed users where activity data is available. Cost estimates use your workspace prices where a price is set. These findings are included in every plan, including Free.",
        ],
      },
      {
        type: "p",
        text: [
          "To see where it fits, read ",
          {
            text: "the comparison of Microsoft 365 license management tools",
            href: "/compare/best-microsoft-365-license-management-tools",
          },
          ". To use the same idea by hand, follow ",
          {
            text: "the license review before renewal",
            href: "/blog/microsoft-365-license-review-before-renewal",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "tested",
        text: "What was tested",
      },
      {
        type: "p",
        text: [
          "On January 1, 2027, we tested the counting and the CSV comparison in a test tenant, with version 2.42.0 of the Microsoft.Graph.Authentication module. The test used an existing access token, so the interactive sign-in, the consent and the role requirement in the script are untested. We created two temporary disabled users. Their Department text was e2e-Sales and e2e-sales, and each got one FLOW_FREE license directly. The CSV had a budget of 1 for e2e-Sales and 3 for e2e-Legal.",
        ],
      },
      {
        type: "list",
        items: [
          [
            "e2e-Sales showed Assigned 2, Budget 1 and Left -1. The two spellings of the department counted as one row.",
          ],
          ["e2e-Legal showed Assigned 0, Budget 3 and Left 3."],
          [
            "We compared the script totals for all three user products with a separate count of the AssignedLicenses property and with Microsoft's consumedUnits. All three agreed from the second of six rounds on. In the first of these rounds, the script itself counted 4 FLOW_FREE licenses while the other two counts were 6. In another run that day, consumedUnits was the one that showed 4. So wait and run the check again after a change. None of these counts separates direct from group licenses.",
          ],
          [
            "The script stopped at a duplicate budget row, at an empty Department or Product, and at a negative, an empty and a decimal number. It also stopped when we gave a test user the reserved department name.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "We deleted both test users afterwards. Not tested: assigning licenses from an allotment, administrative unit scoping, running out of seats in a group, and CoreView. Those parts rest on the Microsoft and CoreView pages in this guide.",
        ],
      },
      { type: "h2", id: "faq", text: "Frequently asked questions" },
      {
        type: "list",
        items: [
          [
            { strong: "Does Microsoft 365 have license pools?" },
            " Not as a generally available way to reserve user licenses for a department, as far as we found. Microsoft Graph previews license pools called allotments. That API is in beta, is not supported in production applications and has no documented method to create a pool for a department. We checked on 2027-01-01.",
          ],
          [
            {
              strong:
                "Can I limit how many Microsoft 365 user licenses a department assigns?",
            },
            " We found no documented built-in limit for user licenses. Use groups to organize assignments and compare the assigned licenses with a budget. To enforce a limit, all assignments have to go through a tool that checks it.",
          ],
          [
            {
              strong:
                "Does an administrative unit give a department its own seats?",
            },
            " No. It limits where a role assignment applies. It does not reserve seats for the unit.",
          ],
          [
            {
              strong:
                "What happens when there are not enough seats for a licensed group?",
            },
            " A group has no seats of its own. If the tenant does not have enough free seats for the product, users can get the error Not enough licenses. Check Errors & issues on the product. We did not test this.",
          ],
          [
            { strong: "Does the budget script stop an over-assignment?" },
            " No. It is read-only and shows a Left value below zero when a department is over budget. Someone has to act on it.",
          ],
        ],
      },
      { type: "h2", id: "sources", text: "Sources" },
      {
        type: "p",
        text: [
          "All pages were read on 2027-01-01. They can change, so check the current version before you rely on a detail.",
        ],
      },
      {
        type: "list",
        items: [
          [
            {
              text: "Assign or unassign licenses to a group in the Microsoft 365 admin center",
              href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/manage-group-licenses?view=o365-worldwide",
            },
            ": roles, nested groups, moving users, errors.",
          ],
          [
            {
              text: "Dynamic membership rules for groups",
              href: "https://learn.microsoft.com/en-us/entra/identity/users/groups-dynamic-membership",
            },
            ": the department rule and the P1 requirement.",
          ],
          [
            {
              text: "Administrative units in Microsoft Entra ID",
              href: "https://learn.microsoft.com/en-us/entra/identity/role-based-access-control/administrative-units",
            },
            " and ",
            {
              text: "Assign Microsoft Entra roles with administrative unit scope",
              href: "https://learn.microsoft.com/en-us/entra/identity/role-based-access-control/admin-units-assign-roles",
            },
            ": scope, groups, licenses and the admin center limits.",
          ],
          [
            {
              text: "Microsoft Q&A, license pool for an administrative unit",
              href: "https://learn.microsoft.com/en-us/answers/questions/955831/can-licenses-be-directly-assigned-to-an-administra",
            },
            " and ",
            {
              text: "Microsoft Community Hub, limiting admins to licenses quantities",
              href: "https://techcommunity.microsoft.com/discussions/admincenter/limiting-admins-to-specific-domains-and-licenses-quantities/4264336",
            },
            ": the forum answers.",
          ],
          [
            {
              text: "Cloud licensing API in Microsoft Graph",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/cloud-licensing-api-overview?view=graph-rest-beta",
            },
            ", ",
            {
              text: "allotment resource",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/cloudlicensing-allotment?view=graph-rest-beta",
            },
            " and ",
            {
              text: "Microsoft Entra blog, license management APIs",
              href: "https://techcommunity.microsoft.com/blog/microsoft-entra-blog/migrate-your-apps-to-access-the-license-managements-apis-from-microsoft-graph/2464366",
            },
            ": allotments and their preview status.",
          ],
          [
            {
              text: "CoreView License Pools overview",
              href: "https://help.coreview.com/license-pools-get-started/license-pools-overview",
            },
            ", ",
            {
              text: "Enforce mode overview",
              href: "https://help.coreview.com/enforce-mode/enforce-mode-overview",
            },
            " and ",
            {
              text: "License Pools center",
              href: "https://help.coreview.com/license-pools-center",
            },
            ": pools, modes, recalculation and the over-allocated filter. Assign mode is described in the ",
            {
              text: "Assign mode overview",
              href: "https://help.coreview.com/assign-mode/assign-mode-overview",
            },
            ".",
          ],
          [
            {
              text: "List subscribedSkus",
              href: "https://learn.microsoft.com/en-us/graph/api/subscribedsku-list?view=graph-rest-1.0",
            },
            " and ",
            {
              text: "List users",
              href: "https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-1.0",
            },
            ": permissions, roles and replication delays.",
          ],
        ],
      },
    ],
  },
  {
    slug: "fix-mutuallyexclusiveviolation-license-assignment",
    title: "How to fix mutually exclusive service plans in Microsoft 365",
    seoTitle: "MutuallyExclusiveViolation: fix the M365 license error",
    seoDescription:
      "Two service plans on one user conflict. Find the plans and the products behind them, then remove one license or turn off one plan. With PowerShell checks.",
    description:
      "License assignment failed because service plans are mutually exclusive? Find the two plans and the products that contain them, then remove the redundant license or turn off one plan.",
    excerpt:
      "MutuallyExclusiveViolation means two products for the same user contain service plans that cannot be assigned together. Find the two plans, decide which product the user needs, then remove the other license or turn off one plan.",
    publishedOn: "2026-12-31",
    author: UGUR,
    tag: "Guide",
    cta: {
      title: "Find overlaps that show no error",
      body: "LicenseMeter flags possible overlap for a fixed list of product pairs on active users, taking turned-off plans into account. It estimates the monthly impact from your price book. The finding is included in every plan, including Free.",
      primary: {
        label: "Compare it with the admin center",
        href: "/compare/m365-admin-center",
      },
      secondary: {
        label: "Read the detection rules",
        href: "https://docs.licensemeter.com/findings/rules/",
      },
    },
    body: [
      {
        type: "p",
        text: [
          {
            strong: "MutuallyExclusiveViolation",
          },
          " means that two products for the same user contain service plans that cannot be assigned at the same time. Find the two plans, decide which product the user needs, then remove the other license or turn off one of the plans. If a group license still shows the error after that, select Reprocess.",
        ],
      },
      {
        type: "p",
        text: [
          "Some tools show the problem as a message instead. ",
          {
            text: "Atria’s documentation",
            href: "https://docs.getatria.com/docs/troubleshooting/msoluser&service",
          },
          " quotes it as “License Assignment Failed because Service Plans GUID, GUID are mutually exclusive”, where each GUID is the ID of a service plan, not of a product. If you see DependencyViolation while removing a license, use ",
          {
            text: "the DependencyViolation guide",
            href: "/blog/fix-dependencyviolation-license-removal",
          },
          ". If you see it while assigning an add-on, check for a missing prerequisite plan.",
        ],
      },
      {
        type: "h2",
        id: "causes",
        text: "Which plans conflict",
      },
      {
        type: "p",
        text: [
          "A product such as Office 365 E3 is a bundle of service plans. Microsoft’s ",
          {
            text: "service plan reference",
            href: "https://learn.microsoft.com/en-us/entra/identity/users/licensing-service-plan-reference",
          },
          " has a list of plans that it says cannot be assigned together, grouped by service:",
        ],
      },
      {
        type: "table",
        caption: "Selection from Microsoft’s conflict tables",
        head: ["Service", "Plan names in the reference"],
        rows: [
          [["Intune"], ["INTUNE_A, INTUNE_A_VL, INTUNE_B"]],
          [
            ["SharePoint Online"],
            [
              "SHAREPOINTDESKLESS, SHAREPOINTSTANDARD, SHAREPOINTENTERPRISE, ONEDRIVEENTERPRISE and others",
            ],
          ],
          [
            ["Skype for Business"],
            ["MCOIMP, MCOLITE, MCOSTANDARD, MCOSTANDARD_MIDMARKET"],
          ],
          [
            ["Skype for Business calling plans"],
            ["MCOPSTN1, MCOPSTN2, MCOPSTN5"],
          ],
          [["Yammer"], ["YAMMER_ENTERPRISE, YAMMER_EDU, YAMMER_MIDSIZE"]],
          [
            ["Dynamics CRM"],
            [
              "DYN365_ENTERPRISE_SALES, DYN365_ENTERPRISE_TEAM_MEMBERS, DYN365_ENTERPRISE_P1_IW and others",
            ],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Microsoft says these tables are for reference only and that it does not plan to update them periodically for newly added services. Some entries may no longer block an assignment, as the next section shows for Exchange Online and SharePoint Online. Use the tables as a hint, and trust the error in your own tenant.",
        ],
      },
      {
        type: "h2",
        id: "e1-e3",
        text: "Office 365 E1 and E3 together: Microsoft’s pages disagree",
      },
      {
        type: "p",
        text: [
          "The service plan reference and the ",
          {
            text: "group licensing article",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/manage-group-licenses?view=o365-worldwide",
          },
          " still use Office 365 E1 with Office 365 E3 as their example of a conflict, because of Exchange Online Plan 1 and Plan 2. The Exchange team ",
          {
            text: "announced on January 20, 2023",
            href: "https://techcommunity.microsoft.com/blog/exchange/introducing-support-for-concurrent-exchange-online-license-assignments/3721098",
          },
          " that one user can hold more than one Exchange Online license, and that any combination of its listed plans is allowed. The list includes Office 365 E1, E3 and E5, Microsoft 365 Business Basic, Standard and Premium, and the frontline plans. The same post says that SharePoint Online already supported concurrent license assignments.",
        ],
      },
      {
        type: "list",
        items: [
          [
            {
              strong: "If E1 with E3 fails in your tenant,",
            },
            " do not assume that Exchange is the cause. Read which plans the error names.",
          ],
          [
            {
              strong: "If E1 with E3 works,",
            },
            " the user now holds two licenses and no error tells you. Exchange Online applies the features of the higher plan, so the lower license may be a seat you do not need.",
          ],
        ],
      },
      {
        type: "h2",
        id: "find-users",
        text: "Find users with a recorded conflict",
      },
      {
        type: "p",
        text: [
          "Microsoft says that direct assignment errors appear immediately, while group-based licensing records the failure on the user and shows it later. In the Microsoft 365 admin center, open ",
          {
            strong: "Billing > Licenses",
          },
          ", select the product and open ",
          {
            strong: "Errors & issues",
          },
          ". To check all products in one pass, use this read-only script with PowerShell 7 and the Microsoft Graph PowerShell SDK. Sign in with a role that can read users and subscribed products, for example Global Reader. The permissions in the script also need consent, and User.Read.All needs it from an admin.",
        ],
      },
      {
        type: "code",
        label: "List recorded license conflicts (read-only)",
        code: '$ErrorActionPreference = "Stop"\nConnect-MgGraph -Scopes "User.Read.All", "LicenseAssignment.Read.All"\n\n$skuName = @{}\nGet-MgSubscribedSku -All | ForEach-Object { $skuName[$_.SkuId] = $_.SkuPartNumber }\n\nGet-MgUser -All -Property Id, UserPrincipalName, LicenseAssignmentStates |\n  ForEach-Object {\n    $user = $_\n    $user.LicenseAssignmentStates |\n      Where-Object Error -eq "MutuallyExclusiveViolation" |\n      ForEach-Object {\n        [pscustomobject]@{\n          User    = $user.UserPrincipalName\n          Product = $skuName[$_.SkuId] ?? $_.SkuId\n          Source  = $_.AssignedByGroup ?? "Direct"\n          State   = $_.State\n        }\n      }\n  }',
      },
      {
        type: "p",
        text: [
          "Source shows Direct or the ID of the group that assigned the license. If the script finishes without output, Microsoft Graph returned no assignment with this error. A direct assignment that was rejected may appear only in the response to that request, and ",
          {
            text: "recent changes can take time to show",
            href: "https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-1.0",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "decode",
        text: "Find the products behind the two plans",
      },
      {
        type: "p",
        text: [
          "If your error names two service plan IDs, paste them and the user into this script and run it in the same session. If it names none, compare the service plans of the failed product with those of the user’s other products, and start with the services in the table above.",
        ],
      },
      {
        type: "code",
        label: "Show which of your products contain the plans (read-only)",
        code: '$ErrorActionPreference = "Stop"\n$userId  = "user@contoso.com"\n$planIds = "<first service plan ID>", "<second service plan ID>"\n\n$states = (Get-MgUser -UserId $userId -Property LicenseAssignmentStates).LicenseAssignmentStates\n\nforeach ($sku in Get-MgSubscribedSku -All) {\n  foreach ($plan in $sku.ServicePlans | Where-Object ServicePlanId -in $planIds) {\n    $rows = @($states | Where-Object SkuId -eq $sku.SkuId)\n    if (-not $rows) { $rows = @($null) }\n    foreach ($row in $rows) {\n      [pscustomobject]@{\n        PlanId  = $plan.ServicePlanId\n        Plan    = $plan.ServicePlanName\n        Product = $sku.SkuPartNumber\n        Source  = if ($row) { $row.AssignedByGroup ?? "Direct" } else { "No assignment returned" }\n        State   = $row.State\n        Error   = $row.Error\n        PlanOff = if ($row) { $row.DisabledPlans -contains $plan.ServicePlanId }\n      }\n    }\n  }\n}',
      },
      {
        type: "list",
        items: [
          [
            {
              strong: "Source",
            },
            " is Direct, a group ID or No assignment returned. The last one means that the user’s licenseAssignmentStates had no entry for this product, which can be the case for the product you tried to assign.",
          ],
          [
            {
              strong: "State and Error",
            },
            " describe that assignment. They and PlanOff are empty when no assignment was returned.",
          ],
          [
            {
              strong: "PlanOff",
            },
            " is True when the assignment lists the plan as turned off. False does not prove that the plan works or that it caused the conflict.",
          ],
          [
            {
              strong: "No row for an ID",
            },
            " means that Microsoft Graph returned no subscribed product with that plan. Check the ID, then search for it in Microsoft’s reference.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "The rows are candidates. Microsoft’s ",
          {
            text: "licenseAssignmentState resource",
            href: "https://learn.microsoft.com/en-us/graph/api/resources/licenseassignmentstate?view=graph-rest-1.0",
          },
          " describes the fields, but it does not name the other product in a conflict.",
        ],
      },
      {
        type: "h2",
        id: "fix",
        text: "Choose the fix",
      },
      {
        type: "table",
        caption: "Which fix fits which situation",
        head: ["Situation", "Fix", "Check first"],
        rows: [
          [
            ["One product covers everything the user needs"],
            ["Remove the other license"],
            ["The mailbox warning below"],
          ],
          [
            ["The user needs something from both products"],
            ["Turn off one of the two conflicting plans"],
            ["Which plan the user works with today"],
          ],
          [
            ["The conflict comes from a group license"],
            [
              "Remove the redundant direct license, or change the services on the group license",
            ],
            ["A change to the group applies to all its members"],
          ],
          [
            ["The user moves between licensed groups"],
            [
              "Add the new group, confirm the license, then remove the old group",
            ],
            [
              "If a conflict blocks the new license, solve that first and plan for a gap in access",
            ],
          ],
        ],
      },
      {
        type: "note",
        title: "Protect the mailbox.",
        text: [
          "Check whether the license or plan you want to remove is the user’s only Exchange Online entitlement. If it is, find out whether ",
          {
            text: "Delicensing Resiliency",
            href: "https://learn.microsoft.com/en-us/exchange/recipients-in-exchange-online/manage-user-mailboxes/exchange-online-delicensing-resiliency",
          },
          " is turned on and covers the mailbox. Without it, ",
          {
            text: "Exchange Online immediately disconnects",
            href: "https://learn.microsoft.com/en-us/troubleshoot/exchange/user-and-shared-mailboxes/no-soft-deleted-mailbox-after-license-removal",
          },
          " a regular mailbox that has no hold, and you have 30 days to assign an Exchange Online license again. With it, Microsoft describes a delay of 30 days before the mailbox is disconnected, and permanent deletion after about 60 days.",
        ],
      },
      {
        type: "steps",
        items: [
          {
            title: "Remove a redundant direct license.",
            body: [
              "Open ",
              {
                strong: "Users > Active users",
              },
              ", select the user, open ",
              {
                strong: "Licenses and Apps",
              },
              ", clear the product and save. In Microsoft Graph, ",
              {
                text: "assignLicense",
                href: "https://learn.microsoft.com/en-us/graph/api/user-assignlicense?view=graph-rest-1.0",
              },
              " accepts licenses to add and to remove in one request.",
            ],
          },
          {
            title: "Or turn off one plan.",
            body: [
              "Go to ",
              {
                strong: "Billing > Licenses",
              },
              ", select the product and then the user or group, clear the service and save.",
            ],
          },
          {
            title: "Reprocess if a group error remains.",
            body: [
              "On ",
              {
                strong: "Errors & issues",
              },
              ", select the affected user or group and choose ",
              {
                strong: "Reprocess",
              },
              ". Microsoft limits this to 20 users at a time.",
            ],
          },
          {
            title: "Confirm the result.",
            body: [
              "Read all assignments of the user with the command below. The product you kept should be Active with no error. If you removed only a direct license, the entry without a group ID should be gone, and entries from groups can remain. If you wanted to remove the product completely, no entry for it should remain. If you turned off a plan, its ID should appear under DisabledPlans for the assignment you changed. Then check that the user can open the service.",
            ],
          },
        ],
      },
      {
        type: "code",
        label: "List all license assignments of the user (read-only)",
        code: '$userId = "user@contoso.com"\n\n(Get-MgUser -UserId $userId -Property LicenseAssignmentStates -ErrorAction Stop).LicenseAssignmentStates |\n  Format-List SkuId, AssignedByGroup, State, Error,\n    @{ Name = "DisabledPlans"; Expression = { $_.DisabledPlans -join ", " } }',
      },
      {
        type: "note",
        title: "Be careful if you script the change.",
        text: [
          "Microsoft’s ",
          {
            text: "PowerShell guide for turning off services",
            href: "https://learn.microsoft.com/en-us/microsoft-365/enterprise/disable-access-to-services-with-microsoft-365-powershell?view=o365-worldwide",
          },
          " warns that DisabledPlans overwrites the user’s existing list, so plans that were off can come back on. A script that reads and merges the old list first can still go wrong. In one of our tests, two changes ran without a pause and both reported success, but later reads showed one disabled plan instead of two. Check the IDs of the disabled plans after each change before you make the next one.",
        ],
      },
      {
        type: "h2",
        id: "cost",
        text: "Check whether the user needs both licenses",
      },
      {
        type: "p",
        text: [
          "Turning off a plan can clear the error, but it does not free a seat. If both products stay assigned, both seats stay in use. If one product covers what the user needs, remove the other one from every source. Your bill changes only after you also reduce the number of purchased licenses. See ",
          {
            text: "how to find unassigned Microsoft 365 licenses",
            href: "/blog/find-unassigned-microsoft-365-licenses",
          },
          " and ",
          {
            text: "how to prepare a license review before renewal",
            href: "/blog/microsoft-365-license-review-before-renewal",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "LicenseMeter covers the case without an error. Its “Suite + standalone double-pay” finding, included in every plan, checks active users for a fixed list of pairs, for example Office 365 E3 with Office 365 E1, or Microsoft 365 E5 with Power BI Pro. It takes turned-off plans into account and estimates the monthly impact from your price book, where a product without a price counts as zero. Check what the user needs before you remove anything. The finding does not diagnose MutuallyExclusiveViolation or repair failed assignments. For other tools, see our ",
          {
            text: "comparison of Microsoft 365 license management tools with prices",
            href: "/compare/best-microsoft-365-license-management-tools",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "tested",
        text: "What was tested",
      },
      {
        type: "p",
        text: [
          "On December 31, 2026, we ran the three read-only scripts in a test tenant with Microsoft Graph PowerShell SDK 2.42.0. For a temporary user with the free Power Automate license, the second script reported PlanOff as False before we turned off a plan and as True on six reads afterwards. In an earlier run, the first read after the change still said False, so repeat a check that looks wrong. We did not reproduce a license conflict. The first script returned no rows, so its output for a real conflict and the complete fix are untested.",
        ],
      },
      {
        type: "h2",
        id: "faq",
        text: "Frequently asked questions",
      },
      {
        type: "list",
        items: [
          [
            {
              strong: "What does MutuallyExclusiveViolation mean?",
            },
            " Two products for the same user contain service plans that cannot be assigned at the same time. Remove one of the products or turn off one of the two plans.",
          ],
          [
            {
              strong: "Can a user have Office 365 E1 and E3 at the same time?",
            },
            " Microsoft’s pages disagree. The Exchange team announced in January 2023 that these Exchange Online plans can be combined, while the service plan reference still says that the assignment fails. If E3 covers what the user needs, the E1 license may be redundant.",
          ],
          [
            {
              strong:
                "What is the difference between MutuallyExclusiveViolation and DependencyViolation?",
            },
            " MutuallyExclusiveViolation is about two plans that cannot be together. DependencyViolation is about a plan that needs another one: a removal is blocked because another product depends on the license, or an add-on is assigned without its prerequisite.",
          ],
          [
            {
              strong: "Does Reprocess fix the error?",
            },
            " Not alone. Correct the cause first. If a group license still shows the error, select Reprocess to apply it again.",
          ],
          [
            {
              strong: "Does turning off a service plan reduce the cost?",
            },
            " No. The license stays assigned. To save money, remove the license and then reduce the number of purchased licenses when your agreement allows it.",
          ],
        ],
      },
    ],
  },
  {
    slug: "track-chatgpt-claude-seats-api-spend",
    title:
      "How to track ChatGPT and Claude seats and API spend next to Microsoft 365",
    seoTitle: "Track ChatGPT and Claude seats and API spend",
    seoDescription:
      "Seats and API usage are billed separately. How to track both for ChatGPT, OpenAI, Claude and Anthropic next to Microsoft 365, and which tools do it.",
    description:
      "ChatGPT and Claude seats are billed separately from OpenAI and Anthropic API usage. See where each number comes from, how to put them next to Microsoft 365 licenses, and which tools cover them.",
    excerpt:
      "Estimate seat costs from a member list and your contract prices. Read API spend from the vendor's daily cost report. Keep them as separate lines, and match subscription and API console members against Microsoft Entra ID.",
    publishedOn: "2026-12-30",
    author: UGUR,
    tag: "Guide",
    cta: {
      title: "Put AI seats and API spend next to Microsoft 365",
      body: "The OpenAI, Anthropic, ChatGPT and Claude connectors are included in every LicenseMeter plan, including Free. Connect Microsoft 365 first, then add the ones you pay for.",
      primary: {
        label: "See all connectors",
        href: "/connectors",
      },
      secondary: {
        label: "Read the AI costs docs",
        href: "https://docs.licensemeter.com/ai-costs/",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "To track ChatGPT and Claude for a company, keep two numbers per vendor: ",
          { strong: "seat costs" },
          ", estimated as assigned seats of each type multiplied by your contract price, and ",
          { strong: "API spend" },
          ", which the vendor reports per day. LicenseMeter does this next to Microsoft 365 licenses on its Free plan. It reads daily OpenAI and Anthropic API costs with an admin key, and matches a pasted ChatGPT or Claude member list against Microsoft Entra ID. It does not sync ChatGPT or Claude seats automatically. Torii, Zylo and CloudEagle.ai also cover AI tools and Microsoft 365, and their coverage varies by vendor and plan.",
        ],
      },
      {
        type: "h2",
        id: "seats-and-api",
        text: "Seats and API usage are separate bills",
      },
      {
        type: "p",
        text: [
          "OpenAI says that ",
          {
            text: "ChatGPT and the API platform have separate billing systems",
            href: "https://help.openai.com/en/articles/8156019-how-can-i-move-my-chatgpt-subscription-to-the-api",
          },
          ". Anthropic says that ",
          {
            text: "the Claude API is billed separately from a paid Claude plan",
            href: "https://support.claude.com/en/articles/9876003-i-have-a-paid-claude-subscription-pro-max-team-or-enterprise-plans-why-do-i-have-to-pay-separately-to-use-the-claude-api-and-console",
          },
          ". A report that shows only one of the two is incomplete. A member list also shows assigned seats, not what you are billed for, so check purchased seats against your invoice.",
        ],
      },
      {
        type: "table",
        caption: "Where each number comes from",
        head: ["Cost", "Source", "What LicenseMeter needs"],
        rows: [
          [
            [{ strong: "ChatGPT seats" }],
            ["Workspace member list, for assigned seats by type"],
            ["Access to the workspace member list, and your price per seat"],
          ],
          [
            [{ strong: "Claude seats" }],
            [
              {
                text: "Member CSV export",
                href: "https://support.claude.com/en/articles/13133750-manage-members-on-team-and-enterprise-plans",
              },
              ", for assigned seats by type",
            ],
            ["An organization Admin or above, and your price per seat"],
          ],
          [
            [{ strong: "OpenAI API" }],
            [
              {
                text: "Costs endpoint",
                href: "https://developers.openai.com/api/reference/resources/admin/subresources/organization/subresources/usage/methods/costs",
              },
              ", in daily buckets",
            ],
            ["An organization Admin API key"],
          ],
          [
            [{ strong: "Claude API" }],
            [
              {
                text: "Cost report",
                href: "https://platform.claude.com/docs/en/manage-claude/usage-cost-api",
              },
              ", in USD",
            ],
            ["A Claude Console organization and an Admin API key"],
          ],
          [
            [{ strong: "Microsoft 365" }],
            ["Assigned and purchased licenses in Microsoft Graph"],
            ["Read-only admin consent, and your price per license"],
          ],
        ],
      },
      {
        type: "h2",
        id: "set-up",
        text: "Set it up in LicenseMeter",
      },
      {
        type: "steps",
        items: [
          {
            title: "Connect Microsoft 365.",
            body: [
              "The other connectors need a live, read-only ",
              {
                text: "Microsoft 365 connection",
                href: "https://docs.licensemeter.com/connectors/microsoft/",
              },
              ", because people are matched against Microsoft Entra ID.",
            ],
          },
          {
            title: "Add the OpenAI and Anthropic admin keys.",
            body: [
              "The ",
              { text: "OpenAI connector", href: "/connectors/openai" },
              " requests up to 180 days of daily costs on the first sync. The ",
              { text: "Anthropic connector", href: "/connectors/anthropic" },
              " requests around 90 days. Regular model keys do not work.",
            ],
          },
          {
            title: "Paste the ChatGPT and Claude member lists.",
            body: [
              "Include the header row. Email is required. Name, seat type, status and last activity are used when the columns exist. See the ",
              { text: "ChatGPT", href: "/connectors/chatgpt" },
              " and ",
              { text: "Claude", href: "/connectors/claude" },
              " guides.",
            ],
          },
          {
            title: "Enter your price per seat.",
            body: [
              "Set a monthly price for each seat type in the ",
              {
                text: "price book",
                href: "https://docs.licensemeter.com/licenses-and-prices/",
              },
              ". Missing prices can make the estimated waste too low.",
            ],
          },
          {
            title: "Review the findings and the AI costs page.",
            body: [
              "Look for seats held by accounts that are disabled in Entra ID, and members with no directory match. The ",
              {
                text: "AI costs page",
                href: "https://docs.licensemeter.com/ai-costs/",
              },
              " shows daily API spend in USD.",
            ],
          },
        ],
      },
      {
        type: "h2",
        id: "limits",
        text: "What LicenseMeter does not show",
      },
      {
        type: "list",
        items: [
          [
            { strong: "No automatic seat sync." },
            " ChatGPT and Claude seats are a snapshot of the list you pasted. Paste the complete list again before each review.",
          ],
          [
            { strong: "No inactivity without activity dates." },
            " Anthropic documents name, email, role and seat type in the Claude member export and does not mention a last activity date. LicenseMeter can flag an inactive seat only when the pasted data includes one.",
          ],
          [
            { strong: "No API cost per person." },
            " LicenseMeter groups OpenAI costs by line item and Anthropic costs by description, such as the model. It does not import a breakdown per person.",
          ],
          [
            { strong: "No Claude Enterprise usage cost." },
            " LicenseMeter uses Anthropic's legacy cost report for Claude Console organizations. That report is not available to Claude Enterprise organizations and leaves out Priority Tier costs. Anthropic offers a separate analytics API for Claude Enterprise, which LicenseMeter does not use.",
          ],
          [
            { strong: "No currency conversion." },
            " API costs stay in USD and are not added to your license total.",
          ],
          [
            { strong: "No prompts or responses." },
            " The connectors do not read them.",
          ],
        ],
      },
      {
        type: "h2",
        id: "tools",
        text: "Tools that track AI seats and API spend",
      },
      {
        type: "p",
        text: [
          "We make LicenseMeter, so check the linked vendor pages yourself. We read them on December 30, 2026.",
        ],
      },
      {
        type: "table",
        caption: "ChatGPT and Claude tracking next to Microsoft 365",
        head: ["Tool", "Seats", "API and usage spend", "Price"],
        rows: [
          [
            [{ strong: "LicenseMeter" }],
            ["ChatGPT and Claude, from a pasted member list"],
            ["Daily OpenAI and Anthropic costs"],
            [
              {
                text: "Free plan, EUR 0",
                href: "/pricing",
              },
            ],
          ],
          [
            [{ strong: "Torii" }],
            [
              {
                text: "Syncs ChatGPT members and seat types",
                href: "https://support.toriihq.com/hc/en-us/articles/55340197247643-ChatGPT-Integration",
              },
              " for Enterprise, Edu and Healthcare workspaces. Syncs Claude.ai seats through its AI Lens browser extension",
            ],
            [
              {
                text: "Daily OpenAI and Claude Platform API costs",
                href: "https://support.toriihq.com/hc/en-us/articles/54178614774555-Syncing-AI-cost-data-from-Cursor-OpenAI-Claude-Platform-and-Claude-ai",
              },
              " with its AI Module, per user for Claude Platform. Claude.ai costs need a Claude Enterprise plan",
            ],
            [
              {
                text: "No price on its pricing page",
                href: "https://www.toriihq.com/pricing",
              },
            ],
          ],
          [
            [{ strong: "Zylo" }],
            [
              {
                text: "User-level data for vendors that assign seats, such as ChatGPT",
                href: "https://zylo.com/blog/does-zylo-work-with-your-tech-stack",
              },
            ],
            [
              {
                text: "OpenAI and Anthropic spend by SKU, project or account",
                href: "https://zylo.com/blog/does-zylo-work-with-your-tech-stack",
              },
              ". ",
              {
                text: "Claude Enterprise usage and cost is in public preview",
                href: "https://zylo.com/changelog",
              },
            ],
            [{ text: "Quote", href: "https://zylo.com/pricing" }],
          ],
          [
            [{ strong: "CloudEagle.ai" }],
            [
              {
                text: "Tracks fixed licenses and tokens side by side",
                href: "https://www.cloudeagle.ai/product/ai-governance/ai-usage-control",
              },
            ],
            [
              "Token use and cost by model, user and API key, with your unit price where the vendor API has none",
            ],
            [{ text: "Quote", href: "https://www.cloudeagle.ai/pricing" }],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Consider Torii, Zylo or CloudEagle.ai if you need many more apps or cost per person. If seats must sync automatically, ask whether the integration supports your ChatGPT or Claude plan and returns every assigned seat. Choose LicenseMeter if Microsoft 365 is your main cost and you want AI seats and API spend in the same workspace without a sales process. See also ",
          { text: "LicenseMeter vs Torii", href: "/compare/torii" },
          " and ",
          { text: "LicenseMeter vs Zylo", href: "/compare/zylo" },
          ".",
        ],
      },
      {
        type: "h2",
        id: "without-a-tool",
        text: "Track it without a tool",
      },
      {
        type: "p",
        text: [
          "For a one-time check, a spreadsheet is enough. Open ",
          { strong: "Analytics" },
          " in the OpenAI platform, select ",
          { strong: "Organization analytics" },
          " and then ",
          { strong: "Spend" },
          ". You need to be an organization owner or have the Usage Dashboard permission. In the Claude Console, open the ",
          { strong: "Cost" },
          " page. Add the member lists with your seat prices, then compare the email addresses with your enabled Entra ID accounts. OpenAI documents ",
          {
            text: "how to review and export API usage and costs",
            href: "https://help.openai.com/en/articles/10478918-reviewing-api-usage-and-costs",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "faq",
        text: "Frequently asked questions",
      },
      {
        type: "list",
        items: [
          [
            {
              strong:
                "Which tool tracks ChatGPT and Claude seats next to Microsoft 365 licenses?",
            },
            " LicenseMeter does this on its Free plan, using a pasted ChatGPT or Claude member list. Torii syncs ChatGPT members for eligible workspaces and Claude.ai seats through its browser extension. Zylo documents user-level data for ChatGPT, and CloudEagle.ai documents tracking of fixed licenses and tokens.",
          ],
          [
            {
              strong: "Does a ChatGPT or Claude seat include API usage?",
            },
            " Treat them as separate bills. OpenAI bills API usage separately from ChatGPT, although eligible subscriptions may offer promotional API credits. Anthropic bills the Claude API separately too, although Claude Max, Ultra and Team plans include monthly API credits.",
          ],
          [
            {
              strong: "Can I read Claude API costs on a Claude Team plan?",
            },
            " Not with the Team plan itself. Anthropic's Admin API is not available to organizations on the claude.ai Team plan. If your company also has a Claude Console organization, an admin can create the key there.",
          ],
          [
            {
              strong: "Does removing a Claude member lower the bill?",
            },
            " Not by itself. Anthropic states that removing a member frees the seat for someone else but does not automatically reduce the total number of seats on your plan.",
          ],
          [
            {
              strong: "How do I find AI seats of people who have left?",
            },
            " Compare the member list with Microsoft Entra ID. A seat on a disabled account is a strong signal. A member with no match can also be an external person or use a different email address, so check before you remove anything.",
          ],
        ],
      },
    ],
  },
  {
    slug: "usage-reports-show-anonymous-user-names",
    title:
      "Why Microsoft 365 usage reports show anonymous user names, and how to show real ones",
    seoTitle: "Microsoft 365 reports show anonymous user names",
    seoDescription:
      "Microsoft hides names in usage reports by default. Why it happens, how a Global Administrator shows real names, and what to get approved first.",
    description:
      "Microsoft 365 usage reports hide user, group and site names by default. This is a tenant-wide privacy setting, not an error. See what it hides, how to change it and what you can still do with names hidden.",
    excerpt:
      "Microsoft has hidden user, group and site names in usage reports by default since September 1, 2021. It is one tenant-wide setting. After privacy approval, a Global Administrator can change it in the Microsoft 365 admin center.",
    publishedOn: "2026-12-30",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "See which findings still work with hidden report names",
      body: "LicenseMeter's read-only Microsoft 365 connector reads the report privacy setting and never changes it. Disabled-account and licensed-guest findings stay per user. Usage-based findings can fall back to aggregate counts.",
      primary: {
        label: "Find disabled accounts still licensed",
        href: "/waste/disabled-accounts-still-licensed",
      },
      secondary: {
        label: "Find inactive licensed users",
        href: "/waste/inactive-licensed-users",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "Microsoft 365 usage reports show anonymous strings instead of user names because Microsoft hides user, group and site names by default. It has done so since September 1, 2021, to help companies support their local privacy laws. It is one tenant-wide setting, not an error and not a fault in a single report. A Global Administrator can change it under ",
          { strong: "Settings > Org Settings > Services > Reports" },
          " by clearing ",
          { strong: "Conceal user, group, and site names in all reports" },
          ". Get privacy approval first, then allow a few minutes for the change to take effect.",
        ],
      },
      {
        type: "p",
        text: [
          "Microsoft documents the symptom, the cause and the fix in ",
          {
            text: "its article on anonymous user names in reports",
            href: "https://learn.microsoft.com/en-us/troubleshoot/microsoft-365/admin/miscellaneous/reports-show-anonymous-user-name",
          },
          " and in the ",
          {
            text: "usage reports overview",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/activity-reports/activity-reports?view=o365-worldwide",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "what-is-hidden",
        text: "What the setting hides, and where it applies",
      },
      {
        type: "table",
        caption: "Examples of fields concealed by default, by report area",
        head: ["Report area", "Hidden by default"],
        rows: [
          [
            [
              "User-level usage reports, such as Active users and Mailbox usage",
            ],
            [
              "User IDs, usernames, display names and user principal names, where present",
            ],
          ],
          [["OneDrive and SharePoint site usage"], ["Site IDs and site URLs"]],
          [["Microsoft 365 apps group usage"], ["Group IDs and group names"]],
          [["Viva Engage group usage"], ["Group name and group admin"]],
          [["Teams team usage"], ["Team names"]],
        ],
      },
      {
        type: "p",
        text: [
          "The same setting applies to the Microsoft 365 usage reports in the admin center, in ",
          { strong: "Microsoft Graph" },
          " and in ",
          { strong: "Power BI" },
          ", and to the usage reports in the ",
          { strong: "Microsoft Teams admin center" },
          ". Microsoft adds that some other reports in the Teams admin center follow it too. Source: ",
          {
            text: "Show user, group, or site details in usage reports",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/activity-reports/activity-reports?view=o365-worldwide",
          },
          ".",
        ],
      },
      {
        type: "note",
        title: "What we saw in our lab.",
        text: [
          "On December 30, 2026 we read four usage reports in our own lab tenant through Microsoft Graph (beta endpoint), read-only. The sampled reports concealed identities. A separate check of the setting through Microsoft Graph v1.0 returned DisplayConcealedNames : True. We did not change the setting.",
        ],
      },
      {
        type: "h2",
        id: "admin-center",
        text: "Show real names in the admin center",
      },
      {
        type: "p",
        text: [
          "Changing this affects the whole tenant. It covers Microsoft 365 usage reports in the admin center, Graph, Power BI and the Teams admin center, plus some other Teams admin center reports. Microsoft notes that showing identifiable user information is a logged event in the Microsoft Purview portal audit log. Record the current setting and the reason for the change, and get your privacy approval before you start. See also LicenseMeter's note on ",
          {
            text: "report privacy and detection coverage",
            href: "https://docs.licensemeter.com/troubleshooting/report-privacy/",
          },
          ".",
        ],
      },
      {
        type: "steps",
        items: [
          {
            title: "Sign in as a Global Administrator.",
            body: [
              "Microsoft documents the global administrator role for this setting. Open the ",
              { strong: "Microsoft 365 admin center" },
              ".",
            ],
          },
          {
            title: "Open the Reports setting.",
            body: [
              "Select ",
              { strong: "Settings" },
              " (use ",
              { strong: "Show all" },
              " if you do not see it), then ",
              { strong: "Org Settings" },
              ". On the ",
              { strong: "Services" },
              " tab, select ",
              { strong: "Reports" },
              ".",
            ],
          },
          {
            title: "Clear the concealment checkbox.",
            body: [
              "Uncheck ",
              { strong: "Conceal user, group, and site names in all reports" },
              " and select ",
              { strong: "Save" },
              ".",
            ],
          },
          {
            title: "Wait, then export again.",
            body: [
              "It takes a few minutes for the change to take effect. Open the report or run a new export after that.",
            ],
          },
        ],
      },
      {
        type: "h2",
        id: "graph-powershell",
        text: "Check or change it with Microsoft Graph PowerShell",
      },
      {
        type: "p",
        text: [
          "The setting is the ",
          { strong: "displayConcealedNames" },
          " property of the adminReportSettings resource. ",
          { strong: "true" },
          " configures concealment of usernames, groups and sites for the reports this tenant setting covers. ",
          { strong: "false" },
          " lets authorized viewers see identifiable details in those reports once the change takes effect. Role restrictions still apply. The snippets below use delegated sign-in with a work or school account. This check only reads the setting:",
        ],
      },
      {
        type: "code",
        label: "Microsoft Graph PowerShell: read the report privacy setting",
        code: '# Read-only. Shows whether usage reports conceal names.\nImport-Module Microsoft.Graph.Reports\nConnect-MgGraph -Scopes "ReportSettings.Read.All" -NoWelcome\nGet-MgAdminReportSetting',
      },
      {
        type: "p",
        text: [
          "Microsoft lists ReportSettings.Read.All as the least privileged permission, delegated or application. An administrator must consent to the scope for Microsoft Graph PowerShell, and the signed-in user also needs an appropriate Microsoft Entra administrator role. Both Microsoft pages list this API for the global service only, not for the US Government or China operated by 21Vianet clouds. See ",
          {
            text: "Get adminReportSettings",
            href: "https://learn.microsoft.com/en-us/graph/api/adminreportsettings-get?view=graph-rest-1.0",
          },
          ".",
        ],
      },
      {
        type: "note",
        title: "The next command changes the whole tenant.",
        text: [
          "Run it only after the privacy approval, and check with Get-MgContext that you are signed in to the right tenant. It changes the setting for Microsoft 365 usage reports in the admin center, Graph, Power BI and the Teams admin center. Some other Teams admin center reports follow it too.",
        ],
      },
      {
        type: "code",
        label:
          "Microsoft Graph PowerShell: show real names (tenant-wide change)",
        code: '# CHANGES THE WHOLE TENANT. Run only after privacy approval.\nImport-Module Microsoft.Graph.Reports\nConnect-MgGraph -Scopes "ReportSettings.ReadWrite.All" -NoWelcome\nUpdate-MgAdminReportSetting -BodyParameter @{ displayConcealedNames = $false }',
      },
      {
        type: "p",
        text: [
          "The update needs ReportSettings.ReadWrite.All with administrator consent. The scope alone is not enough for delegated access: the signed-in user also needs an appropriate Microsoft Entra administrator role. Read the value back with the check above. See ",
          {
            text: "Update adminReportSettings",
            href: "https://learn.microsoft.com/en-us/graph/api/adminreportsettings-update?view=graph-rest-1.0",
          },
          ". We ran the read-only check in our lab, but not the update. The update commands follow Microsoft's examples and the property description in the ",
          {
            text: "adminReportSettings resource type",
            href: "https://learn.microsoft.com/en-us/graph/api/resources/adminreportsettings?view=graph-rest-1.0",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "To turn concealment back on, use a session that meets the same role and consent requirements, and set the value to ",
          { strong: "$true" },
          ":",
        ],
      },
      {
        type: "code",
        label:
          "Microsoft Graph PowerShell: conceal names again (tenant-wide change)",
        code: "# CHANGES THE WHOLE TENANT. Re-enables report identity concealment.\nUpdate-MgAdminReportSetting -BodyParameter @{ displayConcealedNames = $true }",
      },
      {
        type: "p",
        text: [
          "In the admin center, select the ",
          { strong: "Conceal user, group, and site names in all reports" },
          " checkbox again and save. Exports you already downloaded, and data that reporting tools already collected, are not erased when you conceal names again.",
        ],
      },
      {
        type: "h2",
        id: "names-hidden",
        text: "What you can still do with names hidden",
      },
      {
        type: "p",
        text: [
          "Keeping names concealed is a valid choice when your privacy rules require it. Some reviews do not need usage reports at all:",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Directory data." },
            " Billing > Licenses shows how many licenses you assigned and left unassigned, and Users > Active users shows who is licensed, unlicensed or a guest. Neither is a usage report. Disabled accounts that still hold licenses also come from the directory, so a review of ",
            {
              text: "disabled users with licenses",
              href: "/blog/remove-license-from-disabled-user",
            },
            " does not depend on report names. Source: ",
            {
              text: "usage reports overview",
              href: "https://learn.microsoft.com/en-us/microsoft-365/admin/activity-reports/activity-reports?view=o365-worldwide",
            },
            ".",
          ],
          [
            { strong: "Entra sign-in activity." },
            " signInActivity is a property of the user object, not of a usage report. Microsoft's guidance for lastSuccessfulSignInDateTime lists a Microsoft Entra ID P1 or P2 license and the AuditLog.Read.All and User.Read.All permissions, and names Reports Reader as the least privileged role for the activity logs. That property exists from December 1, 2023 and is not backfilled. lastSignInDateTime records interactive attempts, including failed ones. See ",
            {
              text: "Microsoft's inactive accounts guide",
              href: "https://learn.microsoft.com/en-us/entra/identity/monitoring-health/howto-manage-inactive-user-accounts",
            },
            ", the ",
            {
              text: "signInActivity resource type",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/signinactivity?view=graph-rest-1.0",
            },
            " and our ",
            {
              text: "inactive users guide",
              href: "/blog/find-inactive-users-microsoft-365#concealed-user-names",
            },
            ".",
          ],
          [
            { strong: "Aggregate counts." },
            " In our lab, the active user report kept its license and last activity columns readable, and 14 of 26 rows had at least one activity date. Apply a defined cutoff and report missing dates separately, because a blank date does not prove that a seat is idle. The report does not tell you whose license to review. The ",
            {
              text: "Copilot usage guide",
              href: "/blog/check-microsoft-365-copilot-usage#concealed-user-names",
            },
            " covers the same trade-off.",
          ],
        ],
      },
      {
        type: "h2",
        id: "still-hidden",
        text: "If names are still hidden after the change",
      },
      {
        type: "list",
        items: [
          [
            { strong: "Wait a few minutes." },
            " Microsoft says the change takes a few minutes to take effect.",
          ],
          [
            { strong: "Read the setting back." },
            " Run Get-MgAdminReportSetting and check the DisplayConcealedNames property. True means concealment is configured. False means it is off in the settings, but does not confirm that every covered report has picked up the change.",
          ],
          [
            { strong: "Export again." },
            " A file you downloaded earlier keeps the values it had.",
          ],
          [
            { strong: "Check the viewer's role." },
            " Microsoft marks Usage Summary Reports Reader and User Experience Success Manager as roles with no user details. Changing the setting in the admin center needs a Global Administrator.",
          ],
          [
            { strong: "Unknown is a different issue." },
            " New users can show as unknown because of occasional delays in creating user profiles. Reports typically become available within 24 to 72 hours, but can take several days.",
          ],
        ],
      },
      {
        type: "h2",
        id: "with-licensemeter",
        text: "What LicenseMeter does with hidden names",
      },
      {
        type: "p",
        text: [
          "The Microsoft 365 connector only reads this setting, with ReportSettings.Read.All. It never changes it. ",
          { strong: "Settings > Detection capabilities" },
          " shows whether identifiable usage reports are available.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Stays per user:" },
            " ",
            {
              text: "disabled accounts that still hold licenses",
              href: "/waste/disabled-accounts-still-licensed",
            },
            " and licensed guests. They come from directory data. Unassigned paid seats stay available per product, from subscription inventory.",
          ],
          [
            { strong: "Degrades:" },
            " ",
            {
              text: "inactive licensed users",
              href: "/waste/inactive-licensed-users",
            },
            ". When Entra sign-in activity is unavailable, LicenseMeter uses available, identifiable workload reports for per-user inactivity checks. If the available workload reports conceal identities, it skips those per-user rules and reports an aggregate count of users with no activity observed in those reports. Separately, if an available Copilot usage report conceals identities, it reports an aggregate count of Copilot seats with no recorded usage.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "The disabled-account and unassigned-seat checks are in the Free plan. See ",
          { text: "pricing", href: "/pricing" },
          " or ",
          {
            text: "compare Microsoft 365 license management tools",
            href: "/compare/best-microsoft-365-license-management-tools",
          },
          ".",
        ],
      },
      { type: "h2", id: "faq", text: "Frequently asked questions" },
      {
        type: "list",
        items: [
          [
            {
              strong:
                "Why do my Microsoft 365 usage reports show anonymous user names?",
            },
            " Since September 1, 2021, Microsoft 365 usage reports have concealed user information by default. It is a privacy default for the tenant, not a fault.",
          ],
          [
            { strong: "What are the replacement values?" },
            " Microsoft calls them anonymous user names. The linked documentation does not describe how they are generated.",
          ],
          [
            { strong: "Who can show the real names?" },
            " Microsoft documents the global administrator role for the admin center change. The Microsoft Graph update needs ReportSettings.ReadWrite.All with administrator consent, plus an appropriate Microsoft Entra administrator role for the signed-in user.",
          ],
          [
            { strong: "Does the change only affect the admin center?" },
            " No. It also applies to usage reports in Microsoft Graph, Power BI and the Teams admin center. Showing identifiable user information is a logged event in the Microsoft Purview portal audit log.",
          ],
          [
            { strong: "Can I show names in one report only?" },
            " No. The checkbox and the Graph property control the same tenant-wide setting. You cannot use it to reveal names in just one covered report.",
          ],
          [
            {
              strong:
                "Can I review Microsoft 365 licenses without showing names?",
            },
            " Partly. Disabled accounts and guests come from directory data, and unassigned seats from subscription data. Reading lastSuccessfulSignInDateTime through Microsoft Graph needs Entra ID P1 or P2 and the matching Graph permissions. Concealed usage reports support totals, not a per-person review.",
          ],
        ],
      },
    ],
  },
  {
    slug: "reclaim-licenses-from-deleted-users",
    title: "How to reclaim Microsoft 365 licenses from deleted users",
    seoTitle: "Reclaim Microsoft 365 licenses from deleted users",
    seoDescription:
      "Deleting a Microsoft 365 user frees the license, but you keep paying for the seat. How to check it is free, reuse it or cut the count, and what a restore does.",
    description:
      "Deleting a Microsoft 365 user frees the assigned license but does not lower the bill. Check the seat, reassign it or reduce the subscription, and know what a restore can bring back.",
    excerpt:
      "Deleting a user frees the license, so there is nothing left to remove from the deleted account. Reassign the seat to avoid buying another one, or reduce the subscription quantity to stop paying for it when your billing terms allow. A restore can bring the user's license assignments back.",
    publishedOn: "2026-12-29",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "See the seats that deleted users leave behind",
      body: "LicenseMeter's read-only Microsoft 365 connector compares purchased and assigned seats after it verifies the Microsoft 365 inventory. The unassigned paid seats finding estimates monthly cost from your price book.",
      primary: {
        label: "Review unassigned paid seats",
        href: "/waste/unassigned-microsoft-365-licenses",
      },
      secondary: {
        label: "Verify a license removal",
        href: "/blog/verify-license-removal-after-offboarding",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "You do not need to remove a license from a deleted Microsoft 365 user. Deleting the account frees the license, and you can assign it to someone else while the user is still listed under Deleted users. You keep paying for the seat, though, until you reduce the license count on the subscription. Restoring the user within 30 days can bring back their previous license assignments, so check available seats before a restore and verify the assignments afterward.",
        ],
      },
      {
        type: "p",
        text: [
          'Microsoft says it plainly in its guide to deleting a user: after you delete the account, "you\'re still paying for the license", and it is not assigned to someone else automatically. See ',
          {
            text: "Microsoft's guide to deleting a user",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/add-users/delete-a-user?view=o365-worldwide",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "what-happens",
        text: "What happens to the license, mailbox and OneDrive",
      },
      {
        type: "table",
        caption: "What deleting a Microsoft 365 user does, by item",
        head: ["Item", "After you delete the user", "What to do"],
        rows: [
          [
            ["Assigned license"],
            ["Free to assign to another user"],
            ["Reassign it, or reduce the subscription"],
          ],
          [
            ["Your bill"],
            ["Unchanged. The seat is still in the subscription"],
            [
              "Remove the seat under Billing > Your products when your terms allow it",
            ],
          ],
          [
            ["User account"],
            ["Listed under Deleted users and restorable for 30 days"],
            [
              "Check seat availability before a restore and verify the assignment afterward",
            ],
          ],
          [
            ["Mailbox without a hold"],
            ["Recoverable for 30 days, then permanently removed"],
            ["Save or hand over the mail before you delete the account"],
          ],
          [
            ["Mailbox with a hold applied before deletion"],
            [
              "Becomes an inactive mailbox and stays while the hold or retention applies",
            ],
            ["Confirm the hold is applied before you delete the account"],
          ],
          [
            ["OneDrive"],
            [
              "Under standard cleanup, kept for the OneDrive retention period, 30 days by default, then moved to the site collection recycle bin for 93 days",
            ],
            ["Move the files you need within the retention period"],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Sources: ",
          {
            text: "restore a user",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/add-users/restore-user?view=o365-worldwide",
          },
          ", ",
          {
            text: "inactive mailboxes",
            href: "https://learn.microsoft.com/en-us/purview/inactive-mailboxes-in-office-365",
          },
          " and ",
          {
            text: "OneDrive retention and deletion",
            href: "https://learn.microsoft.com/en-us/sharepoint/retention-and-deletion",
          },
          ". Retention policies, retention labels and eDiscovery holds take precedence over the standard OneDrive deletion process.",
        ],
      },
      {
        type: "h2",
        id: "reclaim-the-seat",
        text: "Reclaim the seat in four steps",
      },
      {
        type: "steps",
        items: [
          {
            title: "Check that the seat is free.",
            body: [
              "In the Microsoft 365 admin center, open ",
              { strong: "Billing > Licenses" },
              " and compare assigned and total licenses for the product. Check the available count once the deletion has been processed.",
            ],
          },
          {
            title: "Decide whether the user might come back.",
            body: [
              "If a restore within 30 days is likely, keep a seat free for it.",
            ],
          },
          {
            title: "Reassign the seat if someone needs it.",
            body: ["Giving it to a new starter avoids buying another license."],
          },
          {
            title: "Reduce the subscription if nobody does.",
            body: [
              "Open ",
              { strong: "Billing > Your products" },
              " (",
              { strong: "Subscriptions" },
              " in the simplified view), select the subscription, select ",
              { strong: "Remove licenses" },
              ", enter the new total and save. This needs billing permissions, so it may be a different admin from the one who deleted the user.",
            ],
          },
        ],
      },
      {
        type: "h2",
        id: "when-you-can-reduce",
        text: "When you can lower the seat count",
      },
      {
        type: "p",
        text: [
          "The date depends on how you bought the subscription. Microsoft's guide to buying and removing licenses describes these cases:",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Microsoft Customer Agreement (MCA):" },
            " you can reduce the subscription within seven days of purchase or renewal. If you add licenses mid-term, you have seven days to reduce the number you just added. Recurring billing must be on. A reduction outside the window shows on the first invoice after the renewal date.",
          ],
          [
            { strong: "Microsoft Online Subscription Agreement (MOSA):" },
            " you can reduce the count, and the next invoice is prorated.",
          ],
          [
            { strong: "Reseller or Microsoft representative:" },
            " ask them to change the count.",
          ],
          [
            { strong: "Prepaid with a product key:" },
            " you cannot remove licenses. You renew with a key for fewer licenses.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "See ",
          {
            text: "Microsoft's guide to buying or removing licenses",
            href: "https://learn.microsoft.com/en-us/microsoft-365/commerce/licenses/buy-licenses?view=o365-worldwide",
          },
          ". If the window is closed, add the seat to your ",
          {
            text: "license review before renewal",
            href: "/blog/microsoft-365-license-review-before-renewal",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "list-deleted-users",
        text: "List deleted users that held a license",
      },
      {
        type: "p",
        text: [
          "A deleted account can still carry a record of its license assignments. This read-only script lists the assignments recorded on deleted users and the date 30 days after deletion. These are not seats in use: the licenses are already free. If a product is no longer in your tenant's list, the script shows its SKU ID.",
        ],
      },
      {
        type: "code",
        label:
          "Microsoft Graph PowerShell: deleted users and their recorded licenses",
        code: '# Read-only. Lists deleted users and the licenses recorded on their accounts.\nConnect-MgGraph -Scopes "User.Read.All","LicenseAssignment.Read.All" -NoWelcome\n\n$skuNames = @{}\nGet-MgSubscribedSku -All | ForEach-Object { $skuNames["$($_.SkuId)"] = $_.SkuPartNumber }\n\nGet-MgDirectoryDeletedItemAsUser -All -Property id,displayName,mail,deletedDateTime,assignedLicenses |\n  Where-Object { $_.AssignedLicenses.Count -gt 0 } |\n  Select-Object DisplayName, Mail, DeletedDateTime,\n    @{ n = \'RestorableUntil\'; e = { $_.DeletedDateTime.AddDays(30) } },\n    @{ n = \'RecordedLicenses\'; e = { ($_.AssignedLicenses | ForEach-Object { $id = "$($_.SkuId)"; if ($skuNames[$id]) { $skuNames[$id] } else { $id } }) -join \', \' } } |\n  Sort-Object RestorableUntil',
      },
      {
        type: "p",
        text: [
          "The script needs the Microsoft.Graph.Authentication and Microsoft.Graph.Identity.DirectoryManagement modules. Sign in with a work or school account that has a supported Entra role, such as Directory Readers. An administrator must consent to User.Read.All for Microsoft Graph PowerShell. Microsoft lists User.Read.All as the least privileged permission for ",
          {
            text: "reading deleted users",
            href: "https://learn.microsoft.com/en-us/graph/api/directory-deleteditems-list?view=graph-rest-1.0",
          },
          " and LicenseAssignment.Read.All for ",
          {
            text: "reading subscribed products",
            href: "https://learn.microsoft.com/en-us/graph/api/subscribedsku-list?view=graph-rest-1.0",
          },
          ". Allow a short delay: in our test, a user deleted moments earlier was missing from the first run and present in the next.",
        ],
      },
      {
        type: "h2",
        id: "restore",
        text: "What happens to the license when you restore the user",
      },
      {
        type: "p",
        text: [
          'Microsoft\'s pages differ here. The Microsoft Entra page says licenses assigned at the time of deletion are restored "even if there are none available", which can leave you using more licenses than you bought. The Microsoft 365 admin center page tells you to make sure enough licenses are available and to add a license after the restore. See ',
          {
            text: "the Entra page",
            href: "https://learn.microsoft.com/en-us/entra/fundamentals/users-restore",
          },
          " and ",
          {
            text: "the admin center page",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/add-users/restore-user?view=o365-worldwide",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "We tested this through Microsoft Graph on December 29, 2026, with one cloud-only user and one directly assigned free Power Automate license. The assigned count went from 5 to 4 after the deletion, while the user was still under Deleted users. It returned to 5 after the restore, and the license was back on the account. We did not test group-based licenses or a tenant with no free seats, so check the account's licenses after every restore.",
        ],
      },
      {
        type: "note",
        title: "Permanent deletion is not needed to free the seat.",
        text: [
          "The seat is free as soon as the deletion is processed. Once the account is permanently deleted, neither you nor Microsoft Support can restore it.",
        ],
      },
      {
        type: "h2",
        id: "before-you-delete",
        text: "Check these before you delete the account",
      },
      {
        type: "list",
        items: [
          [
            { strong: "Shared mailbox or forwarding." },
            " Microsoft says not to delete an account that was converted to a shared mailbox or that has email forwarding, because both still need the account. See ",
            {
              text: "when a shared mailbox needs a license",
              href: "/blog/shared-mailbox-license",
            },
            ".",
          ],
          [
            { strong: "Synced accounts." },
            " If the user comes from on-premises Active Directory, delete them there. Otherwise the next sync may bring the account back.",
          ],
          [
            { strong: "Retention." },
            " If you must keep the mailbox, apply a qualifying hold, or a retention policy set to retain Exchange mailbox content, and confirm it before you delete the account. A delete-only policy does not keep the mailbox.",
          ],
          [
            { strong: "Disabled is not deleted." },
            " Blocking sign-in leaves the license assigned. See ",
            {
              text: "how to remove licenses from disabled users",
              href: "/blog/remove-license-from-disabled-user",
            },
            ".",
          ],
        ],
      },
      {
        type: "h2",
        id: "with-licensemeter",
        text: "Find the leftover seats with LicenseMeter",
      },
      {
        type: "p",
        text: [
          "After a successful directory sync, the user list in LicenseMeter reflects the accounts still in Microsoft 365, so deleted users drop out. The ",
          {
            text: "unassigned paid seats",
            href: "/waste/unassigned-microsoft-365-licenses",
          },
          " finding shows unused paid capacity by product, priced per month from your price book. The ",
          {
            text: "disabled account still licensed",
            href: "/waste/disabled-accounts-still-licensed",
          },
          " finding flags disabled accounts that still hold eligible licenses. Both work without Entra ID P1. The Microsoft 365 connector is read-only, and reducing the subscription remains a step you take with Microsoft or your reseller.",
        ],
      },
      {
        type: "p",
        text: [
          "Both checks are in the Free plan. See ",
          { text: "pricing", href: "/pricing" },
          " or ",
          {
            text: "compare Microsoft 365 license management tools",
            href: "/compare/best-microsoft-365-license-management-tools",
          },
          ".",
        ],
      },
      { type: "h2", id: "faq", text: "Frequently asked questions" },
      {
        type: "list",
        items: [
          [
            {
              strong:
                "Does deleting a user free up their Microsoft 365 license?",
            },
            " Yes. The license can be assigned to another user while the deleted account is still restorable. It is not reassigned automatically.",
          ],
          [
            { strong: "Do I still pay for the license of a deleted user?" },
            " Yes, until the seat is removed from the subscription. Reassigning it does not lower the bill, but it can save you from buying another license. Deleting the account does not change the number of licenses you bought.",
          ],
          [
            { strong: "Do I have to wait 30 days to reuse the license?" },
            " No. The 30 days are the period in which you can restore the user, not a hold on the license.",
          ],
          [
            { strong: "Should I remove the license before I delete the user?" },
            " Not to free the seat, because the deletion does that. Settle the mailbox and OneDrive first, since both follow their own retention rules.",
          ],
          [
            { strong: "Does a restored user get the license back?" },
            " In our Microsoft Graph test, the directly assigned license came back. Microsoft Entra says prior licenses can return even when no seats are available. The Microsoft 365 admin center guide tells you to check seat availability and add a license after restoring the user if they need Microsoft 365. Verify the user's assignments after restoring them.",
          ],
        ],
      },
    ],
  },
  {
    slug: "find-underused-windows-365-cloud-pcs",
    title: "How to find and reclaim underused Windows 365 Cloud PCs",
    updatedOn: "2027-01-01",
    seoTitle: "Windows 365 license management: assign, check, reclaim",
    seoDescription:
      "Windows 365 license management: where to assign Enterprise licenses, how Flex capacity works, and how to find and reclaim underused Cloud PCs.",
    description:
      "Find underused Windows 365 Cloud PCs with the Intune utilization and recommendations reports, then reassign, resize or remove licenses after confirming what data to keep.",
    excerpt:
      "Use the Cloud PC utilization report in the Intune admin center to see how many hours each Cloud PC was connected, and the Cloud PC recommendations report to see which ones are underutilized. Then reassign the license, resize the Cloud PC or remove the license.",
    publishedOn: "2026-12-24",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "Check the license side of the same review",
      body: "LicenseMeter's read-only Microsoft 365 connector shows licensed accounts that are disabled or show little recent activity. Look those accounts up in the Intune reports to see whether they also own a Cloud PC.",
      primary: {
        label: "Review inactive licensed users",
        href: "/waste/inactive-licensed-users",
      },
      secondary: {
        label: "Find inactive users in Microsoft 365",
        href: "/blog/find-inactive-users-microsoft-365",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "To find underused Windows 365 Cloud PCs, open the Cloud PC utilization report in the Microsoft Intune admin center, which groups Cloud PCs by time connected (none, under 40 hours, 40 to 80 hours and over 80 hours), and the Cloud PC recommendations report, which marks a Cloud PC as Underutilized when it has less than 40 hours of active connected time over 28 days. Then reassign the license to someone who will use it, resize the Cloud PC, or remove the license, which normally starts a seven-day grace period before Windows 365 deletes the Cloud PC and its storage.",
        ],
      },
      {
        type: "p",
        text: [
          "Connection time is the signal here, not sign-in activity. An account can sign in to Microsoft 365 every day and never open its Cloud PC, and the other way round. The sections below cover where the reports are, how to read them, how to choose between the four actions and what removing a license does.",
        ],
      },
      {
        type: "h2",
        id: "license-management",
        text: "Windows 365 license management: where each task is done",
      },
      {
        type: "table",
        caption: "Windows 365 license tasks and where to do them",
        head: ["Task", "Where and how"],
        rows: [
          [
            ["Assign Enterprise licenses"],
            [
              "In the Microsoft 365 admin center, use Billing > Licenses to assign the license to a user or ",
              {
                text: "to a group",
                href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/manage-group-licenses?view=o365-worldwide",
              },
              ". ",
              {
                text: "Microsoft's Windows 365 page",
                href: "https://learn.microsoft.com/en-us/windows-365/enterprise/assign-licenses",
              },
              " still names the Microsoft Entra admin center for groups, but its steps link to the Microsoft 365 admin center. A user needs the license before they can use a Cloud PC.",
            ],
          ],
          [
            ["Flex licenses"],
            [
              "Flex licenses are bought for the tenant and are not assigned to users, so the Microsoft 365 admin center shows them as assigned to zero users. Access comes from the Microsoft Entra groups that you assign in provisioning policies. One Flex license in Dedicated mode gives up to three Cloud PCs, each for one user, with one concurrent session. In Shared mode it gives one Cloud PC. See ",
              {
                text: "Windows 365 Flex licenses",
                href: "https://learn.microsoft.com/en-us/windows-365/enterprise/windows-365-flex-license",
              },
              ".",
            ],
          ],
          [
            ["Check usage"],
            [
              "Use the License and utilization page (preview) under Monitor Cloud PCs in the Intune admin center. For Flex, the Connected Windows 365 Flex Cloud PCs report shows concurrent use. Both are in the ",
              {
                text: "Windows 365 operations guide",
                href: "https://learn.microsoft.com/en-us/windows-365/enterprise/windows-365-operations-guide",
              },
              ".",
            ],
          ],
          [
            ["Take a license back"],
            [
              "For Enterprise, review the utilization report and reclaim licenses for Cloud PCs that were never or rarely connected. Removing the license has effects on the Cloud PC, covered in the grace period section below. Flex has no user license to remove. To remove a user's access, remove them from the Microsoft Entra group in the provisioning policy. In Shared mode the user loses access, unless another assigned group still includes them. In Dedicated mode the Cloud PC enters a grace period, during which the user can still work on it. Neither change reduces the number of licenses you bought. If you remove the whole group assignment in Shared mode, ",
              {
                text: "its Cloud PCs are deprovisioned without a grace period",
                href: "https://learn.microsoft.com/en-us/windows-365/enterprise/create-provisioning-policy",
              },
              ".",
            ],
          ],
        ],
      },
      {
        type: "h2",
        id: "where-the-reports-are",
        text: "Where the reports are",
      },
      {
        type: "p",
        text: [
          "Use the Microsoft Intune admin center to review Windows 365 Enterprise and Flex utilization. The grace-period section below also covers Windows 365 Business.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Cloud PC utilization:" },
            " Devices > Cloud PC performance > Cloud PC utilization, or Reports > Cloud PC overview > Cloud PC utilization. For a single device, select it and then select Performance (preview).",
          ],
          [
            { strong: "Cloud PC recommendations:" },
            " Reports > Cloud PC Overview > Cloud PC recommendations.",
          ],
          [
            { strong: "License and utilization page (preview):" },
            " Devices > Manage Windows 365 Cloud PCs > Monitor Cloud PCs > License and utilization. The page shows assigned and available licenses by SKU, peak concurrent Cloud PC connections and total usage hours. The older reports remain available under Reports > Cloud PC overview.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Microsoft documents both reports in ",
          {
            text: "Cloud PC utilization report for Windows 365",
            href: "https://learn.microsoft.com/en-us/windows-365/enterprise/report-cloud-pc-utilization",
          },
          " and ",
          {
            text: "Cloud PC recommendations report for Windows 365",
            href: "https://learn.microsoft.com/en-us/windows-365/enterprise/report-cloud-pc-recommendations",
          },
          ". Microsoft's own cost guidance for Windows 365 is to review the utilization report and reclaim licenses for Cloud PCs that were never or rarely connected.",
        ],
      },
      {
        type: "h2",
        id: "read-the-buckets",
        text: "How to read the buckets and columns",
      },
      {
        type: "p",
        text: [
          "The utilization report aggregates tenant data for the timespan you choose, 28, 60 or 90 days, and shows how many Cloud PCs fall into each time connected bucket.",
        ],
      },
      {
        type: "table",
        caption: "Time connected buckets in the Cloud PC utilization report",
        head: ["Bucket", "Time connected", "How to treat it"],
        rows: [
          [
            ["None"],
            ["Zero hours"],
            [
              "First to review. Find out whether the Cloud PC was just created, or whether the person has left or never needed it.",
            ],
          ],
          [
            ["Low"],
            ["Less than 40 hours"],
            [
              "Review each one with its user. This is the range the recommendations report calls Underutilized when it covers 28 days.",
            ],
          ],
          [
            ["Average"],
            ["40 to 80 hours"],
            ["Check whether the size matches the workload."],
          ],
          [
            ["High"],
            ["More than 80 hours"],
            ["Check for performance constraints if users report problems."],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Below the histogram the report lists individual Cloud PCs with these columns: device name, user UPN, PC type, time connected (total hours over the last four weeks), date last connected (within the last 60 days), date created and device type. Device type is Enterprise, Windows 365 Flex dedicated or Windows 365 Flex shared. You can filter by PC type, time connected and date last connected.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Check the date created first." },
            " A Cloud PC created last week has had little time to be connected. Leave it out of the first list.",
          ],
          [
            { strong: "Read an empty last connected date carefully." },
            " The column covers the last 60 days, so an older connection does not show up there. Confirm with the user before you treat it as never used.",
          ],
          [
            { strong: "Pick a timespan that fits the work." },
            " A person who connects only at quarter end can look idle over 28 days. Use 90 days for seasonal roles.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "The recommendations report sorts Cloud PCs into four groups: Rightsized, Undersized, Oversized and Underutilized. Underutilized means Cloud PCs used rarely or not at all, with less than 40 hours of active connected time over a 28 day period. Oversized means the Cloud PC has more resources than the workload needs, and Microsoft says to resize it to a smaller SKU. Select a Cloud PC to see an explanation of its recommendation. Only Cloud PCs with some level of user utilization have CPU and RAM details.",
        ],
      },
      {
        type: "h2",
        id: "reassign-resize-flex-remove",
        text: "Decide: reassign, resize, move to Flex or remove",
      },
      {
        type: "p",
        text: [
          "For each Cloud PC on your shortlist, ask the user or their manager first, then choose one of four actions. Microsoft's documentation names each of them as a way to cut cost.",
        ],
      },
      {
        type: "table",
        caption: "Which action fits which finding",
        head: ["What you see", "Action", "Notes"],
        rows: [
          [
            ["Underutilized, and another person needs a Cloud PC"],
            [{ strong: "Reassign" }],
            [
              "Reuse the license once it becomes available. The next user gets their own Cloud PC. Plan for the original Cloud PC to be deprovisioned.",
            ],
          ],
          [
            ["Oversized"],
            [{ strong: "Resize" }],
            [
              "For Enterprise, use the Resize action to move to a supported smaller SKU while preserving user and disk data. For Flex Dedicated, resizing uses the provisioning policy and affects every Cloud PC in that assignment. Flex Shared Cloud PCs cannot be resized.",
            ],
          ],
          [
            ["Low hours, and the work is shift based or part time"],
            [{ strong: "Windows 365 Flex" }],
            [
              "Microsoft's operations guide suggests Windows 365 Flex licensing for shift workers or users who do not need a dedicated Cloud PC around the clock.",
            ],
          ],
          [
            ["None or very low, and nobody needs it"],
            [{ strong: "Remove the license" }],
            [
              "This starts the grace period described below. Confirm first that the person does not need the data.",
            ],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "A Cloud PC with an Undersized recommendation is the opposite problem. Microsoft says those are underpowered for the workload and users may have a poor experience. Investigate performance and consider a larger SKU.",
        ],
      },
      {
        type: "h2",
        id: "remove-the-license-safely",
        text: "What happens when you remove the license",
      },
      {
        type: "p",
        text: [
          "Removing the user's license or provisioning policy assignment can start a seven-day grace period. Common triggers for Enterprise Cloud PCs include:",
        ],
      },
      {
        type: "list",
        items: [
          ["The user is removed from the group the license is inherited from."],
          ["A directly assigned license is removed."],
          [
            "The user is removed from the group assigned to the provisioning policy.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "During the grace period the user can keep using the Cloud PC for seven days. When it expires, the user is logged off and loses access. After the grace period expires, Windows 365 deprovisions the Cloud PC and its storage completely. If the change was a mistake, restore the assignment before the grace period expires. Tell the user and confirm that any data they need is backed up before you remove the license.",
        ],
      },
      {
        type: "note",
        title: "Deprovision now is destructive.",
        text: [
          "For Windows 365 Enterprise, go to Devices > All Cloud PCs in Intune. Select In grace period in the Cloud PC's Status column, then select Deprovision now > Yes. This ends access and permanently deletes the operating system and data. Confirm the device and backup before proceeding.",
        ],
      },
      {
        type: "p",
        text: [
          "For Windows 365 Business, Microsoft documents Deprovision now in the Microsoft 365 admin center. See ",
          {
            text: "Assign or unassign a Windows 365 Business license",
            href: "https://learn.microsoft.com/en-us/windows-365/business/assign-unassign-license",
          },
          " for details.",
        ],
      },
      {
        type: "p",
        text: [
          "Microsoft documents the bulk action in ",
          {
            text: "Deprovision or end grace period for Cloud PCs",
            href: "https://learn.microsoft.com/en-us/windows-365/enterprise/end-grace-period",
          },
          ". Use it for Enterprise and Flex Dedicated Cloud PCs in grace period. Verify each device before confirming. Bulk deprovisioning deletes all data on the selected Cloud PCs and cannot be undone. The wizard also lists Reserve Cloud PCs, which have separate deprovisioning rules.",
        ],
      },
      {
        type: "h2",
        id: "graph-grace-period-check",
        text: "Optional: list Cloud PCs in grace period with Graph",
      },
      {
        type: "p",
        text: [
          "Microsoft documents a beta request that filters Cloud PCs by the inGracePeriod status. The read-only example uses the Microsoft Graph Authentication PowerShell module and CloudPC.Read.All. Your organization needs an active Windows 365 license. The example follows @odata.nextLink when Graph returns more pages. If the request fails, check the license, your role and permission consent.",
        ],
      },
      {
        type: "code",
        label:
          "Microsoft Graph PowerShell: read-only list of Cloud PCs in grace period",
        code: `# Read-only. Lists Cloud PCs whose status is inGracePeriod (Microsoft Graph beta).
Connect-MgGraph -Scopes "CloudPC.Read.All" -ContextScope Process -NoWelcome
$uri = "https://graph.microsoft.com/beta/deviceManagement/virtualEndpoint/cloudPCs?\`$filter=status%20eq%20%27inGracePeriod%27"
while ($uri) {
  $result = Invoke-MgGraphRequest -Method GET -Uri $uri -ErrorAction Stop
  foreach ($cloudPc in $result.value) {
    [pscustomobject]@{
      DisplayName       = $cloudPc.displayName
      UserPrincipalName = $cloudPc.userPrincipalName
      Status            = $cloudPc.status
    }
  }
  $uri = $result.'@odata.nextLink'
}`,
      },
      {
        type: "p",
        text: [
          "Microsoft shows the same filter in its ",
          {
            text: "guide to deprovisioning Cloud PCs in grace period with Graph Explorer",
            href: "https://learn.microsoft.com/en-us/troubleshoot/windows-365/how-to-deprovision-business-grace-with-graph-explorer",
          },
          ". There is also an endGracePeriod action in Graph (see ",
          {
            text: "cloudPC: endGracePeriod",
            href: "https://learn.microsoft.com/en-us/graph/api/cloudpc-endgraceperiod?view=graph-rest-beta",
          },
          "). It requires CloudPC.ReadWrite.All and immediately deprovisions the Cloud PC.",
        ],
      },
      {
        type: "h2",
        id: "licensemeter-part",
        text: "Where LicenseMeter fits, and where it does not",
      },
      {
        type: "p",
        text: [
          "The Intune reports are the source for Cloud PC usage. LicenseMeter does not read Cloud PC connection time, so it cannot tell you how many hours a Cloud PC was connected and it does not replace the reports above.",
        ],
      },
      {
        type: "p",
        text: [
          "It helps with the license side. LicenseMeter's Microsoft 365 connector is read-only and reads directory users, assigned licenses, purchased and assigned SKU counts and available sign-in activity. That shows licensed accounts that are disabled or show little recent activity. If an account has a Cloud PC, use the Cloud PC utilization report to check its connected time. See ",
          {
            text: "inactive licensed users",
            href: "/waste/inactive-licensed-users",
          },
          " for how those seats are detected, ",
          {
            text: "how to find inactive users in Microsoft 365",
            href: "/blog/find-inactive-users-microsoft-365",
          },
          " for the manual route, and ",
          {
            text: "how to prepare a license review before renewal",
            href: "/blog/microsoft-365-license-review-before-renewal",
          },
          " if a renewal date is driving the work. For Windows apps rather than Cloud PCs, see ",
          {
            text: "software metering in Microsoft Intune",
            href: "/blog/intune-software-metering",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "checklist",
        text: "A short checklist",
      },
      {
        type: "steps",
        items: [
          {
            title: "Open the utilization report",
            body: [
              "Choose a timespan that matches the work, and filter on the None and Low time connected buckets.",
            ],
          },
          {
            title: "Drop the recent ones",
            body: [
              "Check the date created and leave Cloud PCs that are only a few weeks old off the review list.",
            ],
          },
          {
            title: "Cross-check the recommendations report",
            body: [
              "Note which Cloud PCs are Underutilized and which are Oversized.",
            ],
          },
          {
            title: "Ask the user or manager",
            body: [
              "Confirm the Cloud PC is not needed for seasonal or shift work, and decide: reassign, resize, move to Flex or remove.",
            ],
          },
          {
            title: "Remove the license on purpose",
            body: [
              "Use the license or group change that matches how the license is assigned. Note the date, because the grace period lasts seven days.",
            ],
          },
          {
            title: "Leave Deprovision now alone",
            body: [
              "Let the grace period run unless you have confirmed the device, notified the user and backed up any data they need.",
            ],
          },
        ],
      },
      { type: "h2", id: "faq", text: "Frequently asked questions" },
      {
        type: "list",
        items: [
          [
            {
              strong: "How many hours counts as an underused Cloud PC?",
            },
            " The recommendations report marks a Cloud PC as Underutilized when it has less than 40 hours of active connected time over a 28 day period. The utilization report has a Low bucket for time under 40 hours and a separate None bucket for zero hours. Check the selected timespan when comparing the reports.",
          ],
          [
            {
              strong:
                "What happens to the data when I remove a Cloud PC license?",
            },
            " For Windows 365 Enterprise and Business, removing the license normally starts a seven-day grace period during which the user can keep using the Cloud PC. Windows 365 then deletes the Cloud PC and its storage. Back up any data the user needs before removing the license.",
          ],
          [
            {
              strong: "Can I undo Deprovision now?",
            },
            " No. Deprovision now permanently deletes the operating system and data. Bulk deprovisioning is also irreversible.",
          ],
          [
            {
              strong: "Does LicenseMeter show Cloud PC usage?",
            },
            " No. It does not read Cloud PC connection time. Use the Intune reports for that. LicenseMeter covers the license side, such as disabled or inactive accounts that still hold licenses.",
          ],
          [
            {
              strong:
                "Why do Windows 365 Flex licenses show zero assigned users?",
            },
            " Flex licenses are purchased for the tenant and are not assigned to individual users, so the Microsoft 365 admin center shows them as assigned to zero users. Users get access through the Microsoft Entra groups in a provisioning policy. Use the Windows 365 reports in the Intune admin center to see how the licenses are used.",
          ],
        ],
      },
      { type: "h2", id: "sources", text: "Sources" },
      {
        type: "p",
        text: [
          "The two license pages listed first, the operations guide, the provisioning policy page and the group licensing page were read on 2027-01-01. The other Microsoft pages were read on 2026-12-24. Microsoft can change them, so check the current version before you rely on a detail.",
        ],
      },
      {
        type: "list",
        items: [
          [
            {
              text: "Assign licenses for Windows 365",
              href: "https://learn.microsoft.com/en-us/windows-365/enterprise/assign-licenses",
            },
            " and ",
            {
              text: "Windows 365 Flex licenses",
              href: "https://learn.microsoft.com/en-us/windows-365/enterprise/windows-365-flex-license",
            },
            ": assignment methods, Flex licenses for the tenant, what one license provides. Read on 2027-01-01.",
          ],
          [
            {
              text: "Cloud PC utilization report for Windows 365",
              href: "https://learn.microsoft.com/en-us/windows-365/enterprise/report-cloud-pc-utilization",
            },
            ": report location, buckets, columns, filters and cost guidance.",
          ],
          [
            {
              text: "Cloud PC recommendations report for Windows 365",
              href: "https://learn.microsoft.com/en-us/windows-365/enterprise/report-cloud-pc-recommendations",
            },
            ": the four categories and the 40 hour, 28 day rule.",
          ],
          [
            {
              text: "Windows 365 operations guide",
              href: "https://learn.microsoft.com/en-us/windows-365/enterprise/windows-365-operations-guide",
            },
            ": capacity and cost optimization, Flex licensing and the monitoring pages.",
          ],
          [
            {
              text: "Cloud PC lifecycle in Windows 365",
              href: "https://learn.microsoft.com/en-us/windows-365/enterprise/lifecycle",
            },
            " and ",
            {
              text: "Deprovision or end grace period for Cloud PCs",
              href: "https://learn.microsoft.com/en-us/windows-365/enterprise/end-grace-period",
            },
            ": the seven-day grace period, deprovisioning and Deprovision now.",
          ],
          [
            {
              text: "Deprovision Cloud PCs in grace period with Graph Explorer",
              href: "https://learn.microsoft.com/en-us/troubleshoot/windows-365/how-to-deprovision-business-grace-with-graph-explorer",
            },
            " and ",
            {
              text: "cloudPC: endGracePeriod",
              href: "https://learn.microsoft.com/en-us/graph/api/cloudpc-endgraceperiod?view=graph-rest-beta",
            },
            ": the inGracePeriod filter and the permissions. See also ",
            {
              text: "Microsoft Graph Cloud PC API overview",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/cloudpc-api-overview?view=graph-rest-beta",
            },
            " for the licensing prerequisite.",
          ],
          [
            {
              text: "LicenseMeter documentation",
              href: "https://docs.licensemeter.com/llms-full.txt",
            },
            ": what the Microsoft 365 connector reads, read on 2026-12-24.",
          ],
        ],
      },
    ],
  },
  {
    slug: "powershell-license-audit-enough",
    title: "Is a PowerShell license audit enough, or do you need a tool?",
    seoTitle: "Is a PowerShell license audit enough? When a script stops",
    seoDescription:
      "A Graph PowerShell script gives you a license snapshot. See what it takes to add sign-in data, usage, history and costs.",
    description:
      "A Microsoft Graph PowerShell license audit is enough for a one-off snapshot. Learn where it stops, a checklist to decide, and how to make the script safer.",
    excerpt:
      "A Graph PowerShell script is enough for a one-off snapshot of who holds which license and how many seats are unassigned. Recurring audits also need scheduling, activity data, decision history and contract prices.",
    publishedOn: "2026-12-23",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "Compare a script audit with LicenseMeter",
      body: "LicenseMeter's read-only connector runs the license checks every night and keeps the findings between runs. See the side-by-side comparison with a manual PowerShell audit.",
      primary: {
        label: "Compare with a PowerShell audit",
        href: "/compare/powershell-audit",
      },
      secondary: {
        label: "Review inactive licensed users",
        href: "/waste/inactive-licensed-users",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "A Graph PowerShell script is enough for a one-off snapshot of who holds which Microsoft 365 license and how many seats are unassigned. Recurring audits also need scheduling, activity data, decision history and contract prices.",
        ],
      },
      {
        type: "p",
        text: [
          "Start with two Microsoft Graph PowerShell cmdlets, ",
          { strong: "Get-MgBetaUser" },
          " and ",
          { strong: "Get-MgBetaSubscribedSku" },
          ". Both use Microsoft Graph beta.",
        ],
      },
      {
        type: "h2",
        id: "what-a-script-covers-well",
        text: "What a script audit covers well",
      },
      {
        type: "p",
        text: [
          "The ",
          {
            text: "subscribedSku reference",
            href: "https://learn.microsoft.com/en-us/graph/api/resources/subscribedsku?view=graph-rest-beta",
          },
          " defines ConsumedUnits as the number of assigned licenses. PrepaidUnits.Enabled counts enabled units. Subtract ConsumedUnits from Enabled for a quick view of the enabled-seat balance. Check the SKU status and units in warning, suspended or locked-out states before treating that balance as available capacity. Use your subscription and billing records to distinguish paid seats from trials and free products.",
        ],
      },
      {
        type: "p",
        text: [
          "For this script, use the Microsoft.Graph.Authentication, Microsoft.Graph.Beta.Identity.DirectoryManagement and Microsoft.Graph.Beta.Users modules. The signed-in work account needs a role that can ",
          {
            text: "list subscribed SKUs",
            href: "https://learn.microsoft.com/en-us/graph/api/subscribedsku-list?view=graph-rest-beta",
          },
          ", such as Directory Readers. The delegated scopes are LicenseAssignment.Read.All for SKUs and User.Read.All for the selected user properties. The assignedLicenses/$count ne 0 filter uses eventual consistency, so recent assignment changes can take time to appear. The script follows all result pages and stores two local CSV files. Keep those exports in an approved location because they contain account names and license assignments.",
        ],
      },
      {
        type: "code",
        label:
          "Microsoft Graph PowerShell: read-only seat and license snapshot",
        code: `# Read-only tenant data snapshot. Run in PowerShell with the Graph modules listed above.
$tenantId = Read-Host "Microsoft Entra tenant ID"
Connect-MgGraph -TenantId $tenantId -Scopes "User.Read.All","LicenseAssignment.Read.All" -ContextScope Process -NoWelcome -ErrorAction Stop

$stamp = (Get-Date).ToUniversalTime().ToString("yyyyMMdd-HHmmss")
$skus = @(Get-MgBetaSubscribedSku -All -Property SkuId,SkuPartNumber,CapabilityStatus,PrepaidUnits,ConsumedUnits -ErrorAction Stop)
$skuNames = @{}
$seats = foreach ($sku in $skus) {
  $skuNames[[string]$sku.SkuId] = $sku.SkuPartNumber
  [pscustomobject]@{
    Sku                  = $sku.SkuPartNumber
    SkuId                = $sku.SkuId
    Status               = $sku.CapabilityStatus
    Enabled              = $sku.PrepaidUnits.Enabled
    Assigned             = $sku.ConsumedUnits
    EnabledMinusAssigned = $sku.PrepaidUnits.Enabled - $sku.ConsumedUnits
    Warning              = $sku.PrepaidUnits.Warning
    Suspended            = $sku.PrepaidUnits.Suspended
    LockedOut            = $sku.PrepaidUnits.LockedOut
  }
}

$userQuery = @{
  All              = $true
  Filter           = 'assignedLicenses/$count ne 0'
  ConsistencyLevel = 'eventual'
  CountVariable    = 'licensedCount'
  Property         = 'Id','DisplayName','UserPrincipalName','AccountEnabled','AssignedLicenses'
  ErrorAction      = 'Stop'
}
$users = @(Get-MgBetaUser @userQuery)
$assignments = foreach ($user in $users) {
  $licenses = foreach ($license in $user.AssignedLicenses) {
    $id = [string]$license.SkuId
    if ($skuNames.ContainsKey($id)) { $skuNames[$id] } else { $id }
  }
  [pscustomobject]@{
    UserId            = $user.Id
    UserPrincipalName = $user.UserPrincipalName
    DisplayName       = $user.DisplayName
    AccountEnabled    = $user.AccountEnabled
    Licenses          = $licenses -join " | "
  }
}

$seats | Export-Csv "seats-$stamp.csv" -NoTypeInformation -Encoding UTF8 -NoClobber -ErrorAction Stop
$assignments | Export-Csv "licensed-users-$stamp.csv" -NoTypeInformation -Encoding UTF8 -NoClobber -ErrorAction Stop
"Snapshot $stamp (UTC): $($users.Count) licensed users, $($skus.Count) SKUs."`,
      },
      {
        type: "p",
        text: [
          "For a one-off inventory you can run the script yourself with no separate audit subscription. For the sign-in side of the same check, see ",
          {
            text: "how to find inactive users in Microsoft 365",
            href: "/blog/find-inactive-users-microsoft-365",
          },
          ", and for the seat side, ",
          {
            text: "how to find unassigned Microsoft 365 licenses",
            href: "/blog/find-unassigned-microsoft-365-licenses",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "where-a-script-audit-stops",
        text: "Where a script audit stops",
      },
      {
        type: "p",
        text: [
          "The limits are not about PowerShell skill. They come from what the Microsoft data contains and from what a single run can remember.",
        ],
      },
      {
        type: "table",
        caption: "What the snapshot script does not give you",
        head: ["Need", "What the script has", "Where it stops"],
        rows: [
          [
            ["Last sign-in per user"],
            ["Nothing. The snapshot reads accounts and license assignments."],
            [
              "Microsoft says the signInActivity property needs a Microsoft Entra ID P1 or P2 license and the AuditLog.Read.All permission. Without that license, your script cannot rely on the property.",
            ],
          ],
          [
            ["Activity per workload"],
            ["Nothing. Usage reports are a separate source."],
            [
              "Microsoft says reports hide user names, group names and site names by default, and that a Global Administrator can show them if your privacy practices allow it. With names hidden you cannot match a report row to a licensed account.",
            ],
          ],
          [
            ["A trend"],
            ["One point in time, as of the run."],
            [
              "The CSV records what Graph returned during the run. Keep prior exports if you need to compare seat balances across quarters.",
            ],
          ],
          [
            ["Cost per seat"],
            ["SKU part numbers and GUIDs."],
            [
              "The subscribedSku resource lists SKU identifiers, unit counts and service plans. For costs, match each SKU to the per-seat price in your agreement.",
            ],
          ],
          [
            ["What you decided last time"],
            ["Nothing. Every run starts from the raw data."],
            [
              "Which accounts you reviewed, who owned them and why you kept a license lives in a spreadsheet or in someone's memory.",
            ],
          ],
          [
            ["One joined view"],
            ["Separate calls for seats, accounts and activity."],
            [
              "You write and maintain the join between them, and re-check it whenever an input changes.",
            ],
          ],
        ],
      },
      {
        type: "h2",
        id: "sign-in-activity-needs-entra-p1-or-p2",
        text: "Sign-in activity needs Entra ID P1 or P2",
      },
      {
        type: "p",
        text: [
          "Most inactivity audits depend on the last sign-in. In Microsoft's ",
          {
            text: "List users reference",
            href: "https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-beta",
          },
          ", the example that returns users with their last sign-in time notes that the signInActivity details require a Microsoft Entra ID P1 or P2 license and AuditLog.Read.All in addition to the user-read scope. Select signInActivity explicitly. Pages hold up to 500 users when you select or filter on it. If you also need a license filter, apply one of the conditions locally because Graph does not support combining a signInActivity filter with other property filters.",
        ],
      },
      {
        type: "p",
        text: [
          "Microsoft's ",
          {
            text: "signInActivity resource type",
            href: "https://learn.microsoft.com/en-us/graph/api/resources/signinactivity?view=graph-rest-beta",
          },
          " also separates two dates. lastSignInDateTime records the last interactive sign-in attempt, whether it succeeded or not, so Microsoft says it might not reflect actual use. lastSuccessfulSignInDateTime is the most recent successful interactive or non-interactive sign-in. Microsoft started collecting it on December 1, 2023, without backfilling earlier events. A blank date alone cannot establish that the account has never been used.",
        ],
      },
      {
        type: "h2",
        id: "usage-reports-hide-names",
        text: "Usage reports hide names until you enable them",
      },
      {
        type: "p",
        text: [
          "Microsoft 365 usage reports can supply workload activity. Microsoft's ",
          {
            text: "usage reports overview",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/activity-reports/activity-reports?view=o365-worldwide",
          },
          " says reports generally cover the last 7, 30, 90 and 180 days, depending on the report. They typically become available within 24 to 72 hours and can take several days. By default, all reports hide user information such as usernames, display names, groups and sites. A Global Administrator can show them under Settings, Org Settings, Reports, and Microsoft notes that showing identifiable user information is a logged event in the Microsoft Purview audit log.",
        ],
      },
      {
        type: "p",
        text: [
          "The same page defines the last activity date as the most recent date on which a user performed any intentional activity within the app, and says usage reports do not include perpetual license models. For a per-user join, use identifiable rows and check which workloads the report covers. The ",
          {
            text: "Microsoft 365 active user detail endpoint",
            href: "https://learn.microsoft.com/en-us/graph/api/reportroot-getoffice365activeuserdetail?view=graph-rest-beta",
          },
          " uses the separate Reports.Read.All permission. Workload dates tell you about activity in those services. Assess gaps before drawing a conclusion about the whole account.",
        ],
      },
      {
        type: "h2",
        id: "decide-script-or-tool",
        text: "A short checklist to decide",
      },
      {
        type: "p",
        text: [
          "Answer these about your own situation. Each yes moves you toward a tool.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Will you run this again?" },
            " If the audit repeats every month or quarter, set up a schedule, retain the results and compare them.",
          ],
          [
            { strong: "Do you need to know who is inactive?" },
            " Check whether you can read Entra sign-in activity and match identifiable workload reports to users. Record any gaps in coverage.",
          ],
          [
            { strong: "Will anyone ask what a finding costs?" },
            " The SKU inventory gives you seat counts. Use contract prices to estimate what those seats cost.",
          ],
          [
            { strong: "Do you need to show what you decided?" },
            " If a manager or auditor asks why an account kept its license, a CSV from last month does not say.",
          ],
          [
            { strong: "Does finance need the numbers?" },
            " A finance contact wants a stable export with owners and monthly amounts, not a console table.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "If most answers are no, keep the script. If several are yes, you are maintaining a small product, and the time goes into the join, the history and the pricing rather than into the audit itself. One more check is not about features: whether your policy allows a third-party app with tenant-wide read access. If it does not, a script you read and run yourself is the right choice, and the steps below are the ones to harden.",
        ],
      },
      {
        type: "h2",
        id: "make-a-script-audit-safer",
        text: "How to make a script audit safer",
      },
      {
        type: "steps",
        items: [
          {
            title: "Keep the permissions read-only",
            body: [
              "The snapshot script requests User.Read.All and LicenseAssignment.Read.All. Add AuditLog.Read.All if you need sign-in activity and your tenant has Entra ID P1 or P2. Keep any write commands in a separate, reviewed workflow. See ",
              {
                text: "what the LicenseAssignment.Read.All permission allows",
                href: "/blog/microsoft-graph-licenseassignment-read-all",
              },
              " for what each license-related read permission allows.",
            ],
          },
          {
            title: "Record the timestamp and the cutoff",
            body: [
              'Write the UTC time of the run into the file name, as the script does, and write down the rule you applied, for example "no successful sign-in in 90 days, measured on 2026-12-23". A number without its cutoff cannot be compared with the next run.',
            ],
          },
          {
            title: "Use the successful sign-in date",
            body: [
              "If you add signInActivity, read lastSuccessfulSignInDateTime rather than lastSignInDateTime, for the reason Microsoft gives in the resource reference. Treat an empty value as a question to answer, not as proof of inactivity.",
            ],
          },
          {
            title: "Keep the old files",
            body: [
              "Store each run's CSV files somewhere versioned. They are the only history a script audit has.",
            ],
          },
          {
            title: "Review before you remove anything",
            body: [
              "Confirm each candidate with its owner. Before any removal, check whether the license is assigned directly or inherited from a group. Microsoft exposes the assignment source through ",
              {
                text: "licenseAssignmentStates",
                href: "https://learn.microsoft.com/en-us/graph/api/resources/licenseassignmentstate?view=graph-rest-beta",
              },
              ". Keep removal a separate, reviewed step. The ",
              {
                text: "inactive licensed users finding",
                href: "/waste/inactive-licensed-users",
              },
              " describes what to check for each account.",
            ],
          },
        ],
      },
      {
        type: "h2",
        id: "what-licensemeter-does",
        text: "What LicenseMeter does instead",
      },
      {
        type: "p",
        text: [
          "LicenseMeter automates the same read-only checks. The Microsoft 365 connector uses read-only permissions to read directory users, assigned licenses, seat counts and any available sign-in, usage and Copilot data. Its permissions exclude mailbox, calendar, Teams message, OneDrive file and SharePoint document content.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Joined signals." },
            " One sync combines accounts, license assignments, sign-in activity where your tenant provides it, and usage reports. Where a signal is missing, such as sign-in data without Entra ID P1 or P2, or report names that are hidden, Settings > Detection capabilities shows it and detection falls back where supported.",
          ],
          [
            { strong: "Scheduled syncs." },
            " A sync runs daily at 03:00 UTC on the hosted service, and an Admin or Owner can use Sync now. The Free plan includes the nightly sync and a weekly email digest.",
          ],
          [
            { strong: "A findings workflow." },
            " An Admin can acknowledge a finding, assign an owner, add a due date and link a ticket. Finding statuses persist across syncs and can be reopened. The pricing page lists 12 months of waste history on Free and 24 months on Pro and MSP.",
          ],
          [
            { strong: "Cost figures and exports." },
            " Findings with a price carry estimated costs from the workspace price book. Enter your contract prices for a finance review. You can export a PDF waste report and a CSV of findings.",
          ],
          [
            { strong: "Generated PowerShell scripts." },
            " For the accounts you choose, LicenseMeter generates a remediation script. Downloading it does not run it: your admins review the target accounts and operations and run it themselves. The pricing page lists generated PowerShell scripts on every plan, including Free. On Pro and MSP an Owner can optionally connect one-click reclaim, a separate app that removes directly assigned licenses after approval. Undo is available for 14 days while reclaim is connected and a seat is available.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Some limits are worth stating. Connecting requires admin consent that grants tenant-wide read access to the listed data, so check your approval process first. If you cannot grant that, the documentation describes importing Microsoft CSV exports instead, which gives a one-off assessment from the uploaded files. The user export supplies assignments, and an optional usage export supplies available activity dates. Those files do not establish purchased seat totals. And the documentation is plain that a zero finding count is not proof that every possible source of waste was assessed. The side-by-side table is on the ",
          {
            text: "LicenseMeter vs a manual PowerShell audit page",
            href: "/compare/powershell-audit",
          },
          ", and the steps for the manual route are in ",
          {
            text: "how to find unused Microsoft 365 licenses",
            href: "/blog/find-unused-microsoft-365-licenses",
          },
          ". See ",
          { text: "the plans", href: "/pricing" },
          " for what each one includes.",
        ],
      },
      { type: "h2", id: "faq", text: "Frequently asked questions" },
      {
        type: "list",
        items: [
          [
            { strong: "Is a PowerShell license audit enough?" },
            " For a one-off snapshot of who holds which license and how many seats are unassigned, yes. Recurring audits also need scheduling, activity data, decision history and contract prices.",
          ],
          [
            { strong: "Can PowerShell show who has not signed in?" },
            " Yes, through the signInActivity property, but Microsoft says its details require a Microsoft Entra ID P1 or P2 license and the AuditLog.Read.All permission. Without that license, identifiable usage reports can show activity in covered workloads.",
          ],
          [
            { strong: "Why do my usage report rows show no names?" },
            " Microsoft hides usernames, display names, groups and sites in reports by default. A Global Administrator can show them under Settings, Org Settings, Reports, and Microsoft says that showing identifiable information is logged in the Microsoft Purview audit log.",
          ],
          [
            { strong: "Can Graph PowerShell tell me what a license costs?" },
            " No. The subscribedSku resource carries SKU identifiers, unit counts and service plans, not prices. Map the SKU part numbers to your own price list.",
          ],
          [
            { strong: "How do I find the unassigned seats?" },
            " Run Get-MgBetaSubscribedSku and subtract ConsumedUnits from PrepaidUnits.Enabled for each SKU. Check the other unit states and confirm which subscriptions are paid before using the result for a renewal.",
          ],
          [
            { strong: "Does a tool need write access to my tenant?" },
            " Not for the audit. LicenseMeter's Microsoft 365 connector is read-only and has no write permission. Removing a license is a separate step, by a script your admins run or, on Pro and MSP, by the optional one-click reclaim app.",
          ],
          [
            { strong: "Can I keep using my script next to a tool?" },
            " Yes. A script stays useful for spot checks. Treat its output as a snapshot and the tool's findings as the record.",
          ],
        ],
      },
      { type: "h2", id: "sources", text: "Sources" },
      {
        type: "p",
        text: [
          "All Microsoft pages were read on 2026-12-23. Microsoft can change them, so check the current version before you rely on a detail.",
        ],
      },
      {
        type: "list",
        items: [
          [
            {
              text: "View Microsoft 365 licenses and services with PowerShell",
              href: "https://learn.microsoft.com/en-us/microsoft-365/enterprise/view-licenses-and-services-with-microsoft-365-powershell?view=o365-worldwide",
            },
            " and ",
            {
              text: "View licensed and unlicensed Microsoft 365 users with PowerShell",
              href: "https://learn.microsoft.com/en-us/microsoft-365/enterprise/view-licensed-and-unlicensed-users-with-microsoft-365-powershell?view=o365-worldwide",
            },
            ": ConsumedUnits and the assignedLicenses filter.",
          ],
          [
            {
              text: "subscribedSku resource type",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/subscribedsku?view=graph-rest-beta",
            },
            ", ",
            {
              text: "licenseUnitsDetail resource type",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/licenseunitsdetail?view=graph-rest-beta",
            },
            ", and ",
            {
              text: "List subscribedSkus",
              href: "https://learn.microsoft.com/en-us/graph/api/subscribedsku-list?view=graph-rest-beta",
            },
            ": SKU fields, seat states, scopes and roles.",
          ],
          [
            {
              text: "Get-MgBetaUser",
              href: "https://learn.microsoft.com/en-us/powershell/module/microsoft.graph.beta.users/get-mgbetauser",
            },
            ", ",
            {
              text: "Get-MgBetaSubscribedSku",
              href: "https://learn.microsoft.com/en-us/powershell/module/microsoft.graph.beta.identity.directorymanagement/get-mgbetasubscribedsku",
            },
            ", and ",
            {
              text: "Connect-MgGraph",
              href: "https://learn.microsoft.com/en-us/powershell/module/microsoft.graph.authentication/connect-mggraph",
            },
            ": modules, authentication and command parameters.",
          ],
          [
            {
              text: "List users",
              href: "https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-beta",
            },
            " and ",
            {
              text: "signInActivity resource type",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/signinactivity?view=graph-rest-beta",
            },
            ": the Entra ID P1 or P2 and AuditLog.Read.All requirement, the 500 page size and the two sign-in dates.",
          ],
          [
            {
              text: "Microsoft 365 admin center usage reports overview",
              href: "https://learn.microsoft.com/en-us/microsoft-365/admin/activity-reports/activity-reports?view=o365-worldwide",
            },
            ": report periods, availability, concealed names, the audit log note and the last activity date.",
          ],
          [
            {
              text: "LicenseMeter documentation",
              href: "https://docs.licensemeter.com/llms-full.txt",
            },
            " and ",
            { text: "pricing", href: "/pricing" },
            ": connector scope, sync schedule, findings workflow, exports, generated scripts and plan availability, read on 2026-12-23.",
          ],
        ],
      },
    ],
  },
  {
    slug: "find-licensed-guest-users-microsoft-365",
    title: "How to find licensed guest users in Microsoft 365",
    seoTitle: "Find licensed guest users in Entra ID (Graph PowerShell)",
    seoDescription:
      "Read-only Graph PowerShell script that lists guest and external accounts holding paid Microsoft 365 licenses, with what it misses and a no-script option.",
    description:
      "Read-only Microsoft Graph PowerShell script to find guest users that hold paid Microsoft 365 licenses, with invitation state, group licensing and what the script misses.",
    excerpt:
      "To find guest users with a paid Microsoft 365 license, read every licensed account from Microsoft Graph and keep userType Guest, plus B2B accounts invited as Member. The script below does that read-only. Guests need no license for most collaboration, so each licensed guest is a decision: keep it on purpose or remove it.",
    publishedOn: "2026-12-22",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "Review licensed guest accounts",
      body: "LicenseMeter flags guest accounts that hold a paid license and prices each one, from directory data alone and without Entra ID P1.",
      primary: {
        label: "Review the licensed guest finding",
        href: "/waste/licensed-guest-accounts",
      },
      secondary: {
        label: "Find inactive licensed users",
        href: "/blog/find-inactive-users-microsoft-365",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "To find guest users who hold a paid Microsoft 365 license, read every licensed account from Microsoft Graph and keep the ones with ",
          { strong: "userType" },
          " Guest, plus B2B accounts that were invited as Member, found by #EXT# in the user principal name or by an invitation on record. The script below does that read-only with Get-MgUser and writes a CSV. Microsoft says guests do not require a license for most features of collaboration, so each licensed guest is a decision to make: keep the license on purpose, or remove it.",
        ],
      },
      {
        type: "h2",
        id: "graph-powershell-script",
        text: "Script: list licensed guest users with Microsoft Graph PowerShell",
      },
      {
        type: "p",
        text: [
          "Install the SDK once with ",
          { strong: "Install-Module Microsoft.Graph -Scope CurrentUser" },
          ", then run the script as a member account with a role that can read users, such as a Global Reader. Microsoft's ",
          {
            text: "List users reference",
            href: "https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-1.0",
          },
          " says guests cannot call that API. The two scopes are ",
          { strong: "User.Read.All" },
          " for the accounts and ",
          { strong: "LicenseAssignment.Read.All" },
          " for the SKU names. The filter ",
          { strong: "assignedLicenses/$count ne 0" },
          " is an advanced query, so the call sets ",
          { strong: "-ConsistencyLevel eventual" },
          " and a count variable, as Microsoft's ",
          {
            text: "advanced query guide",
            href: "https://learn.microsoft.com/en-us/graph/aad-advanced-queries",
          },
          " requires.",
        ],
      },
      {
        type: "code",
        label:
          "Microsoft Graph PowerShell: licensed guests and external members",
        code: "# Read-only. User.Read.All reads the accounts, LicenseAssignment.Read.All reads the SKU names.\nConnect-MgGraph -Scopes \"User.Read.All\",\"LicenseAssignment.Read.All\" -NoWelcome\n\n$skuNames = @{}\nGet-MgSubscribedSku -All | ForEach-Object { $skuNames[\"$($_.SkuId)\"] = $_.SkuPartNumber }\n\n$users = Get-MgUser -All -PageSize 999 -Filter 'assignedLicenses/$count ne 0' -ConsistencyLevel eventual -CountVariable licensedCount `\n  -Property Id,DisplayName,UserPrincipalName,Mail,UserType,AccountEnabled,CreatedDateTime,CreationType,ExternalUserState,AssignedLicenses,LicenseAssignmentStates\n\n$report = foreach ($u in $users) {\n  # userType Guest, plus B2B accounts invited as Member (#EXT# in the UPN, or an invitation on record)\n  $kind = if ($u.UserType -eq 'Guest') { 'Guest' }\n          elseif ($u.UserPrincipalName -like '*#EXT#*' -or $u.ExternalUserState -or $u.CreationType -eq 'Invitation') { 'ExternalMember' }\n  if ($kind) {\n    [pscustomobject]@{\n      UserPrincipalName = $u.UserPrincipalName\n      Mail              = $u.Mail\n      Kind              = $kind\n      Invitation        = $u.ExternalUserState\n      CreationType      = $u.CreationType\n      AccountEnabled    = $u.AccountEnabled\n      Created           = '{0:yyyy-MM-dd}' -f $u.CreatedDateTime\n      Licenses          = ($u.AssignedLicenses | ForEach-Object { $skuNames[\"$($_.SkuId)\"] }) -join '; '\n      ViaGroup          = [bool]($u.LicenseAssignmentStates | Where-Object { $_.AssignedByGroup })\n    }\n  }\n}\n\nif ($report) { $report | Sort-Object Created | Export-Csv .\\licensed-guests.csv -NoTypeInformation }\n\"$(@($report).Count) of $licensedCount licensed accounts are guests or external members.\"",
      },
      {
        type: "p",
        text: [
          { strong: "Invitation" },
          " is the ",
          { strong: "externalUserState" },
          ", which Microsoft documents as PendingAcceptance or Accepted for a guest invited with the invitation API, and empty for other users. ",
          { strong: "CreationType" },
          " is Invitation for an invited external account, SelfServiceSignUp for a guest who signed up through a user flow, and empty for a regular account, which makes it easy to spot an internal guest. ",
          { strong: "ViaGroup" },
          " reads ",
          { strong: "licenseAssignmentStates" },
          " and is true when at least one license comes from a group, because Microsoft says assignedLicenses does not tell direct and inherited licenses apart. The script lists every licensed guest, including ones that hold only a free license, so read the Licenses column before you count a cost.",
        ],
      },
      {
        type: "h2",
        id: "what-the-script-catches",
        text: "What the script catches and what it misses",
      },
      {
        type: "table",
        caption: "Coverage of the licensed guest script",
        head: ["Case", "What the script does", "What to do"],
        rows: [
          [
            ["Guest with a direct paid license"],
            ["Lists it as Guest with ViaGroup False"],
            [
              "Confirm with the person who invited them, then remove the license on the user.",
            ],
          ],
          [
            ["Guest licensed through a group"],
            [
              "Lists it with ViaGroup True when at least one license comes from a group",
            ],
            [
              "Change the group's membership rule or license. You cannot remove an inherited license on the user.",
            ],
          ],
          [
            ["Invitation never accepted"],
            ["Lists it with Invitation PendingAcceptance"],
            ["A strong candidate, since nobody has redeemed the invitation."],
          ],
          [
            ["Contractor with a company login, created with userType Guest"],
            ["Lists it as Guest with an empty CreationType"],
            [
              "Microsoft calls these internal guests. Decide against the contract, not against the label.",
            ],
          ],
          [
            ["B2B account invited as Member"],
            [
              "Lists it as ExternalMember, found by #EXT# in the user principal name, an invitation state or an Invitation creation type",
            ],
            [
              "Often deliberate in organizations with several tenants. Microsoft notes that member users might require more licenses.",
            ],
          ],
          [
            [
              "Internal user later invited to B2B, with userType Member and a normal user principal name",
            ],
            [
              "Lists it only if an invitation state or creation type is on record, otherwise misses it",
            ],
            [
              "Compare Member accounts that use an external email domain with your list of employees.",
            ],
          ],
          [
            ["Guest that holds only a free license"],
            ["Lists it, but cannot tell that the license is free"],
            ["Read the Licenses column. A free license costs nothing."],
          ],
          [
            ["Guest that really needs a paid workload"],
            ["Lists it. The script cannot judge need"],
            [
              "Ask the owner. Microsoft says guests do not need a license for most collaboration features, not all.",
            ],
          ],
          [
            ["Guest billing that is not a license"],
            ["Not caught. It is not a license assignment"],
            [
              "Microsoft Entra External ID bills guests by monthly active users. Check that against the Azure subscription linked to the tenant.",
            ],
          ],
          [
            ["Last sign-in of the guest"],
            ["Not in the script"],
            [
              "Add the AuditLog.Read.All scope and SignInActivity to -Property, and change -PageSize 999 to 500. It needs Entra ID P1 or P2, and Microsoft lowers the page size to 500.",
            ],
          ],
          [
            ["Several tenants (MSP)"],
            ["Reads one tenant per run"],
            [
              "Run it once per tenant with Connect-MgGraph -TenantId, or use a portfolio view.",
            ],
          ],
        ],
      },
      {
        type: "h2",
        id: "why-guests-hold-licenses",
        text: "Why a guest ends up with a license",
      },
      {
        type: "p",
        text: [
          "Microsoft's guidance is that a guest account is for external collaboration in Teams, SharePoint and shared files, and that guests need no license for most of it. A guest ends up licensed anyway in a few common ways:",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "A group rule matches external accounts." },
            " A group-based licensing rule that matches external accounts assigns the license to guests as well.",
          ],
          [
            { strong: "A manual assignment to unblock a project." },
            " Someone assigns a license to get a feature working and never removes it.",
          ],
          [
            { strong: "A contractor setup outlives the contract." },
            " Guests sit outside the joiner, mover and leaver process, so nobody offboards them when the engagement ends.",
          ],
        ],
      },
      {
        type: "h2",
        id: "review-before-removing",
        text: "Review each guest before you remove a license",
      },
      {
        type: "list",
        items: [
          ["Who invited the guest, and is the engagement still running?"],
          [
            "Is the license direct or from a group? A group license is changed at the group.",
          ],
          ["Is the invitation still pending, and how old is the account?"],
          [
            "Does the guest need a paid workload that Microsoft says needs a license, rather than plain collaboration?",
          ],
          [
            "When did the guest last sign in? Add SignInActivity if your tenant has Entra ID P1 or P2.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Removing a license is a separate write step. The Set-MgUserLicense steps in ",
          {
            text: "how to remove licenses from disabled Microsoft 365 users",
            href: "/blog/remove-license-from-disabled-user",
          },
          " apply to a guest in the same way, including the check for group-based licenses. If the guest also never signs in, ",
          {
            text: "how to find inactive users in Microsoft 365",
            href: "/blog/find-inactive-users-microsoft-365",
          },
          " covers the sign-in check.",
        ],
      },
      { type: "h2", id: "faq", text: "Frequently asked questions" },
      {
        type: "list",
        items: [
          [
            {
              strong:
                "How do I find licensed guest users in Entra ID that are costing money?",
            },
            " Read every licensed account with Get-MgUser and keep the ones with userType Guest. The script at the top of this guide does that with the User.Read.All and LicenseAssignment.Read.All scopes and the assignedLicenses/$count ne 0 filter, and writes the guest's license names, invitation state and whether a group assigned the license. A guest costs money when it holds a paid license, so check the Licenses column against your price list.",
          ],
          [
            { strong: "Do guest users need a Microsoft 365 license?" },
            " Not for most collaboration features. Microsoft says guests do not require a license for most features of collaboration, and that guest access in Teams needs no extra Microsoft 365 license. Some scenarios can still need one, so confirm with the owner before removing a license.",
          ],
          [
            { strong: "Why does a guest have a paid license?" },
            " Typically a group rule matched external accounts, someone assigned a license by hand to unblock a project, or a contractor account outlived the contract. The ViaGroup column is true when at least one license comes from a group, which points to the first cause. False means every license was assigned directly.",
          ],
          [
            {
              strong:
                "Does a guest that never accepted the invitation use a license seat?",
            },
            " Yes, if a license is assigned to the account. The seat counts as assigned until the license is removed, whether or not the invitation was redeemed. The Invitation column shows PendingAcceptance for these accounts.",
          ],
          [
            {
              strong:
                "Why does the script also list users with userType Member?",
            },
            " A B2B account can be invited as a Member instead of a Guest. Its user principal name contains #EXT#, or an invitation state or creation type is on record, so the script lists it as ExternalMember. Review these separately, because they are often deliberate.",
          ],
          [
            { strong: "Does the script change anything in my tenant?" },
            " No. It reads accounts and SKUs and writes a CSV on your machine. Removing a license is a separate step with a write permission.",
          ],
        ],
      },
      {
        type: "h2",
        id: "no-script-licensemeter-free",
        text: "No script: the same check with the LicenseMeter Free plan",
      },
      {
        type: "p",
        text: [
          "If you would rather not write, schedule and maintain this script, the LicenseMeter Free plan covers the userType Guest part of this check without one. Connect a Microsoft 365 tenant read-only with admin consent, and the nightly sync raises the ",
          {
            text: "Licensed guest account",
            href: "/waste/licensed-guest-accounts",
          },
          " finding for every enabled account with userType Guest that holds a paid license and is not under Excluded accounts, priced at the sum of the SKUs the guest carries from your editable price book. A guest that holds only free licenses is not flagged, and a disabled guest with a license appears under ",
          {
            text: "Disabled account still licensed",
            href: "/waste/disabled-accounts-still-licensed",
          },
          " instead, so no seat is counted twice. The finding uses directory data only, so it works without Entra ID P1 and is not affected by concealed report names.",
        ],
      },
      {
        type: "p",
        text: [
          "Free has no time limit, needs no card and has no seat or tenant limit. You can connect as many tenants as you like, and the portfolio view across client tenants is included, so an MSP can compare client tenants side by side without a paid plan. Free comes without support. Pro and MSP add email support, a signed DPA and optional one-click ",
          {
            text: "Reclaim",
            href: "https://docs.licensemeter.com/findings/reclaim/",
          },
          ". See ",
          { text: "the plans", href: "/pricing" },
          " and ",
          { text: "how MSPs use the portfolio", href: "/msp" },
          ".",
        ],
      },
      { type: "h2", id: "sources", text: "Sources" },
      {
        type: "p",
        text: [
          "All Microsoft pages were read on 2026-12-22. Microsoft can change them, so check the current version before you rely on a detail.",
        ],
      },
      {
        type: "list",
        items: [
          [
            {
              text: "List users",
              href: "https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-1.0",
            },
            ", ",
            {
              text: "user resource type",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/user?view=graph-rest-1.0",
            },
            " and ",
            {
              text: "Advanced query capabilities on Microsoft Entra objects",
              href: "https://learn.microsoft.com/en-us/graph/aad-advanced-queries",
            },
            ": User.Read.All, guests cannot call the API, the userType, assignedLicenses, licenseAssignmentStates, externalUserState and creationType properties, and the ConsistencyLevel and count requirements.",
          ],
          [
            {
              text: "Understand and manage the properties of B2B guest users",
              href: "https://learn.microsoft.com/en-us/entra/external-id/user-properties",
            },
            ": the #EXT# user principal name, userType Member and Guest, and invitation states.",
          ],
          [
            {
              text: "Overview of external collaboration options in Microsoft 365",
              href: "https://learn.microsoft.com/en-us/microsoft-365/enterprise/external-guest-access?view=o365-worldwide",
            },
            " and ",
            {
              text: "Guest access in Microsoft Teams",
              href: "https://learn.microsoft.com/en-us/microsoftteams/guest-access",
            },
            ": guests do not require a license for most collaboration features.",
          ],
          [
            {
              text: "Multitenant user management introduction",
              href: "https://learn.microsoft.com/en-us/entra/architecture/multi-tenant-user-management-introduction",
            },
            " and ",
            {
              text: "Microsoft Entra External ID pricing and billing overview",
              href: "https://learn.microsoft.com/en-us/entra/external-id/external-identities-pricing",
            },
            ": member users and licenses, and the monthly active user billing model for guests.",
          ],
          [
            {
              text: "LicenseMeter detection rules",
              href: "https://docs.licensemeter.com/findings/rules/",
            },
            ", the ",
            {
              text: "licensed guest accounts page",
              href: "/waste/licensed-guest-accounts",
            },
            " and ",
            { text: "pricing", href: "/pricing" },
            ": product behavior and plan availability, read on 2026-12-22.",
          ],
        ],
      },
    ],
  },
  {
    slug: "track-saas-renewal-dates",
    title: "How to track SaaS renewal dates and decide which seats to keep",
    description:
      "Build a SaaS renewal tracker, work back from the last day to change seats, gather usage data and apply a keep or cut rule to every seat.",
    excerpt:
      "To track SaaS renewal dates, keep one list with six fields per contract: vendor, renewal date, notice period, last day to change seats, annual value and owner. Work back from the last day to change seats, not the renewal date, then keep or cut each seat by a rule you wrote down before you looked at names.",
    publishedOn: "2026-12-18",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "Keep your renewal dates next to your findings",
      body: "Record each agreement with its notice period in LicenseMeter and review open findings against the decision deadline it displays. Reminders and the calendar file are part of Pro and MSP.",
      primary: {
        label: "Read how the renewal calendar works",
        href: "https://docs.licensemeter.com/renewals/",
      },
      secondary: {
        label: "Compare plans",
        href: "/pricing",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "Track SaaS renewals in one list with six fields per contract: vendor, renewal date, notice period, last day to change seats, annual value and owner. Work back from the last day to change seats, not from the renewal date, and decide each seat with a keep or cut rule that you wrote down before you looked at any names.",
        ],
      },
      {
        type: "p",
        text: [
          "This guide is for an IT admin who runs several SaaS contracts, Microsoft 365 among them. It is vendor-neutral on purpose. For the Microsoft-specific preparation, including Exchange retention and how Microsoft's own windows work, see ",
          {
            text: "how to prepare a Microsoft 365 license review before renewal",
            href: "/blog/microsoft-365-license-review-before-renewal",
          },
          ". To find the seats themselves across Microsoft 365 and connected tools, see ",
          {
            text: "how to review unused seats across Microsoft 365 and other SaaS",
            href: "/blog/review-unused-saas-seats-microsoft-365",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "the-steps",
        text: "The process at a glance",
      },
      {
        type: "steps",
        items: [
          {
            title: "Build the tracker.",
            body: [
              "One row per contract, with the six fields below, filled in from the agreement.",
            ],
          },
          {
            title: "Compute the last day to change seats.",
            body: [
              "Work from the notice period in the contract, not from the renewal date.",
            ],
          },
          {
            title: "Work back from that day.",
            body: [
              "Set dates for the data pull, the owner replies and the decision, each earlier than the deadline.",
            ],
          },
          {
            title: "Gather usage data for every seat.",
            body: [
              "Account status, last activity where it is available, and the seat owner's answer.",
            ],
          },
          {
            title: "Keep or cut each seat by rule.",
            body: [
              "Validate the business need before you cut, then record the decision.",
            ],
          },
        ],
      },
      {
        type: "h2",
        id: "tracker",
        text: "Build the renewal tracker",
      },
      {
        type: "p",
        text: [
          "A spreadsheet is enough. Pull the last 12 months of card statements, accounts-payable invoices, reseller schedules and single sign-on app lists so annual renewals do not stay hidden, then open each order form or agreement to fill in the row. What matters is that every contract has the same fields and that each one comes from the agreement itself, not from memory or from the invoice.",
        ],
      },
      {
        type: "table",
        caption: "Renewal tracker fields",
        head: ["Field", "What to record", "Why it matters"],
        rows: [
          [
            [{ strong: "Vendor" }],
            ["The vendor name and how you buy: direct, or through a reseller."],
            [
              "The channel decides who you have to contact to change the seat count.",
            ],
          ],
          [
            [{ strong: "Renewal date" }],
            ["The date the next term starts, taken from the agreement."],
            ["It is the date the new commitment begins, not your deadline."],
          ],
          [
            [{ strong: "Notice period" }],
            [
              "How far ahead of the renewal the vendor must hear from you, as the contract words it.",
            ],
            [
              "It sets how early you have to act. Copy the clause, including how notice must be given.",
            ],
          ],
          [
            [{ strong: "Last day to change seats" }],
            [
              "Renewal date minus the notice period, confirmed against the contract text.",
            ],
            ["This is the date you plan around and put in the calendar."],
          ],
          [
            [{ strong: "Annual value" }],
            [
              "What the contract costs per year, and the price per seat if the contract states it.",
            ],
            [
              "It turns a seat count into a saving and tells you which renewals deserve the most review time.",
            ],
          ],
          [
            [{ strong: "Owner" }],
            [
              "The person who owns the agreement and the person who owns the tool's day-to-day use.",
            ],
            [
              "Someone has to confirm business need before a seat is cut, and someone has to talk to the vendor.",
            ],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Add the paid seat count, the billing term (monthly, annual or multi-year) and whether the contract renews on its own to each row as well, so the later steps can compare paid capacity with the seats in use.",
        ],
      },
      {
        type: "h2",
        id: "tracker-in-licensemeter",
        text: "Where LicenseMeter fits",
      },
      {
        type: "p",
        text: [
          "In LicenseMeter, an Admin or Owner opens ",
          { strong: "Renewals" },
          " and adds the vendor, contract name, renewal date, cancellation notice period, annual value, an optional contract owner from the workspace members and notes, using the actual agreement as the source. Recording contract dates and decision deadlines on ",
          { strong: "Renewals" },
          " works on Free as well as Pro and MSP. If an agreement or day-to-day owner is not a workspace member, record their name in the notes field or in your own sheet. See the ",
          {
            text: "renewal calendar docs",
            href: "https://docs.licensemeter.com/renewals/",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "On Pro and MSP, the renewal savings plan sizes upcoming paid renewals that have seat data in LicenseMeter: Microsoft subscriptions with a renewal date, and tracked contracts linked to Microsoft subscriptions or to a connected vendor. Owners and Admins get a ",
          {
            text: "renewal reminder email",
            href: "https://docs.licensemeter.com/workspace/emails/#renewal-reminder",
          },
          " 90, 60 and 30 days before each paid annual or multi-year renewal in that plan, with the renewal's calendar file (.ics) attached; a monthly (NCE) Microsoft subscription gets the 30 day reminder only when an admin includes it, and trial-only subscriptions are left out. Each reminder covers one renewal and states when it renews, the last day to change the seat count, the paid, active and recommended seats, the seats to cut and the yearly savings when the seats have a price. Contracts for unconnected vendors still show their dates and decision deadlines on ",
          { strong: "Renewals" },
          " and ",
          { strong: "Overview" },
          ", without seat-sizing reminders. The pricing page lists the renewal savings plan with reminders and calendar export as not included on Free.",
        ],
      },
      {
        type: "note",
        title: "A renewal entry is a plan, not a request.",
        text: [
          "Saving or editing a renewal in LicenseMeter is a planning action. It does not submit cancellation, notify a vendor or modify the underlying contract. Confirm terms and deadlines with your agreement owner.",
        ],
      },
      {
        type: "h2",
        id: "work-back",
        text: "Work back from the last day to change seats",
      },
      {
        type: "p",
        text: [
          "The notice period determines how far ahead you need to act, so check the displayed decision deadline rather than assuming the renewal date is the last day you can reduce or cancel seats. Compute it yourself too: subtract the notice period from the renewal date, then check the clause for anything that changes the result, such as a required form of written notice.",
        ],
      },
      {
        type: "p",
        text: [
          "Then schedule backwards from that day. The example below uses a fictional contract that renews on 1 October with a 60 day notice period. The buffers are suggestions; adjust them to how long your owners take to answer.",
        ],
      },
      {
        type: "table",
        caption:
          "Example: a fictional contract renewing on 1 October, 60 day notice",
        head: ["Date", "What happens", "Basis"],
        rows: [
          [
            ["1 October"],
            ["The new term starts."],
            ["Renewal date from the contract."],
          ],
          [
            ["2 August"],
            ["Last day to change seats."],
            ["Renewal date minus the 60 day notice period."],
          ],
          [
            ["26 July"],
            [
              "Decision recorded and sent to the vendor or reseller in the form the notice clause requires.",
            ],
            [
              "One week of buffer to get written confirmation or an updated renewal quote before the deadline.",
            ],
          ],
          [
            ["19 July"],
            ["Owner replies on every seat you propose to cut are due."],
            ["One more week, so late answers can still be chased."],
          ],
          [
            ["5 July"],
            ["Usage data pulled and the first keep and cut list drafted."],
            ["Four weeks before the deadline."],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "One trap in the example: the reminder emails count back from the renewal date. For this contract the 60 day reminder arrives on 2 August, the deadline itself, and the 30 day reminder arrives on 1 September, after it. With a long notice period, the later reminders are not a safety net, so put your own dates in the calendar.",
        ],
      },
      {
        type: "h2",
        id: "microsoft-windows",
        text: "Microsoft subscriptions have their own windows",
      },
      {
        type: "p",
        text: [
          "If Microsoft 365 is one of your contracts, do not assume the notice-period maths applies. Microsoft says that if you have an MCA billing account type, you can only remove licenses from your subscription if it's within seven days of buying or renewing it, and only when recurring billing is turned on. It also says that if you bought your subscription through a Microsoft representative, you contact them directly to increase or reduce your license count, and that you can't reduce the number of licenses if all licenses are currently assigned to users. Unassign licenses first, then remove them from the subscription. If the subscription was bought through a reseller, the purchase channel shows Reseller and the Buy licenses and Remove licenses buttons are not available in the admin center. If the window is closed, the subscription details page lists the date when your plan changes take effect. The source is Microsoft's ",
          {
            text: "guide to buying or removing licenses",
            href: "https://learn.microsoft.com/en-us/microsoft-365/commerce/licenses/buy-licenses?view=o365-worldwide",
          },
          ". Put the date from the subscription details page in the tracker, and read the Microsoft-specific steps in the ",
          {
            text: "Microsoft 365 review before renewal",
            href: "/blog/microsoft-365-license-review-before-renewal",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "For any other vendor, this guide states no cancellation or notice rule. Read the agreement, and ask the vendor or reseller where it is unclear.",
        ],
      },
      {
        type: "h2",
        id: "usage-data",
        text: "Gather usage data for every seat",
      },
      {
        type: "p",
        text: [
          "Collect the evidence once, early, and put it next to each seat. For each contract you need:",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Paid, assigned and active seat counts." },
            " Purchased capacity that exceeds assignments is the first thing to check against planned onboarding and your contract's reduction dates.",
          ],
          [
            { strong: "Account status." },
            " Seats held by someone who is disabled or gone, and seats that match no account in your directory.",
          ],
          [
            { strong: "Last activity, where it exists." },
            " Use an activity date when the provider's data includes one. When it does not, the seat owner's answer is your evidence.",
          ],
          [
            { strong: "The seat owner's answer." },
            " Whether the person still needs the tool, and how often they use it.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "LicenseMeter brings Microsoft 365 license findings and SaaS seats into one workspace, so you can identify accounts that still hold licenses and investigate inactivity before a renewal. ",
          "To pull the Microsoft 365 side together, see ",
          {
            text: "how to find unused Microsoft 365 licenses",
            href: "/blog/find-unused-microsoft-365-licenses",
          },
          ". For connected SaaS seats, see ",
          {
            text: "how to review unused seats across Microsoft 365 and other SaaS",
            href: "/blog/review-unused-saas-seats-microsoft-365",
          },
          ".",
        ],
      },
      {
        type: "note",
        title: "Activity is not the same as need.",
        text: [
          "A last-activity date shows that an account was used, not why it matters or how often it should be. Someone who signs in twice a year to approve something may still need the seat. That is why the next step involves the owner.",
        ],
      },
      {
        type: "h2",
        id: "keep-or-cut",
        text: "Decide which seats to keep",
      },
      {
        type: "p",
        text: [
          "Write the rule before you open the list, so the decision is about the rule and not about individual people. The table below is a starting point. The thresholds are yours to set, and the default for a silent owner should be agreed with the agreement owner in advance.",
        ],
      },
      {
        type: "table",
        caption: "A keep or cut rule for each seat",
        head: ["Situation", "Evidence", "Default decision"],
        rows: [
          [
            ["Account is disabled or the person has left"],
            ["Account status from your directory or the provider."],
            [
              "Cut, once you have checked what the seat's removal affects and what data it holds.",
            ],
          ],
          [
            ["Seat matches no directory account"],
            ["No match between the seat and a person you can identify."],
            ["Find the owner by the reply date. If nobody claims it, cut it."],
          ],
          [
            ["Account is active but shows no recent activity"],
            [
              "Last activity older than your threshold, for example a period you set per tool.",
            ],
            [
              "Ask the seat owner. Cut only with a written answer that the seat is not needed.",
            ],
          ],
          [["Recent activity"], ["Activity inside your threshold."], ["Keep."]],
          [
            ["Paid seats that nobody holds"],
            ["Purchased capacity exceeds assignments."],
            [
              "Cut to the number of seats you have a named onboarding plan for.",
            ],
          ],
        ],
      },
      {
        type: "p",
        text: [
          { strong: "Validate the business need before you cut." },
          " Check whether the person is on leave, is seasonal, is a contractor or covers an approval or audit role, and whether the activity window you used is shorter than the real use cycle. Where someone still needs occasional access to view or approve, check whether the tool offers a free viewer role or a lower paid tier before renewing a full paid seat. If you cannot reach the owner by the reply date, the default you agreed in advance decides. Write down which default you used.",
        ],
      },
      {
        type: "p",
        text: [
          "Then do the arithmetic per contract: seats to keep are the validated active seats plus any headroom you can name, and seats to cut are the paid seats minus that number. Multiply the seats to cut by the price per seat to see the yearly figure. Treat it as an estimate. Check the contract for minimum quantities or discounts that depend on volume before you count it as a saving. For the removal checks themselves, see the ",
          {
            text: "license audit reclamation checklist",
            href: "/blog/license-audit-reclamation-checklist",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "record-decision",
        text: "Record the decision",
      },
      {
        type: "p",
        text: [
          "Add the outcome to the tracker row the day you decide, while the reasons are fresh. Record:",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "The numbers." },
            " Paid seats before, seats renewed, seats cut, and the yearly value of the change.",
          ],
          [
            { strong: "The reasons." },
            " Why the seats you kept were kept, and which default applied to the silent ones.",
          ],
          [
            { strong: "The dates." },
            " When you decided, when the vendor or reseller was told and by whom, and whether the last day to change seats was met.",
          ],
          [
            { strong: "The approver and the next review date." },
            " Put the next review in the calendar when you close the row, not when the next reminder arrives.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Take the procurement decision through the vendor or reseller. LicenseMeter's renewal entry records your plan, and after the change a later sync can confirm whether an issue has been resolved.",
        ],
      },
      {
        type: "h2",
        id: "faq",
        text: "Frequently asked questions",
      },
      {
        type: "list",
        items: [
          [
            {
              strong:
                "Which date goes in the calendar, the renewal date or a deadline?",
            },
            " The last day to change seats. The renewal date is when the new term starts, and the notice period determines how far ahead you need to act.",
          ],
          [
            {
              strong: "Does saving a renewal in LicenseMeter cancel anything?",
            },
            " No. It is a planning action. It does not submit cancellation, notify a vendor or modify the underlying contract.",
          ],
          [
            {
              strong: "Do the reminder emails need a paid plan?",
            },
            " Yes. Recording contracts and decision deadlines on Renewals works on Free, while the renewal savings plan, its reminder emails and the calendar (.ics) export are part of Pro and MSP.",
          ],
          [
            {
              strong: "Is a last-activity date enough to cut a seat?",
            },
            " No. It shows account activity, not need. Confirm with the seat owner first.",
          ],
          [
            {
              strong:
                "Can I reduce a Microsoft 365 subscription whenever I want?",
            },
            " Not necessarily. With an MCA billing account type Microsoft says you can only remove licenses within seven days of buying or renewing, and you can't reduce the number of licenses if all licenses are currently assigned to users.",
          ],
        ],
      },
    ],
  },
  {
    slug: "review-unused-saas-seats-microsoft-365",
    title: "How to review unused seats across Microsoft 365 and other SaaS",
    description:
      "Review Microsoft 365, Slack, Zoom, Atlassian, Salesforce and Adobe seats using directory matches and available activity data.",
    excerpt:
      "Start with a live Microsoft 365 connection, then add Slack, Zoom, Atlassian, Salesforce or Adobe. Review Microsoft 365 assignments alongside connected seats flagged by directory matches or available activity dates.",
    publishedOn: "2026-12-12",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "Review Microsoft 365 and connected SaaS seats",
      body: "LicenseMeter reads seat data from the connected providers and matches it against Microsoft Entra ID. Connect Microsoft 365 first, add the other providers, then set your contract prices.",
      primary: {
        label: "See the Adobe connector",
        href: "/connectors/adobe",
      },
      secondary: {
        label: "Read the connector docs",
        href: "https://docs.licensemeter.com/connectors/",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "Use LicenseMeter to review Microsoft 365 licenses and connected SaaS seats in the same workspace. For Microsoft 365, compare purchased seats with assignments and check licensed users for disabled accounts or stale activity. For the other providers, LicenseMeter checks for seats assigned to disabled or unmatched Entra accounts and flags inactivity where an activity date is available.",
        ],
      },
      {
        type: "p",
        text: [
          "This guide is for an admin who runs Microsoft 365 plus tools such as Slack, Zoom, Atlassian, Salesforce and Adobe. It covers what each connector reads, what it cannot see, how to read the findings and what to check before you reclaim a seat. For the Microsoft-only version of this review, see ",
          {
            text: "how to find unused Microsoft 365 licenses",
            href: "/blog/find-unused-microsoft-365-licenses",
          },
          ". For the Adobe side in detail, see ",
          {
            text: "how to audit Adobe and Microsoft licenses in the same review",
            href: "/blog/audit-adobe-and-microsoft-licenses",
          },
          ". To plan the seat decisions around contract dates and notice periods, see ",
          {
            text: "how to track SaaS renewal dates and decide which seats to keep",
            href: "/blog/track-saas-renewal-dates",
          },
          ". For AI tools, see ",
          {
            text: "how to track ChatGPT and Claude seats and API spend",
            href: "/blog/track-chatgpt-claude-seats-api-spend",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "the-steps",
        text: "The review at a glance",
      },
      {
        type: "steps",
        items: [
          {
            title: "Connect Microsoft 365 first.",
            body: [
              "The other provider connectors need a live Microsoft 365 connection, because directory matching uses the connected Microsoft directory.",
            ],
          },
          {
            title: "Connect each provider read-only.",
            body: [
              "Create the credential the connector docs describe, paste it into the connector and let LicenseMeter validate it.",
            ],
          },
          {
            title: "Set your contract prices.",
            body: [
              "Enter what you actually pay for each seat-based product so the findings carry your numbers.",
            ],
          },
          {
            title: "Read the findings per provider.",
            body: [
              "Disabled in Entra, no Entra match and inactive are three different questions with different evidence.",
            ],
          },
          {
            title: "Verify before you reclaim.",
            body: [
              "Confirm each seat with its owner, then remove the assignment or deactivate the account as appropriate.",
            ],
          },
        ],
      },
      {
        type: "h2",
        id: "prerequisite",
        text: "Connect Microsoft 365 first",
      },
      {
        type: "p",
        text: [
          "A live Microsoft 365 connection is a prerequisite for the additional provider connectors. CSV-only assessments and instant scans do not unlock them. In Connectors > Microsoft 365, use managed consent or your own app registration if available. Check the first sync before connecting the other providers. See the ",
          {
            text: "Microsoft 365 connector setup",
            href: "https://docs.licensemeter.com/connectors/microsoft/",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "Use an Admin or Owner role in LicenseMeter and enter credentials only in the connector's secure fields. A provider may grant a credential broader authority than LicenseMeter uses. The application performs read operations, but the credential itself must still be protected.",
        ],
      },
      {
        type: "h2",
        id: "what-each-connector-reads",
        text: "What each connector reads",
      },
      {
        type: "p",
        text: [
          "The connectors below read seat data. Follow the setup guide for each provider when creating credentials.",
        ],
      },
      {
        type: "table",
        caption: "Provider connectors at a glance",
        head: ["Provider", "Access you create", "Activity and coverage"],
        rows: [
          [
            [
              {
                text: "Slack",
                href: "https://docs.licensemeter.com/connectors/slack/",
              },
            ],
            [
              "An internal Slack app with the admin, users:read and users:read.email user token scopes, installed by a workspace owner or admin. You paste the User OAuth Token.",
            ],
            [
              "Latest sign-in comes from Slack access logs, which Slack makes available on paid plans. Messages, channels and files are outside the connector.",
            ],
          ],
          [
            [
              {
                text: "Zoom",
                href: "https://docs.licensemeter.com/connectors/zoom/",
              },
            ],
            [
              "A Server-to-Server OAuth app with the user:read:list_users:admin scope, created by a Zoom account admin.",
            ],
            [
              "The single-user scope user:read:user:admin does not authorize an organization-wide sync. Sign-in is used where Zoom reports it. Meetings, recordings and chat are outside the connector.",
            ],
          ],
          [
            [
              {
                text: "Atlassian",
                href: "https://docs.licensemeter.com/connectors/atlassian/",
              },
            ],
            [
              "An organization API key created by an organization admin, plus the organization ID. For a scoped key, grant read:accounts:admin.",
            ],
            [
              "Coverage is limited to managed accounts. The connector uses the latest activity Atlassian reports across their products. Issues and pages are outside the connector.",
            ],
          ],
          [
            [
              {
                text: "Salesforce",
                href: "https://docs.licensemeter.com/connectors/salesforce/",
              },
            ],
            [
              "A Connected App with the Client Credentials Flow and the api OAuth scope, run as a dedicated integration user with API Enabled and View All Users.",
            ],
            [
              "The connector lists active standard users. CRM records are outside its scope.",
            ],
          ],
          [
            [
              {
                text: "Adobe",
                href: "https://docs.licensemeter.com/connectors/adobe/",
              },
            ],
            [
              "A User Management API project with OAuth Server-to-Server credentials, created by an Adobe System Administrator.",
            ],
            [
              "The connector reads product-profile entitlements and has no Creative Cloud activity signal. Files and libraries are outside its scope.",
            ],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "LicenseMeter tests the credential before saving the connection and encrypts the stored secret.",
        ],
      },
      {
        type: "h2",
        id: "slack",
        text: "Slack: paid members and latest sign-in",
      },
      {
        type: "p",
        text: [
          "The ",
          {
            text: "Slack connector",
            href: "https://docs.licensemeter.com/connectors/slack/",
          },
          " matches paid Slack members to Microsoft Entra ID by email. It reads workspace members with active billing and excludes deleted users, bots, app users and accounts without an email address. Latest sign-in comes from up to 100 pages of Slack access logs, which Slack makes available on paid plans.",
        ],
      },
      {
        type: "p",
        text: [
          "Seat checks still run when Slack reports that access logs require a paid plan. Disabled-account and unmatched-seat checks still apply to the billable members the connector returns.",
        ],
      },
      {
        type: "h2",
        id: "zoom",
        text: "Zoom: use the list-users scope",
      },
      {
        type: "p",
        text: [
          "The ",
          {
            text: "Zoom connector",
            href: "https://docs.licensemeter.com/connectors/zoom/",
          },
          " lists licensed users with email, name, status, plan type and last sign-in where Zoom reports it. It needs the user:read:list_users:admin scope. The similarly named user:read:user:admin reads one user at a time and will not authorize the sync, so a connection set up with it will not return your member list.",
        ],
      },
      {
        type: "h2",
        id: "atlassian",
        text: "Atlassian: managed accounts and product activity",
      },
      {
        type: "p",
        text: [
          "The ",
          {
            text: "Atlassian connector",
            href: "https://docs.licensemeter.com/connectors/atlassian/",
          },
          " reads managed users and their Jira and Confluence access through the organization admin API. Atlassian requires organizations to verify the email domain and claim an account for it to be managed. Check access for external or unclaimed accounts separately.",
        ],
      },
      {
        type: "p",
        text: [
          "The inactivity date is the latest reported activity across the user's products. To review a Jira seat for someone active only in Confluence, check the Jira activity separately.",
        ],
      },
      {
        type: "h2",
        id: "salesforce",
        text: "Salesforce: api scope and a read-only user",
      },
      {
        type: "p",
        text: [
          "The ",
          {
            text: "Salesforce connector",
            href: "https://docs.licensemeter.com/connectors/salesforce/",
          },
          " reads active standard users, their license type and last login. Grant Manage user data via APIs (api). LicenseMeter tests the user query during setup, so a rejected query prevents the connection from being saved.",
        ],
      },
      {
        type: "p",
        text: [
          "Set the Client Credentials Flow execution user to a dedicated integration user with API Enabled and View All Users. User sharing can limit which users the query returns. The api scope covers more than this query, so give the execution user only the permissions it needs. If your org has restricted creation of Connected Apps, check Salesforce's current client credentials setup options.",
        ],
      },
      {
        type: "h2",
        id: "adobe",
        text: "Adobe: product-profile entitlements",
      },
      {
        type: "p",
        text: [
          "The ",
          {
            text: "Adobe connector",
            href: "https://docs.licensemeter.com/connectors/adobe/",
          },
          " reads the user list and product profile entitlements. It cannot infer Creative Cloud inactivity, so Adobe appears only in the disabled-in-Entra and no-Entra-match findings. The ",
          {
            text: "Adobe and Microsoft audit guide",
            href: "/blog/audit-adobe-and-microsoft-licenses",
          },
          " covers the checks to run before you remove an assignment.",
        ],
      },
      {
        type: "h2",
        id: "set-prices",
        text: "Set contract prices",
      },
      {
        type: "p",
        text: [
          "After each connection, check the refresh timestamp and set your contract prices for the seat-based products in the ",
          {
            text: "price book",
            href: "https://docs.licensemeter.com/licenses-and-prices/",
          },
          ". Enter the monthly equivalent per seat in the workspace currency. Check price coverage before relying on the totals, since missing prices can understate estimated waste.",
        ],
      },
      {
        type: "h2",
        id: "finding-categories",
        text: "What the findings mean",
      },
      {
        type: "p",
        text: [
          "The ",
          {
            text: "detection rules",
            href: "https://docs.licensemeter.com/findings/rules/",
          },
          " list these three findings for connected apps. Use the evidence in each finding to decide what to verify.",
        ],
      },
      {
        type: "table",
        caption: "Connected provider findings",
        head: ["Finding", "What it signals", "What to investigate"],
        rows: [
          [
            [{ strong: "Connected app seat, user disabled in Entra" }],
            [
              "Another provider still lists a seat for a matched disabled directory user.",
            ],
            ["Check your offboarding process and any retention requirements."],
          ],
          [
            [{ strong: "Connected app seat without Entra account" }],
            ["A provider member does not match the directory."],
            [
              "Validate email differences and legitimate external access, such as an external collaborator.",
            ],
          ],
          [
            [{ strong: "Connected app seat inactive" }],
            [
              "The provider supplied an activity date outside the selected window.",
            ],
            ["Verify the person's current need before changing the seat."],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Adobe has its own two findings, Adobe seat with the user disabled in Entra and Adobe seat without an Entra account, because it has no activity date to compare. For Slack, Zoom, Atlassian and Salesforce, an inactivity finding requires a reported activity date older than the configured inactivity window. Review seats with missing dates separately.",
        ],
      },
      {
        type: "h2",
        id: "coverage",
        text: "Coverage affects conclusions",
      },
      {
        type: "list",
        items: [
          [
            { strong: "Check the directory match." },
            " A person with no Entra match may be an external collaborator or use a different email address. Investigate before treating them as departed.",
          ],
          [
            { strong: "Check the sync coverage." },
            " Check for missing accounts or activity dates before interpreting a zero finding count.",
          ],
          [
            { strong: "Sign-in data depends on the provider." },
            " It varies with provider capability and the permissions you granted, so check the page for each provider before you compare results across tools.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Use the finding details together with Settings > Detection capabilities, and see ",
          {
            text: "report privacy",
            href: "https://docs.licensemeter.com/troubleshooting/report-privacy/",
          },
          " for how concealed names affect the analysis.",
        ],
      },
      {
        type: "h2",
        id: "verify-before-reclaiming",
        text: "Verify before you reclaim",
      },
      {
        type: "steps",
        items: [
          {
            title: "Open the finding and note the evidence.",
            body: [
              "Record which signal raised it: a disabled Entra account, no match, or an activity date.",
            ],
          },
          {
            title: "Confirm with the seat owner or manager.",
            body: [
              "Ask whether the person still needs the seat. For an unmatched member, check aliases and external collaborators first.",
            ],
          },
          {
            title: "Remove the assignment in the provider.",
            body: [
              "For these connected SaaS tools, use the provider's admin console to remove access. In Slack, deactivate the member after approval. Check retention requirements and whether your contract lets you reduce billed seats now or at renewal.",
            ],
          },
          {
            title: "Check the next sync.",
            body: [
              "After the next sync, confirm the assignment is gone and the finding is resolved. See the ",
              {
                text: "remediation workflow",
                href: "https://docs.licensemeter.com/findings/workflow/",
              },
              ".",
            ],
          },
        ],
      },
      {
        type: "h2",
        id: "faq",
        text: "Frequently asked questions",
      },
      {
        type: "list",
        items: [
          [
            {
              strong:
                "Do I need Microsoft 365 connected to review Slack, Zoom, Atlassian, Salesforce or Adobe?",
            },
            " Yes. A live Microsoft 365 connection is a prerequisite for the additional provider connectors, because directory matching uses the connected Microsoft directory.",
          ],
          [
            {
              strong: "Does LicenseMeter show inactive Adobe users?",
            },
            " The Adobe connector reports seats held by accounts disabled in Entra ID and seats with no Entra match. Review Creative Cloud usage separately.",
          ],
          [
            {
              strong: "Why does Slack show no inactive seats?",
            },
            " Latest sign-in comes from Slack access logs, which Slack makes available on paid plans. When Slack reports that access logs require a paid plan, the disabled and unmatched checks still run.",
          ],
          [
            {
              strong: "Why is my Atlassian user list shorter than I expected?",
            },
            " The connector reads managed accounts. Check which domains your organization has verified and which accounts it has claimed.",
          ],
          [
            {
              strong:
                "What should I check if Salesforce setup fails or the user list is incomplete?",
            },
            " Check the app's api scope and the execution user's API Enabled and View All Users permissions. The query only includes active standard users.",
          ],
          [
            {
              strong: "Does a seat with no Entra match mean the person left?",
            },
            " Not necessarily. They may be an external collaborator or use a different email address. Investigate before you remove anything.",
          ],
          [
            {
              strong: "Can LicenseMeter remove a seat in these tools?",
            },
            " For Slack, Zoom, Atlassian, Salesforce and Adobe, change the assignment in the provider's admin console after review.",
          ],
        ],
      },
    ],
  },
  {
    slug: "fix-dependencyviolation-license-removal",
    title: "DependencyViolation when removing a Microsoft 365 license: fix",
    seoTitle: "DependencyViolation error: what to do first (Microsoft 365)",
    seoDescription:
      "Find the product that still depends on the license, remove or reassign it, then retry the removal. Steps for direct and group licenses, with Graph checks.",
    description:
      "Microsoft 365 license removal failed with DependencyViolation? Identify the dependent plan, remove or reassign it, then retry.",
    excerpt:
      "A DependencyViolation error on a failed Microsoft 365 license removal means another product or service plan assigned to the same user depends on the license you are removing. Remove or reassign the dependent product or service plan first, then retry the prerequisite removal.",
    publishedOn: "2026-12-10",
    updatedOn: "2026-12-31",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "Confirm the removal with a later sync",
      body: "LicenseMeter's Microsoft 365 connector is read-only. After you fix the order in Microsoft 365, a later sync confirms whether the LicenseMeter finding for that license has been resolved.",
      primary: {
        label: "Review the finding",
        href: "/waste/disabled-accounts-still-licensed",
      },
      secondary: {
        label: "Read the remediation workflow",
        href: "https://docs.licensemeter.com/findings/workflow/",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "A DependencyViolation error on a failed license removal means another product or service plan assigned to the same user depends on the license you are removing. Remove or reassign the dependent product or service plan first, then retry the prerequisite removal. If a group-based licensing error remains, select Reprocess after correcting its cause.",
        ],
      },
      {
        type: "p",
        text: [
          "Microsoft’s example is Audio Conferencing, which depends on Skype for Business. If a group license that includes Skype for Business is removed while a user still has Audio Conferencing assigned directly, the removal can fail, or the inherited license can be converted to a direct assignment. This guide covers one failed removal. To confirm afterwards that a license is gone, see ",
          {
            text: "how to verify a license was removed after offboarding",
            href: "/blog/verify-license-removal-after-offboarding",
          },
          ". For the removal steps themselves, see ",
          {
            text: "how to remove licenses from disabled Microsoft 365 users",
            href: "/blog/remove-license-from-disabled-user",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "what-it-means",
        text: "What DependencyViolation means",
      },
      {
        type: "p",
        text: [
          "Microsoft Graph lists DependencyViolation as one of the error values on a license assignment, next to CountViolation, MutuallyExclusiveViolation, ProhibitedInUsageLocationViolation, UniquenessViolation and Other. The ",
          {
            text: "licenseAssignmentState resource",
            href: "https://learn.microsoft.com/en-us/graph/api/resources/licenseassignmentstate?view=graph-rest-beta",
          },
          " also shows whether a license was assigned directly or inherited from a group, and the error details when the assignment is in an error state.",
        ],
      },
      {
        type: "p",
        text: [
          "Microsoft’s ",
          {
            text: "group license troubleshooting guidance",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/manage-group-licenses?view=o365-worldwide&preserve-view=true#resolve-group-based-licensing-errors",
          },
          " describes the cause as a license or service plan that cannot be removed because another assigned product depends on it. The fix it gives is to make sure the dependent service is removed or reassigned before the prerequisite is removed.",
        ],
      },
      {
        type: "note",
        title: "How a dependency differs from a conflict",
        text: [
          "MutuallyExclusiveViolation is a different error. Microsoft’s ",
          {
            text: "service plan reference",
            href: "https://learn.microsoft.com/entra/identity/users/licensing-service-plan-reference",
          },
          " lists it for service plans that cannot be assigned at the same time. If your message says that service plans are mutually exclusive, use the ",
          {
            text: "MutuallyExclusiveViolation guide",
            href: "/blog/fix-mutuallyexclusiveviolation-license-assignment",
          },
          " instead.",
        ],
      },
      {
        type: "h2",
        id: "what-to-do-first",
        text: "What to do first, step by step",
      },
      {
        type: "steps",
        items: [
          {
            title: "Find the failing assignment.",
            body: [
              "In the Microsoft 365 admin center, go to ",
              { strong: "Billing > Licenses" },
              ", select the product and open the ",
              { strong: "Errors & issues" },
              " tab. It lists users who have license assignment problems, and selecting a user shows the type of error. Microsoft notes that direct assignment errors appear immediately, while group-based licensing records the failure on the user object and surfaces it later in the admin portal.",
            ],
          },
          {
            title: "Identify the dependent product or service plan.",
            body: [
              "Look at what else the user has assigned, directly or through other groups. In Microsoft Graph, the ",
              { strong: "assignedByGroup" },
              " field on each licenseAssignmentStates entry shows whether the assignment is direct or inherited. Compare the user’s other assigned products and service plans with the license you are removing.",
            ],
          },
          {
            title: "Remove or reassign the dependent first.",
            body: [
              "Take the dependent product or service plan off the user, or move it to an assignment that does not rely on the license you are about to remove. If the dependent is a direct assignment and the prerequisite comes from a group, this is the case Microsoft describes.",
            ],
          },
          {
            title: "Remove the prerequisite.",
            body: [
              "Now remove the license the dependent needed, for a user or for a group. The ",
              {
                text: "removal guide",
                href: "/blog/remove-license-from-disabled-user#remove-group-based-license",
              },
              " covers removing a group-based license at its source.",
            ],
          },
          {
            title: "Reprocess if the group-based licensing error remains.",
            body: [
              "Back in ",
              { strong: "Billing > Licenses" },
              ", open the product and the ",
              { strong: "Errors & issues" },
              " tab, select the affected group or user and choose ",
              { strong: "Reprocess" },
              ". Microsoft says the feature attempts to reprocess licenses for a maximum of 20 users at a time. In certain high load situations, license changes for groups can take a long time to process.",
            ],
          },
          {
            title: "Verify the result.",
            body: [
              "Check that the assignment is gone or applied as intended, using the checks in ",
              {
                text: "verifying a license removal",
                href: "/blog/verify-license-removal-after-offboarding",
              },
              ".",
            ],
          },
        ],
      },
      {
        type: "h2",
        id: "check-dependent-plan",
        text: "How to check which dependent plan is blocking the removal",
      },
      {
        type: "p",
        text: [
          "Use Microsoft Graph to check what the user holds today. The ",
          {
            text: "user resource",
            href: "https://learn.microsoft.com/en-us/graph/api/resources/user?view=graph-rest-beta",
          },
          " has a licenseAssignmentStates property that Microsoft says requires $select to retrieve. Its assignedLicenses property does not differentiate between directly assigned and inherited licenses.",
        ],
      },
      {
        type: "code",
        label: "Read the license assignment states of one user",
        code: "GET https://graph.microsoft.com/beta/users/{id}?$select=id,userPrincipalName,licenseAssignmentStates",
      },
      {
        type: "list",
        items: [
          [
            { strong: "assignedByGroup" },
            " is null for a directly assigned license and holds the ID of the group when the license is inherited through group membership.",
          ],
          [
            { strong: "state" },
            " is one of Active, ActiveWithError, Disabled or Error. When the assignment is in an error state, the error property holds the failure, for example DependencyViolation.",
          ],
          [
            { strong: "disabledPlans" },
            " lists the service plans that are disabled in that assignment.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "To see the service plans behind each license, call ",
          {
            text: "licenseDetails",
            href: "https://learn.microsoft.com/en-us/graph/api/user-list-licensedetails?view=graph-rest-beta",
          },
          " for the same user. Microsoft says it returns licenses that are directly assigned and those assigned through memberships in licensed groups, with a servicePlanName and provisioningStatus for each service plan. For a delegated work or school account, Microsoft lists LicenseAssignment.Read.All as the least-privileged Graph permission. The signed-in user also needs a supported Microsoft Entra role, such as License Administrator or User Administrator, or a custom role with the microsoft.directory/users/licenseDetails/read permission.",
        ],
      },
      {
        type: "code",
        label: "List the licenses and service plans of one user",
        code: "GET https://graph.microsoft.com/beta/users/{id}/licenseDetails",
      },
      {
        type: "p",
        text: [
          "Match the results by skuId. Use assignedByGroup to identify the assignment source and check disabledPlans before treating any listed service plan as enabled. A directly assigned license next to an inherited license from the group you are about to change is the pattern in Microsoft’s Audio Conferencing example. Check whether the direct assignment needs the inherited one before you change the group.",
        ],
      },
      {
        type: "h2",
        id: "checks-before-you-change",
        text: "Checks before you change anything",
      },
      {
        type: "list",
        items: [
          [
            { strong: "What the dependent service is for." },
            " Removing the dependent first means the user loses that service. Confirm they no longer need it, or plan how it will be reassigned.",
          ],
          [
            { strong: "Who else gets the license through the group." },
            " A change to a group license applies to the members who inherit from that group, not only to the user who hit the error. Microsoft’s example is a group license containing Skype for Business that is removed while a user still has Audio Conferencing directly assigned. Check the group’s members for direct assignments that depend on it before you change the group.",
          ],
          [
            { strong: "Deleting a licensed group." },
            " Microsoft says that if a user has a direct license that depends on a service plan inherited from the group, the inherited license might be converted into a direct assignment so the dependent service keeps working. Check affected users for direct assignments of the license.",
          ],
          [
            { strong: "Moving users between licensed groups." },
            " Microsoft’s advice is to add the user to the destination group first, confirm the new license is applied, and only then remove the user from the original group.",
          ],
          [
            { strong: "Several products in one group." },
            " If one product in a group fails because of insufficient licenses, conflicts or dependency issues, the other products in that group might not be assigned either. Inspect the affected users to find which product caused the failure.",
          ],
          [
            { strong: "Add-ons that need a prerequisite." },
            " Some products are add-ons and require a prerequisite service plan. If you assign the add-on alone to a group, licensing fails. Microsoft’s fix is to assign the prerequisite and the add-on in the same group.",
          ],
          [
            { strong: "Mailboxes." },
            " ",
            {
              text: "Microsoft says",
              href: "https://learn.microsoft.com/en-us/troubleshoot/exchange/user-and-shared-mailboxes/no-soft-deleted-mailbox-after-license-removal",
            },
            " a regular Exchange Online user mailbox without a hold is disconnected immediately when its Exchange Online license is removed. Reassign an Exchange Online license within 30 days to reconnect it before permanent deletion. Check retention and downstream access before you remove the license.",
          ],
        ],
      },
      {
        type: "h2",
        id: "licensemeter",
        text: "Where LicenseMeter fits",
      },
      {
        type: "p",
        text: [
          "LicenseMeter’s Microsoft 365 connector is read-only, so it does not remove licenses and does not fix this error. Reclaim, the separate opt-in app, removes licenses assigned only directly to a user. It skips licenses that also come through a group, because removing the direct assignment would leave the seat assigned. The review links to the group in Microsoft Entra. Manage group license assignments under Billing > Licenses in the Microsoft 365 admin center.",
        ],
      },
      {
        type: "p",
        text: [
          "After you make the change in Microsoft 365, a later sync confirms whether the related LicenseMeter finding has been resolved. To see how this differs from removing licenses by hand in the admin center, read ",
          {
            text: "LicenseMeter compared with the Microsoft 365 admin center",
            href: "/compare/m365-admin-center",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "faq",
        text: "Frequently asked questions",
      },
      {
        type: "list",
        items: [
          [
            {
              strong:
                "What action should be taken first when a DependencyViolation error appears?",
            },
            " Work out which dependent product or service plan still needs the license. Remove or reassign the dependent product or service plan first, then retry the prerequisite removal.",
          ],
          [
            {
              strong:
                "What should I do first when removing a group-based license fails with DependencyViolation?",
            },
            " Find the product or service plan that depends on the group license, and remove or reassign it. Then retry the removal of the group license. If it is still blocked, look for another product that depends on it. Use Reprocess only for a group assignment error that remains after you corrected its cause. If the error came up while you assigned an add-on, check for a missing prerequisite plan instead.",
          ],
          [
            {
              strong:
                "Is DependencyViolation the same as MutuallyExclusiveViolation?",
            },
            " No. DependencyViolation means another assigned product depends on the license. MutuallyExclusiveViolation is listed by Microsoft for service plans that cannot be assigned at the same time.",
          ],
          [
            { strong: "Is Reprocess enough on its own?" },
            " Microsoft’s steps are to correct the underlying issue, select the affected group or user and then choose Reprocess. For group license assignment issues, it attempts to reprocess licenses for a maximum of 20 users at a time.",
          ],
          [
            {
              strong:
                "How do I tell whether a license is direct or inherited from a group?",
            },
            " Read licenseAssignmentStates for the user in Microsoft Graph. assignedByGroup is null for a directly assigned license and holds the group ID for an inherited one. assignedLicenses does not tell the two apart.",
          ],
          [
            {
              strong: "Can I delete the licensed group to clear the error?",
            },
            " Microsoft says all licenses assigned to a group must be removed before the group is deleted, and that dependency issues can block that cleanup. If a user has a direct license that depends on a service plan inherited from the group, the inherited license might be converted into a direct assignment, so check affected users for direct assignments first.",
          ],
        ],
      },
    ],
  },
  {
    slug: "lighthouse-inactive-users-license-cleanup",
    title: "Microsoft 365 Lighthouse inactive users vs a license waste tool",
    description:
      "Lighthouse lists users inactive for over six months, for MSPs in the CSP program. See which tenants it covers and where to find license and renewal data.",
    excerpt:
      "Microsoft 365 Lighthouse lists accounts inactive for over six months in eligible managed tenants and lets Cloud Solution Provider partners block or delete those accounts. Separate Lighthouse views show unassigned licenses for CSP new commerce subscriptions and renewals for non-Azure Microsoft subscriptions. A license waste tool can add findings for disabled accounts with licenses and seats in third-party products.",
    publishedOn: "2026-12-09",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "Review inactive and disabled accounts with paid seats",
      body: "LicenseMeter's read-only Microsoft 365 connector flags inactive seats against a threshold you set, plus unassigned paid seats and disabled accounts that still hold a license, as findings for you to review.",
      primary: {
        label: "Review the inactive seat finding",
        href: "/waste/inactive-licensed-users",
      },
      secondary: {
        label: "See the MSP view across client tenants",
        href: "/msp",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "Microsoft 365 Lighthouse lists accounts inactive for over six months based on sign-in activity. MSPs in the Cloud Solution Provider (CSP) program can review, block or delete those accounts from the Inactive users tab. Separate Lighthouse views cover unassigned seats and renewals for eligible Microsoft subscriptions. Microsoft’s instructions for the Inactive users tab describe a six-month window and give no setting to change it.",
        ],
      },
      {
        type: "p",
        text: [
          "This guide compares only what Microsoft Learn and the LicenseMeter docs state. For how to pull your own candidate list without Lighthouse, see ",
          {
            text: "how to find inactive users in Microsoft 365",
            href: "/blog/find-inactive-users-microsoft-365",
          },
          ", and for what the word means, see ",
          {
            text: "what inactive user means in Microsoft 365",
            href: "/blog/what-does-inactive-user-mean-microsoft-365",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "what-lighthouse-covers",
        text: "What the Lighthouse inactive users view covers",
      },
      {
        type: "list",
        items: [
          [
            { strong: "The window." },
            " Microsoft says Lighthouse provides visibility into all the users across your managed tenants that have been inactive for over six months. The page describes no setting to change that window.",
          ],
          [
            { strong: "The signal." },
            " Microsoft says Lighthouse uses sign-in activity to detect inactive user accounts.",
          ],
          [
            { strong: "The list." },
            " The Inactive users tab on the Account management page shows up to 500 inactive accounts for each tenant. You expand a tenant to see its inactive users and open any user for more detail.",
          ],
          [
            { strong: "The actions." },
            " Microsoft's steps end with Block sign-in or Delete user from the user details pane, with a bulk Block sign-in for several accounts. Microsoft's advice is that at a minimum you should block the account.",
          ],
          [
            { strong: "Licenses." },
            " Microsoft says inactive accounts may tie up unused licenses, and the Users page overview says you can view inactive accounts, take the appropriate security actions and reclaim unused licenses. Account management also lets you assign licenses from the user details pane.",
          ],
        ],
      },
      {
        type: "h2",
        id: "who-can-use-it",
        text: "Who and which tenants it applies to",
      },
      {
        type: "p",
        text: [
          "Lighthouse is a portal for Managed Service Providers. Microsoft says it is available to partners enrolled in the CSP program, as indirect resellers or direct-bill partners, and that no additional costs are associated with using it. A customer does not need to enroll in the CSP program. Lighthouse is for managing customer tenants, and onboarding requires delegated access through GDAP or DAP. Microsoft excludes the partner’s own tenant from Lighthouse management.",
        ],
      },
      {
        type: "p",
        text: [
          "Each customer tenant must also meet the requirements Microsoft lists to be actively monitored and managed:",
        ],
      },
      {
        type: "list",
        items: [
          [
            "Delegated access set up for the partner, either granular delegated administrative privileges (GDAP) or delegated administrative privileges (DAP).",
          ],
          [
            "At least one Enterprise, Business, Frontline or Education subscription of Microsoft 365, Office 365, Exchange Online, Windows 365 Business or Microsoft Defender for Business.",
          ],
          ["No more than 2500 licensed users."],
          [
            "The same geographic region (Americas, European Union, or Asia plus Australia) as the partner organization that manages it.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Microsoft says customer tenants that do not meet these requirements have access to only a limited set of experiences, and names GDAP setup and management, user search, user details, tenant tagging and service health as examples. The inactive users view is not in that list of examples, so check in a tenant above the limit whether the tab is there before you rely on it.",
        ],
      },
      {
        type: "note",
        title: "Licensing and the sign-in data",
        text: [
          "Microsoft's requirements page says that for customer data to show up in the Risky users, Multifactor authentication and Self-service password reset reports, customer tenants must have Azure Active Directory Premium P1 or later. The FAQ adds that if a user is missing a license that includes Microsoft Entra ID P1, that user's password and sign-in management will be unavailable. The Inactive users page does not list a license requirement of its own, so confirm in a test tenant that the sign-in based list is populated for your customers' license mix.",
        ],
      },
      {
        type: "h2",
        id: "side-by-side",
        text: "Lighthouse and LicenseMeter side by side",
      },
      {
        type: "table",
        caption:
          "What each source states, from Microsoft Learn and the LicenseMeter docs",
        head: [
          "Question",
          "Lighthouse (Microsoft Learn)",
          "LicenseMeter (docs)",
        ],
        rows: [
          [
            ["Who can use it"],
            [
              "MSPs enrolled in the CSP program, with delegated access to the customer tenant",
            ],
            [
              "An IT admin or an MSP. The ",
              { text: "MSP page", href: "/msp" },
              " describes a client's admin granting read-only consent, with no partner delegation to set up",
            ],
          ],
          [
            ["Tenant eligibility"],
            [
              "Active monitoring and management require up to 2,500 licensed users per tenant and the other requirements above. Other tenants get limited experiences.",
            ],
            [
              "No seat or tenant limit, per the ",
              { text: "pricing page", href: "/pricing" },
            ],
          ],
          [
            ["Inactivity window"],
            ["Over six months, with no setting described for changing it"],
            [
              "An inactivity threshold you set for the workspace and can change, then review the recalculated results",
            ],
          ],
          [
            ["Signals used"],
            ["Sign-in activity"],
            [
              "Available sign-in activity, usage and Copilot reports. Which are available depends on the tenant",
            ],
          ],
          [
            ["Unassigned paid seats"],
            [
              "A separate tenant license view shows paid and unassigned licenses per SKU for CSP new commerce subscriptions, excluding Azure. See ",
              {
                text: "Lighthouse’s license view announcement",
                href: "https://learn.microsoft.com/en-us/microsoft-365/lighthouse/m365-lighthouse-whats-new?view=o365-worldwide",
              },
              ".",
            ],
            ["A finding: purchased capacity exceeds assignments"],
          ],
          [
            ["Disabled accounts that still hold a license"],
            ["Not described on the pages read for this guide"],
            [
              "A finding: a disabled directory account retains a paid assignment",
            ],
          ],
          [
            ["Renewals"],
            [
              "Upcoming and expired non-Azure Microsoft subscriptions, with expiration or end dates and total license counts. See ",
              {
                text: "Lighthouse’s subscription renewals overview",
                href: "https://learn.microsoft.com/en-us/microsoft-365/lighthouse/m365-lighthouse-subscription-renewals-overview?view=o365-worldwide",
              },
              ".",
            ],
            [
              "A renewal calendar. On Pro and MSP, Owners and Admins get reminder emails 90, 60 and 30 days before paid annual and multi-year renewals by default.",
            ],
          ],
          [
            ["Other products"],
            [
              "The documented license and renewal views cover eligible Microsoft subscriptions.",
            ],
            [
              "Connectors for Adobe, Zoom, Atlassian and Salesforce, plus daily API costs and pasted member-table imports for other providers",
            ],
          ],
          [
            ["Acting on a result"],
            [
              "Block sign-in or delete the user, and manage licenses from the user details pane",
            ],
            [
              "Read-only by default, with a generated script your admins review and run. Pro and MSP can optionally connect one-click reclaim",
            ],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "One-click reclaim is off until a workspace Owner connects it. It removes directly assigned Microsoft 365 licenses only after an approved request, checks every user again in Microsoft right before anything changes, and each removal can be undone for 14 days while reclaim stays connected. The core connector stays read-only. See the ",
          { text: "pricing page", href: "/pricing" },
          " for which plans include it.",
        ],
      },
      {
        type: "h2",
        id: "is-it-enough",
        text: "When Lighthouse is enough and when it is not",
      },
      {
        type: "list",
        items: [
          [
            { strong: "It can be enough" },
            " when you are a CSP partner, your tenants are eligible, six months of sign-in inactivity is a policy you are happy with, and the job is to block or delete stale accounts across customers from one portal.",
          ],
          [
            { strong: "It is not enough on its own" },
            " when you want a different window, such as 60 or 90 days, or when you need to flag disabled accounts with paid licenses or estimate savings at your contract prices.",
          ],
          [
            { strong: "CSP partners have access" },
            " to manage customer tenants. If a tenant has more than 2,500 licensed users, check whether the Inactive users tab is available before relying on it.",
          ],
          [
            { strong: "Check third-party seats separately" },
            " when a former employee also had access to products outside your Microsoft subscriptions.",
          ],
        ],
      },
      {
        type: "h2",
        id: "before-you-remove",
        text: "Checks before you remove a license from an inactive user",
      },
      {
        type: "steps",
        items: [
          {
            title: "Treat the list as candidates.",
            body: [
              "A sign-in based list shows who has not signed in, not who no longer needs the license. Check planned leave, service accounts and people who use a product without signing in interactively. The guide on ",
              {
                text: "what inactive means",
                href: "/blog/what-does-inactive-user-mean-microsoft-365",
              },
              " explains why two reports can disagree.",
            ],
          },
          {
            title: "Confirm with the business owner.",
            body: [
              "Ask the manager or the customer's contact before you delete anything. Microsoft says that at a minimum you should block the account, so use that as the first step and delete only once the owner confirms.",
            ],
          },
          {
            title: "Remove the license on its own terms.",
            body: [
              "Blocking an account and removing its license are separate actions. After you change a license, ",
              {
                text: "verify that the assignment is gone",
                href: "/blog/verify-license-removal-after-offboarding",
              },
              ", including any assignment inherited from a group.",
            ],
          },
          {
            title: "Check the unassigned seats too.",
            body: [
              "Seats that are bought and not assigned cost money without appearing in any inactive user list. ",
              {
                text: "How to find unused Microsoft 365 licenses",
                href: "/blog/find-unused-microsoft-365-licenses",
              },
              " covers inactive, disabled and unassigned seats together.",
            ],
          },
        ],
      },
      {
        type: "h2",
        id: "faq",
        text: "Frequently asked questions",
      },
      {
        type: "list",
        items: [
          [
            { strong: "Does Lighthouse show inactive users?" },
            " Yes. The Inactive users tab on the Account management page lists users who have been inactive for over six months, based on sign-in activity, up to 500 accounts for each tenant.",
          ],
          [
            { strong: "Can I change the six month window in Lighthouse?" },
            " Microsoft documents a window of over six months and gives no setting for changing it.",
          ],
          [
            { strong: "Can an in-house IT team use Lighthouse?" },
            " Microsoft makes Lighthouse available to CSP partners for managing customer tenants. Onboarding a customer tenant requires delegated access through GDAP or DAP.",
          ],
          [
            { strong: "Does Lighthouse find unassigned licenses?" },
            " Yes. A separate tenant license view shows paid and unassigned licenses per SKU for CSP new commerce subscriptions, excluding Azure.",
          ],
          [
            { strong: "Does LicenseMeter replace Lighthouse?" },
            " No. Lighthouse is a management portal for CSP partners with block, delete and license actions. LicenseMeter is a read-only license review that reports findings, renewals and other products' seats, and the two can be used side by side.",
          ],
          [
            { strong: "Can LicenseMeter remove a license?" },
            " Not by default, because the Microsoft 365 connector is read-only. On the Pro and MSP plans an Owner can optionally connect one-click reclaim, which needs an approved request and offers a 14-day undo.",
          ],
        ],
      },
    ],
  },
  {
    slug: "entra-access-reviews-license-cleanup",
    title:
      "Can you use Entra access reviews for Microsoft 365 license cleanup?",
    description:
      "Entra access reviews cover group, app and role access, not license assignments. See when they need Entra ID Governance and where they help clean up seats.",
    excerpt:
      "Entra access reviews do not review Microsoft 365 license assignments: Microsoft describes them as a way to manage group memberships, access to enterprise applications and role assignments. They can still help when a license arrives through a group, because a review can remove a member from it, but they require a Microsoft Entra ID Governance or Microsoft Entra Suite subscription for your member users, although some capabilities may operate with Microsoft Entra ID P2.",
    publishedOn: "2026-12-08",
    updatedOn: "2026-12-08",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "Cover what access reviews leave out",
      body: "LicenseMeter's read-only Microsoft 365 connector flags inactive seats, disabled accounts that still hold a license and unassigned paid seats as findings for you to review.",
      primary: {
        label: "Review the inactive seat finding",
        href: "/waste/inactive-licensed-users",
      },
      secondary: {
        label: "Turn findings into a reclamation checklist",
        href: "/blog/license-audit-reclamation-checklist",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "Access reviews are an access-governance feature, not a license-waste report. Microsoft describes the inactivity helpers they offer in terms of sign-in, and none of the pages read for this guide describes a measure of usage for each license or product. The sections below cover what a review looks at, what it needs in licensing terms, where it helps with license cleanup and what it leaves out. For the sign-in and usage checks themselves, see ",
          {
            text: "how to find inactive users in Microsoft 365",
            href: "/blog/find-inactive-users-microsoft-365",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "the-short-answer",
        text: "The short answer in four points",
      },
      {
        type: "list",
        items: [
          [
            { strong: "What they review." },
            " Group memberships, access to enterprise applications and role assignments, plus access package assignments through entitlement management. A Microsoft 365 license assignment is not on Microsoft's list.",
          ],
          [
            { strong: "What they require." },
            " A Microsoft Entra ID Governance or Microsoft Entra Suite subscription that covers your member users, including the people who review and the people who are reviewed. Microsoft says some capabilities may operate with Microsoft Entra ID P2.",
          ],
          [
            { strong: "Where they help." },
            " When a license reaches users through a group, a review of that group can remove members, and a removed member no longer receives the license through that group.",
          ],
          [
            { strong: "What they leave out." },
            " Directly assigned licenses, unassigned seats, disabled accounts that keep a license, and how much a person uses a licensed product.",
          ],
        ],
      },
      {
        type: "h2",
        id: "what-they-review",
        text: "What Entra access reviews review",
      },
      {
        type: "p",
        text: [
          "Microsoft describes access reviews as a way to manage group memberships, access to enterprise applications and role assignments, so that only the right people have continued access. You create the review where the access lives, and Microsoft lists who can act as reviewer for each type.",
        ],
      },
      {
        type: "table",
        caption:
          "What an access review can target, according to Microsoft Learn",
        head: [
          "Access being reviewed",
          "Review created in",
          "Reviewers Microsoft lists",
        ],
        rows: [
          [
            ["Security group and Microsoft 365 group members"],
            ["Access reviews or Microsoft Entra groups"],
            ["Specified reviewers, group owners or self-review"],
          ],
          [
            ["Users assigned to a connected application"],
            ["Access reviews or Microsoft Entra enterprise apps"],
            ["Specified reviewers or self-review"],
          ],
          [
            ["Microsoft Entra roles and Azure resource roles"],
            ["Privileged Identity Management (PIM)"],
            ["Specified reviewers or self-review"],
          ],
          [
            ["Access package assignments"],
            ["Entitlement management"],
            ["Specified reviewers, group members or self-review"],
          ],
          [
            ["Access rights from custom data resources (preview)"],
            ["Access reviews"],
            ["Managers"],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "The create-review flow for groups and applications and the deployment guide for PIM roles also allow managers to review their direct reports' access, with a fallback reviewer when a user has no manager in the directory or a group has no owner.",
        ],
      },
      {
        type: "p",
        text: [
          "Two further details matter for license work. A review can be limited to B2B guest users only, which fits Microsoft's suggestion to ask group owners to confirm they still need guests in their groups; on selected groups or applications, a denied guest can either lose membership in that resource (the default) or be blocked from signing in for 30 days and then deleted from the tenant. And a review works from a snapshot: Microsoft says access reviews capture a snapshot of access at the beginning of each review instance, and that no access rights are changed in the directory until the review is completed.",
        ],
      },
      {
        type: "h2",
        id: "licensing",
        text: "What access reviews need in licensing terms",
      },
      {
        type: "p",
        text: [
          "Microsoft's access reviews overview says the feature requires Microsoft Entra ID Governance or Microsoft Entra Suite subscriptions for your organization's users, and that some capabilities may operate with a Microsoft Entra ID P2 subscription. The licensing fundamentals page adds the detail:",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Who is counted." },
            " Access reviews require a Governance subscription for your organization's member users, including all employees who are reviewing access or having their access reviewed. Users do not need to be assigned a Governance license, but there must be as many licenses as member users in scope of the feature or who configure it. Check that count before you scope a review to a large group.",
          ],
          [
            { strong: "The prerequisite." },
            " The main Microsoft Entra ID Governance product needs an active subscription to another product that contains the AAD_PREMIUM or AAD_PREMIUM_P2 service plan. Microsoft's examples include Microsoft Entra ID P1 (standalone or included with Microsoft 365 Business Premium, E3, E5 or E7) and Enterprise Mobility + Security E3 or E5. The Step Up product for Microsoft Entra ID P2 needs one that contains AAD_PREMIUM_P2.",
          ],
          [
            { strong: "Other ways to get it." },
            " Microsoft says Governance capabilities are also included in the Microsoft Entra Suite and in Microsoft 365 E7.",
          ],
          [
            { strong: "Inactive-user reviews." },
            " In the licensing fundamentals table, scoping a review to inactive users only (leaving active users out of the review), using user-to-group affiliation recommendations, or running catalog access reviews requires Microsoft Entra ID Governance (or Microsoft Entra Suite or Microsoft 365 E7).",
          ],
          [
            { strong: "Guests." },
            " Governance uses Monthly Active User licensing for guest users, linked to an Azure subscription, with no 50,000 MAU free tier and one monthly record per guest user with one or more billable governance actions in that month (plus at least one Governance or Suite license for an administrator if you govern only guests). Microsoft's guest licensing page states that basic access reviews included with Microsoft Entra ID P2 are not billed to the guest governance meter and do not require linking an Azure subscription; billing applies to features exclusive to Governance or Suite, such as inactive-user guest reviews, recommendation helpers on group reviews and catalog access reviews.",
          ],
          [
            { strong: "Microsoft Entra ID P2." },
            " Individual how-to pages phrase prerequisites differently, so use the feature table on the licensing fundamentals page. It lists capabilities previously generally available in Microsoft Entra ID P2 as remaining on P2, including reviews scoped to both active and inactive users with the 30-day inactive-user decision helper for reviewers. Capabilities added for Governance, including inactive-only scoping, user-to-group affiliation recommendations, PIM for Groups reviews, catalog access reviews and custom data resources, require Governance, Suite or Microsoft 365 E7, and Microsoft says no new identity governance features will be added to the P2 SKU.",
          ],
          [
            { strong: "A trial." },
            " Microsoft says a Global Administrator in a commercial tenant that already has a prerequisite product, such as Microsoft Entra ID P1, and has not used or trialed Governance before can request a trial. That is a way to test one review before you decide.",
          ],
        ],
      },
      {
        type: "h2",
        id: "where-they-help",
        text: "Where access reviews help with license cleanup",
      },
      {
        type: "p",
        text: [
          "A license reaches a user in one of two ways. A direct assignment lists the user individually on the product's Licenses page. A group-based assignment lists the group name instead, and the users who receive the license through it are the group's members. Group-based licensing works with security groups, mail-enabled groups and Microsoft 365 groups.",
        ],
      },
      {
        type: "p",
        text: [
          "That makes group membership the one thing an access review can change that also changes a license. Microsoft's note on moving users between licensed groups shows the link: if you remove a user from the source group first, the user is unlicensed until group-based licensing finishes processing the new group's assignment. A typical license-focused review looks like this.",
        ],
      },
      {
        type: "steps",
        items: [
          {
            title: "Pick a group that carries a license.",
            body: [
              "Open the product on ",
              { strong: "Billing > Licenses" },
              " to find the group, then open ",
              { strong: "Teams & groups > Active teams & groups" },
              " to see its members.",
            ],
          },
          {
            title: "Create the review.",
            body: [
              "Sign in to the Microsoft Entra admin center as at least an Identity Governance Administrator or User Administrator (or as a group owner if an administrator has enabled that delegation setting), browse to ",
              { strong: "ID Governance > Access Reviews" },
              " and select ",
              { strong: "New access review" },
              ".",
            ],
          },
          {
            title: "Scope it to inactive users if that is the question.",
            body: [
              "For a group membership review, the ",
              { strong: "Inactive users (on tenant level)" },
              " option limits the review to users who have not signed in, interactively or non-interactively, to the tenant for the number of days you set, up to 730. Users created more recently than that period are left out.",
            ],
          },
          {
            title: "Choose reviewers and how often.",
            body: [
              "For a group review, you can select group owners, selected users or groups, self-review or managers of users (with a fallback reviewer if a group has no owner or a user has no manager). Run the review once, or repeat it weekly, monthly, quarterly or annually.",
            ],
          },
          {
            title: "Decide how results and non-responses are applied.",
            body: [
              "With ",
              { strong: "Auto apply results to resource" },
              " enabled, denied users are removed automatically once the review duration ends; otherwise you apply the results yourself after it finishes. Separately, ",
              { strong: "If reviewers don't respond" },
              " sets what happens to users no reviewer acted on: ",
              { strong: "No change" },
              ", ",
              { strong: "Remove access" },
              ", ",
              { strong: "Approve access" },
              " or ",
              { strong: "Take recommendations" },
              ".",
            ],
          },
          {
            title: "Confirm the license left.",
            body: [
              "After the results are applied, check the user's license on the product's Licenses page or inspect ",
              { strong: "licenseAssignmentStates" },
              " in Microsoft Graph to make sure no direct assignment or second licensed group still grants the same product. The guide on how to ",
              {
                text: "verify a license was removed",
                href: "/blog/verify-license-removal-after-offboarding",
              },
              " covers both checks.",
            ],
          },
        ],
      },
      {
        type: "note",
        title: "Start with one small group and manual apply",
        text: [
          "Microsoft's pilot guidance recommends starting with reviews where results are not automatically applied, and warns that combining ",
          { strong: "Auto apply results to resource" },
          " with ",
          { strong: "Remove access" },
          " or ",
          { strong: "Take recommendations" },
          " under ",
          { strong: "If reviewers don't respond" },
          " can revoke access for everyone in the group if reviewers miss the deadline. Confirm each person no longer needs the licensed services before you apply, and read the guidance on mailbox retention in ",
          {
            text: "how to remove licenses from disabled Microsoft 365 users",
            href: "/blog/remove-license-from-disabled-user#remove-group-based-license",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "what-they-do-not-do",
        text: "What access reviews do not do for licenses",
      },
      {
        type: "list",
        items: [
          [
            { strong: "They do not review a license assignment." },
            " None of the access types in the table above is a license assignment, and Microsoft describes applying a group or application review as removing a user's membership or application assignment. A direct assignment is changed in the Microsoft 365 admin center or with the Microsoft Graph assignLicense call, by someone who is at least a License Administrator or User Administrator.",
          ],
          [
            { strong: "They do not measure product usage." },
            " The inactive-user scope looks at sign-in to the tenant. The recommendations treat a user as inactive after 30 days without signing in to the tenant, or, for reviews of application assignments, by when the user last signed in to that application. Microsoft's page on inactive accounts says the same thing from the other side: inactive accounts are tied to sign-in activity. None of these pages describes a measure of usage for each license or product, so a person who signs in to the tenant but never opens the licensed product is not marked inactive by these checks.",
          ],
          [
            { strong: "They cannot change every group." },
            " Microsoft says review decisions do not change membership in dynamic groups, which are managed by rules. Membership also cannot be changed for a group synced from on-premises Windows Server Active Directory or for a mail-enabled group that cannot be managed in Microsoft Entra ID, groups and users in a restricted management administrative unit cannot be managed with access reviews, and a user who belongs through a nested group keeps that nested membership. Group-based licensing itself does not support nested groups.",
          ],
          [
            {
              strong:
                "Removing one group membership does not remove overlapping assignments.",
            },
            " A user can hold the same SKU both directly and through one or more groups while consuming a single seat. Removing the user from one reviewed group leaves any direct assignment or second group assignment intact, and if a remaining direct add-on depends on a service plan in the group's license, Microsoft notes removal can fail or convert the inherited license to a direct assignment.",
          ],
          [
            { strong: "They do not lower the bill." },
            " Removing a member frees a seat only when no other assignment grants that SKU to the user. Reducing the subscription is a separate billing step, and Microsoft says you cannot reduce the number of licenses while all of them are assigned. See ",
            {
              text: "how to find unassigned Microsoft 365 licenses",
              href: "/blog/find-unassigned-microsoft-365-licenses",
            },
            " for that step.",
          ],
        ],
      },
      {
        type: "h2",
        id: "which-tool",
        text: "Which question each tool answers",
      },
      {
        type: "table",
        caption: "An access review compared with a read-only license scan",
        head: ["Question", "Entra access review", "Read-only license scan"],
        rows: [
          [
            ["Does this person still need this group or app?"],
            [
              "Yes. Reviewers approve or deny, and applying the results removes the membership or assignment.",
            ],
            [
              "No. Findings are review candidates, and LicenseMeter does not change your tenant on its own.",
            ],
          ],
          [
            ["Which licensed users have not signed in recently?"],
            [
              "Members of the reviewed group only, by sign-in to the tenant. The inactive scope needs a Governance license.",
            ],
            [
              "The Inactive seat finding compares activity with the inactivity window you configure, using the sign-in and usage report data available to the connector.",
            ],
          ],
          [
            ["Which disabled accounts still hold a paid license?"],
            ["Not in Learn's list of review targets."],
            ["The Disabled account still licensed finding."],
          ],
          [
            ["Which purchased seats are unassigned?"],
            ["Not in Learn's list of review targets."],
            [
              "The Unassigned paid seats finding compares purchased capacity with assignments.",
            ],
          ],
          [
            ["Which guests should keep access?"],
            [
              "A review can be limited to B2B guests. Basic P2 guest reviews are not billed; Governance-only features need guest billing.",
            ],
            [
              "The Licensed guest account finding flags a guest with a paid assignment.",
            ],
          ],
          [
            ["Where is the decision recorded?"],
            [
              "In the review results (downloadable as CSV or read via Microsoft Graph) and in Microsoft Entra audit logs.",
            ],
            [
              "An Admin can acknowledge a finding, assign an owner and a due date and link an external ticket.",
            ],
          ],
        ],
      },
      {
        type: "h2",
        id: "licensemeter-part",
        text: "Where LicenseMeter fits",
      },
      {
        type: "p",
        text: [
          "LicenseMeter's ",
          {
            text: "Microsoft 365 connector",
            href: "/connectors/microsoft",
          },
          " is read-only. It reads directory users and assigned licenses, purchased and assigned SKU counts, available sign-in activity, usage and Copilot reports, report-privacy settings and license group metadata through six application permissions: User.Read.All, AuditLog.Read.All, Reports.Read.All, LicenseAssignment.Read.All, ReportSettings.Read.All and GroupMember.Read.All. None of them is an access review permission. Findings are review candidates, not instructions.",
        ],
      },
      {
        type: "p",
        text: [
          "Coverage affects what a finding can conclude. Concealed report identities prevent reliable joins for some usage-based findings, and sign-in data depends on provider capability and permissions. ",
          { strong: "Settings > Detection capabilities" },
          " shows which signals your workspace has. The ",
          {
            text: "detection rules",
            href: "https://docs.licensemeter.com/findings/rules/",
          },
          " describe each finding, including ",
          {
            text: "inactive licensed users",
            href: "/waste/inactive-licensed-users",
          },
          " and ",
          {
            text: "disabled accounts that are still licensed",
            href: "/waste/disabled-accounts-still-licensed",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "Group-assigned licenses are where the two tools meet. On every plan, LicenseMeter's generated PowerShell remediation script writes direct removal commands only for directly assigned licenses and lists each group-inherited assignment as a comment with the group's object ID so an admin removes the user from that group in Microsoft Entra. On the Pro and MSP plans, the optional one-click reclaim (off until a workspace Owner connects its separate app holding LicenseAssignment.ReadWrite.All, with approval and a 14-day undo) likewise removes only directly assigned licenses: a license that comes through group-based licensing, including one that is also assigned directly, is shown as not reclaimable with the group's object ID because removing the direct assignment alone would not free the seat. An access review of that group is one way to make the membership decision with the group's owner, within the limits above.",
        ],
      },
      {
        type: "p",
        text: [
          "Every scan, finding and report is included on the Free plan, with read-only access to your tenant. See ",
          {
            text: "pricing",
            href: "/pricing",
          },
          ". For the regular routine around counts, assignment method and ownership, see ",
          {
            text: "how to manage Microsoft 365 licenses",
            href: "/blog/manage-microsoft-365-licenses",
          },
          ", and for turning findings into removals, the ",
          {
            text: "license audit and reclamation checklist",
            href: "/blog/license-audit-reclamation-checklist",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "how-to-decide",
        text: "How to decide",
      },
      {
        type: "list",
        items: [
          [
            {
              strong:
                "You already hold Governance or the Suite and licenses come through groups.",
            },
            " A recurring group review, with the inactive-user scope where it fits, gives group owners a recorded decision before a membership is removed.",
          ],
          [
            { strong: "You do not hold it." },
            " The licensing requirement is counted in member users in scope of the feature, so compare it with the seats you expect to recover before you buy it for license cleanup alone.",
          ],
          [
            {
              strong:
                "Licenses are assigned directly, or the question is usage, unassigned seats or disabled accounts.",
            },
            " An access review is not the tool. Use the admin center and Graph checks in the guides linked above.",
          ],
        ],
      },
      {
        type: "h2",
        id: "faq",
        text: "Frequently asked questions",
      },
      {
        type: "list",
        items: [
          [
            { strong: "Do Entra access reviews need Entra ID Governance?" },
            " Microsoft says the feature requires Microsoft Entra ID Governance or Microsoft Entra Suite subscriptions (also included in Microsoft 365 E7) for your organization's member users, while capabilities previously generally available in Microsoft Entra ID P2 remain on P2, including full-group reviews with 30-day inactive-user decision helpers. Scoping a review to inactive users only, user-to-group affiliation recommendations and catalog access reviews require Governance, Suite or Microsoft 365 E7.",
          ],
          [
            {
              strong:
                "Can an access review remove a Microsoft 365 license from a user?",
            },
            " Not directly. Applying a review removes a membership or an application assignment. If the user's license comes through that group, the user no longer receives it through the group. A direct license assignment is changed in the admin center or with Microsoft Graph.",
          ],
          [
            { strong: "Can an access review find unused licenses?" },
            " It can limit a group review to members who have not signed in to the tenant for a set number of days. That is sign-in, not use of a product, and it does not cover direct assignments, unassigned seats or disabled accounts.",
          ],
          [
            { strong: "Do reviewers need a license?" },
            " Microsoft says the Governance subscription must cover member users who are reviewing access or having their access reviewed. They do not need to be individually assigned a Governance license, but there must be as many licenses as member users in scope.",
          ],
          [
            { strong: "Will a review change a dynamic group?" },
            " No. Microsoft says access review decisions do not change membership in dynamic groups, because rules manage them.",
          ],
          [
            {
              strong: "Does a read-only license scan replace an access review?",
            },
            " No. A scan flags candidates and does not change your tenant. An access review asks the people who know the access to decide, and then applies that decision.",
          ],
        ],
      },
      {
        type: "h2",
        id: "sources",
        text: "Sources",
      },
      {
        type: "p",
        text: [
          "All Microsoft pages and the LicenseMeter docs and pricing page were read on 2026-12-08. Microsoft can change them, so check the current version before you rely on a detail.",
        ],
      },
      {
        type: "list",
        items: [
          [
            {
              text: "What are access reviews?",
              href: "https://learn.microsoft.com/en-us/entra/id-governance/access-reviews-overview",
            },
            ": what a review covers, who can review, where reviews are created, and the license requirement.",
          ],
          [
            {
              text: "Microsoft Entra ID Governance licensing fundamentals",
              href: "https://learn.microsoft.com/en-us/entra/id-governance/licensing-fundamentals",
            },
            " and ",
            {
              text: "Microsoft Entra ID Governance licensing for guest users",
              href: "https://learn.microsoft.com/en-us/entra/id-governance/microsoft-entra-id-governance-licensing-for-guest-users",
            },
            ": who is counted, prerequisites, the P2 and Governance feature table, guest MAU billing, the Suite, Microsoft 365 E7 and the trial.",
          ],
          [
            {
              text: "Create an access review of groups and applications",
              href: "https://learn.microsoft.com/en-us/entra/id-governance/create-access-review",
            },
            ", ",
            {
              text: "Complete an access review of groups and applications",
              href: "https://learn.microsoft.com/en-us/entra/id-governance/complete-access-review",
            },
            ", ",
            {
              text: "Review recommendations for access reviews",
              href: "https://learn.microsoft.com/en-us/entra/id-governance/review-recommendations-access-reviews",
            },
            " and ",
            {
              text: "Plan a Microsoft Entra access reviews deployment",
              href: "https://learn.microsoft.com/en-us/entra/id-governance/deploy-access-reviews",
            },
            ": roles, scopes, the inactive-user option, applying results, the groups a review cannot change and recommendations.",
          ],
          [
            {
              text: "Assign or unassign licenses to a group in the Microsoft 365 admin center",
              href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/manage-group-licenses?view=o365-worldwide",
            },
            ", ",
            {
              text: "Assign or unassign licenses for users",
              href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/assign-licenses-to-users?view=o365-worldwide",
            },
            " and ",
            {
              text: "Group-based licensing PowerShell examples",
              href: "https://learn.microsoft.com/en-us/entra/identity/users/licensing-powershell-graph-examples",
            },
            ": group-based licensing, direct and inherited coexistence in licenseAssignmentStates, dependent add-ons and the roles that assign licenses.",
          ],
          [
            {
              text: "user: assignLicense",
              href: "https://learn.microsoft.com/en-us/graph/api/user-assignlicense?view=graph-rest-1.0",
            },
            ", ",
            {
              text: "Buy or remove licenses for a Microsoft business subscription",
              href: "https://learn.microsoft.com/en-us/microsoft-365/commerce/licenses/buy-licenses?view=o365-worldwide",
            },
            " and ",
            {
              text: "How to detect and investigate inactive user accounts",
              href: "https://learn.microsoft.com/en-us/entra/identity/monitoring-health/howto-manage-inactive-user-accounts",
            },
            ": direct license assignment, the limit on reducing a subscription, and sign-in as the basis of inactive accounts.",
          ],
          [
            {
              text: "LicenseMeter documentation",
              href: "https://docs.licensemeter.com/connectors/microsoft/",
            },
            ", ",
            {
              text: "detection rules",
              href: "https://docs.licensemeter.com/findings/rules/",
            },
            ", ",
            {
              text: "review findings",
              href: "https://docs.licensemeter.com/findings/",
            },
            ", ",
            {
              text: "one-click reclaim",
              href: "https://docs.licensemeter.com/findings/reclaim/",
            },
            " and ",
            {
              text: "pricing",
              href: "/pricing",
            },
            ": connector permissions, findings, group-assigned licenses and plan availability.",
          ],
        ],
      },
    ],
  },
  {
    slug: "find-unassigned-microsoft-365-licenses",
    title: "How to find unassigned Microsoft 365 licenses by product or SKU",
    seoTitle: "Find unassigned Microsoft 365 licenses (Graph PowerShell)",
    seoDescription:
      "Read-only Graph PowerShell script that lists unassigned paid Microsoft 365 licenses per SKU, leaves out trial seats, and what to check before you reduce.",
    description:
      "Read-only Microsoft Graph PowerShell script for unassigned Microsoft 365 licenses per SKU, with trial seats removed, what it misses and the checks before you reduce seats.",
    excerpt:
      "To find unassigned Microsoft 365 licenses, subtract consumedUnits from prepaidUnits.enabled for every user-assignable SKU in Microsoft Graph v1.0, after taking out trial units. The script below does that read-only. The gap is a list of seats to review: whether and when you can reduce depends on the subscription's purchase channel, billing account and reduction window.",
    publishedOn: "2026-12-07",
    updatedOn: "2026-12-22",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "See purchased and assigned seats side by side",
      body: "LicenseMeter's read-only Microsoft 365 connector reads purchased and assigned seat counts for each product and lists the difference as an Unassigned paid seats finding, which is a review candidate for you to confirm.",
      primary: {
        label: "See unassigned paid seats",
        href: "/waste/unassigned-microsoft-365-licenses",
      },
      secondary: {
        label: "Prepare a license review before renewal",
        href: "/blog/microsoft-365-license-review-before-renewal",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "To find unassigned Microsoft 365 licenses, subtract the assigned count from the enabled count for every SKU you can assign to users: ",
          { strong: "prepaidUnits.enabled" },
          " minus ",
          { strong: "consumedUnits" },
          " from the Microsoft Graph v1.0 ",
          { strong: "subscribedSkus" },
          " list, after taking out the units that sit on trial subscriptions. The script below does that read-only and writes a CSV. It needs no write permission and no premium license. Treat the gap as seats to review, not seats you can drop today: what you can reduce, and by when, depends on how each subscription was bought.",
        ],
      },
      {
        type: "h2",
        id: "graph-powershell-script",
        text: "Script: list unassigned licenses per SKU with Microsoft Graph PowerShell",
      },
      {
        type: "p",
        text: [
          "Install the SDK once with ",
          { strong: "Install-Module Microsoft.Graph -Scope CurrentUser" },
          ", then run the script as an account that can read subscriptions, such as a Global Reader. The two scopes are ",
          { strong: "LicenseAssignment.Read.All" },
          ", the least privileged permission for ",
          {
            text: "List subscribedSkus",
            href: "https://learn.microsoft.com/en-us/graph/api/subscribedsku-list?view=graph-rest-1.0",
          },
          ", and ",
          { strong: "Organization.Read.All" },
          ", the least privileged permission for ",
          {
            text: "List subscriptions",
            href: "https://learn.microsoft.com/en-us/graph/api/directory-list-subscriptions?view=graph-rest-1.0",
          },
          ", which is where Microsoft's isTrial flag lives. For a delegated sign-in, Microsoft lists Global Reader and Directory Readers as supported roles on both pages. Both calls and both cmdlets are in the v1.0 module, so you do not need the Beta module.",
        ],
      },
      {
        type: "code",
        label: "Microsoft Graph PowerShell: unassigned paid licenses per SKU",
        code: '# Read-only. LicenseAssignment.Read.All reads the SKUs, Organization.Read.All reads the subscriptions.\nConnect-MgGraph -Scopes "LicenseAssignment.Read.All","Organization.Read.All" -NoWelcome\n\n# Units on enabled trial subscriptions, per SKU. Trial seats are not paid seats.\n$trial = @{}\nGet-MgDirectorySubscription -All -ErrorAction Stop |\n  Where-Object { $_.IsTrial -and $_.Status -eq \'Enabled\' } |\n  ForEach-Object { $trial["$($_.SkuId)"] += $_.TotalLicenses }\n\n$report = Get-MgSubscribedSku -All |\n  Where-Object { $_.AppliesTo -eq \'User\' } |\n  ForEach-Object {\n    $trialUnits = [int]$trial["$($_.SkuId)"]\n    $paidEnabled = $_.PrepaidUnits.Enabled - $trialUnits\n    [pscustomobject]@{\n      Sku           = $_.SkuPartNumber\n      Status        = $_.CapabilityStatus\n      Enabled       = $_.PrepaidUnits.Enabled\n      TrialUnits    = $trialUnits\n      Assigned      = $_.ConsumedUnits\n      Unassigned    = $paidEnabled - $_.ConsumedUnits\n      Subscriptions = @($_.SubscriptionIds).Count\n      Check         = if ($_.PrepaidUnits.Enabled -ge 10000) { \'Probably a free SKU\' }\n    }\n  } |\n  Where-Object { $_.Unassigned -gt 0 } |\n  Sort-Object Unassigned -Descending\n\n$report | Format-Table -AutoSize -Wrap\n$report | Export-Csv .\\unassigned-licenses.csv -NoTypeInformation',
      },
      {
        type: "p",
        text: [
          { strong: "Enabled" },
          " is ",
          { strong: "prepaidUnits.enabled" },
          ". ",
          { strong: "TrialUnits" },
          " adds up ",
          { strong: "totalLicenses" },
          " for subscriptions where ",
          { strong: "isTrial" },
          " is true and the status is Enabled, because a trial seat is not a paid seat. ",
          { strong: "Assigned" },
          " is ",
          { strong: "consumedUnits" },
          ", the number of licenses that have been assigned, directly or through a group. ",
          { strong: "Unassigned" },
          " is Enabled minus TrialUnits minus Assigned. Only SKUs with ",
          { strong: "appliesTo" },
          " User are listed, because Microsoft says only SKUs with target class User are assignable. subscribedSkus supports only $select and no $filter, so the script filters in PowerShell.",
        ],
      },
      {
        type: "h2",
        id: "what-the-script-catches",
        text: "What the script catches and what it misses",
      },
      {
        type: "table",
        caption: "Coverage of the unassigned licenses script",
        head: ["Case", "What the script does", "What to do"],
        rows: [
          [
            ["Paid user SKU with more enabled units than assigned units"],
            ["Lists it with the gap in the Unassigned column"],
            [
              "Check the subscription's reduction window before you act. Keep enough seats for planned joiners.",
            ],
          ],
          [
            ["Units on an enabled trial subscription"],
            [
              "Subtracts them, using isTrial and status from the subscriptions list",
            ],
            ["Confirm in Billing > Your products with the Trial filter."],
          ],
          [
            ["Free user SKUs such as FLOW_FREE"],
            [
              "Lists them. The Check column flags 10,000 or more enabled units as a probably free SKU",
            ],
            [
              "Leave free SKUs out of a paid-seat review. The threshold is a hint, not proof.",
            ],
          ],
          [
            ["Company-level SKUs (appliesTo Company)"],
            ["Skips them"],
            ["Nothing to reclaim. They are not assigned to users."],
          ],
          [
            ["One product on several subscriptions"],
            [
              "Shows the number of subscriptions, but the gap is for the whole SKU",
            ],
            [
              "Open each subscription in Your products. The gap does not say which one you can reduce.",
            ],
          ],
          [
            ["Suspended, warning and locked-out units"],
            ["Does not count them. They are separate from enabled units"],
            [
              "Read prepaidUnits.warning, suspended and lockedOut on the SKU when you need them.",
            ],
          ],
          [
            ["SKU with more assignments than enabled units, after trial units"],
            [
              "Does not list it, because the gap is not positive. That also hides a SKU whose assignments exceed enabled units minus trial units",
            ],
            [
              "Check the subscription status. The SKU might be in a grace period or suspended.",
            ],
          ],
          [
            ["Seats held by disabled or inactive users"],
            ["Not caught. They count as assigned"],
            ["Use the guides on disabled accounts and inactive users."],
          ],
          [
            ["Assignment errors and planned joiners"],
            ["Not caught. The script cannot see them"],
            [
              "Open the product's Errors & Issues tab and check onboarding plans.",
            ],
          ],
          [
            ["Several tenants (MSP)"],
            ["Reads one tenant per run"],
            [
              "Run it once per tenant with Connect-MgGraph -TenantId, or use a portfolio view.",
            ],
          ],
        ],
      },
      {
        type: "h2",
        id: "the-steps",
        text: "The method at a glance",
      },
      {
        type: "steps",
        items: [
          {
            title: "Read purchased and assigned for each product.",
            body: [
              "Use the admin center for a quick look, or Microsoft Graph for a record you can repeat.",
            ],
          },
          {
            title: "Remove rows that are not paid seats.",
            body: [
              "Company-level SKUs, free products and trial units are not seats you can take out of a renewal.",
            ],
          },
          {
            title: "Match each product to its subscriptions.",
            body: [
              "One product can sit on several subscriptions with different terms.",
            ],
          },
          {
            title: "Look for a reason to keep the seats.",
            body: [
              "Check assignment errors and planned joiners before you call a seat spare.",
            ],
          },
          {
            title: "Check whether you can reduce, and by when.",
            body: [
              "Check the purchase channel, billing account type and change date for the subscription.",
            ],
          },
        ],
      },
      {
        type: "h2",
        id: "unassigned-vs-inactive",
        text: "Unassigned is not the same as inactive",
      },
      {
        type: "p",
        text: [
          "Both problems cost money, but they sit in different places and have different owners, so keep them in separate lists.",
        ],
      },
      {
        type: "table",
        caption:
          "Unassigned seats compared with licenses assigned to inactive users",
        head: ["", "Unassigned seat", "Assigned to an inactive user"],
        rows: [
          [
            ["What it is"],
            ["Purchased capacity that is not assigned to any user."],
            [
              "A seat that someone holds but no longer uses, or an account that is disabled.",
            ],
          ],
          [
            ["Where you see it"],
            [
              "In the seat counts for each product: purchased against assigned.",
            ],
            [
              "In per-user data such as assigned licenses, enabled state and last sign-in.",
            ],
          ],
          [
            ["First action"],
            [
              "Check whether you can remove the seat from the subscription. Keep enough seats for existing assignments and planned demand.",
            ],
            [
              "Confirm with the account owner, then unassign the license. That frees a seat but does not lower what you buy.",
            ],
          ],
          [
            ["Who acts"],
            [
              "Someone with a billing role. For an MCA billing account that is a billing account or billing profile owner or contributor, and for MOSA at least Billing Administrator.",
            ],
            [
              "Someone who can unassign licenses: at least a License Administrator or User Administrator.",
            ],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "The two lists connect at one point. Microsoft says that if you unassign licenses and do not plan to reassign them, you should consider removing them from the subscription so you are not paying for more licenses than you need. Reclaiming an assignment can free a seat while the purchased quantity stays the same.",
        ],
      },
      {
        type: "h2",
        id: "admin-center",
        text: "Read the counts in the Microsoft 365 admin center",
      },
      {
        type: "steps",
        items: [
          {
            title: "Open the product.",
            body: [
              "In the Microsoft 365 admin center, go to ",
              { strong: "Billing > Licenses" },
              " and open the Subscriptions tab. Find the product and read its available count. Select the product to review assignments.",
            ],
          },
          {
            title: "Read how each assignment is listed.",
            body: [
              "A direct assignment lists the user. A group assignment lists only the group name, so open ",
              { strong: "Teams & groups > Active teams & groups" },
              " to see who receives the license through it. Do not count rows to get the assigned total.",
            ],
          },
          {
            title: "Check the subscription in Your products.",
            body: [
              "The Licenses page might add up all subscriptions for the same product name. Microsoft's example is one subscription with five licenses and another with eight, shown as 13 on the Licenses page. The ",
              { strong: "Billing > Your products" },
              " page shows a row for each subscription.",
            ],
          },
        ],
      },
      {
        type: "p",
        text: [
          "To export the counts or repeat the same check across SKUs, use Microsoft Graph.",
        ],
      },
      { type: "h2", id: "microsoft-graph", text: "What the Graph fields mean" },
      {
        type: "p",
        text: [
          "The subscribedSkus call returns the commercial subscriptions your organization has acquired. On each subscribedSku, ",
          { strong: "consumedUnits" },
          " is the number of licenses that have been assigned, and ",
          { strong: "prepaidUnits" },
          " holds the number and status of prepaid licenses. The call supports only the $select query parameter. The subscriptions call adds what subscribedSkus leaves out: whether a subscription is a trial.",
        ],
      },
      {
        type: "code",
        label: "Microsoft Graph v1.0 requests behind the script",
        code: "GET https://graph.microsoft.com/v1.0/subscribedSkus?$select=skuId,skuPartNumber,appliesTo,capabilityStatus,consumedUnits,prepaidUnits,subscriptionIds\n\nGET https://graph.microsoft.com/v1.0/directory/subscriptions?$select=skuId,isTrial,status,totalLicenses,nextLifecycleDateTime",
      },
      { type: "p", text: ["Read these fields together:"] },
      {
        type: "list",
        items: [
          [
            { strong: "prepaidUnits.enabled" },
            " is the number of units enabled for the active subscription of the SKU. Start with it as the active unit count, then take out trial units and free SKUs before treating it as paid seats.",
          ],
          [
            { strong: "consumedUnits" },
            " is the assigned count. Enabled minus assigned is the gap. A negative gap means assignments exceed enabled units. Check the subscription status and leave that SKU out of your reduction count.",
          ],
          [
            { strong: "prepaidUnits.warning, suspended and lockedOut" },
            " are separate counts for units in an expired, canceled or locked-out subscription. Suspended units cannot be assigned. Keep them out of the gap and look at them on their own.",
          ],
          [
            { strong: "appliesTo" },
            " is User or Company, and only SKUs with target class User are assignable. A Company SKU can show no assignments without being a spare seat.",
          ],
          [
            { strong: "subscriptionIds" },
            " lists all subscription IDs associated with the SKU. More than one means the gap spans several subscriptions.",
          ],
          [
            { strong: "nextLifecycleDateTime" },
            " on a subscription is when it moves to its next state if it is not renewed. It describes a lifecycle change, not a seat reduction deadline, so check the billing page or your partner for that date.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "To map skuPartNumber values such as ",
          { strong: "SPE_E5" },
          " (Microsoft 365 E5), ",
          { strong: "SPE_E3" },
          " (Microsoft 365 E3), ",
          { strong: "ENTERPRISEPACK" },
          " (Office 365 E3) or ",
          { strong: "SPB" },
          " (Microsoft 365 Business Premium) to product names, use Microsoft's ",
          {
            text: "product names and service plan identifiers reference",
            href: "https://learn.microsoft.com/en-us/entra/identity/users/licensing-service-plan-reference",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "before-you-reduce",
        text: "What to check before you reduce seats",
      },
      {
        type: "list",
        items: [
          [
            { strong: "Free, company and trial products." },
            " Exclude company-level capacity SKUs such as WINDOWS_STORE and free user SKUs such as FLOW_FREE. In Your products, use the Trial filter to identify trial subscriptions.",
          ],
          [
            { strong: "Several subscriptions for one product." },
            " An unassigned count for a SKU does not identify which subscription you can reduce. Open each subscription on Your products and confirm its quantity, term and change options. Make sure the combined capacity you keep covers current assignments and planned demand.",
          ],
          [
            { strong: "Assignment errors." },
            ' Open the product\'s Errors & Issues tab. Microsoft lists users who did not receive a license and the reason, and "No available licenses for the selected product" is one of the common reasons. If people are waiting for seats, the count you read is not spare capacity.',
          ],
          [
            { strong: "Planned joiners." },
            " Check onboarding, pending group assignments and expected demand before settling on a new seat count.",
          ],
          [
            { strong: "How you bought the subscription." },
            " If you bought through a Microsoft representative, contact them to reduce the count. If you bought through a Cloud Solution Provider (CSP), look for Reseller under Purchase channel and ask the partner to confirm the quantity they can reduce and the deadline. For new commerce subscriptions, Microsoft generally allows reductions within seven days of initial purchase, renewal or the addition of the seats being reduced. For a prepaid subscription activated with a product key, renew with a key for fewer licenses. For a self-service purchase subscription bought by a user in your organization, you cannot assign or unassign licenses until you take over the subscription.",
          ],
          [
            { strong: "Your role." },
            " Removing licenses needs a billing role, not only a license role. For an MCA billing account, you must be a billing account or billing profile owner or contributor. For MOSA, you must be at least a Billing Administrator.",
          ],
        ],
      },
      {
        type: "h2",
        id: "can-you-reduce",
        text: "Check whether you can reduce, and by when",
      },
      {
        type: "p",
        text: [
          "Microsoft blocks a reduction when all licenses are assigned. Confirm the quantity you can remove for the specific subscription and check ",
          {
            text: "Billing > Billing accounts",
            href: "https://learn.microsoft.com/en-us/microsoft-365/commerce/manage-billing-accounts#view-my-billing-accounts",
          },
          " for its billing account type. The subscription details show when a change can take effect. For a reseller purchase, confirm that date with the partner.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "MCA billing account." },
            " You can only remove licenses within seven days of buying or renewing the subscription, or within seven days of buying more licenses during the term to reduce the number of licenses you bought, and recurring billing must be on. If the window is closed, the subscription details page lists the date when your plan changes take effect, and a reduction after the seven days appears on the first invoice after the renewal date.",
          ],
          [
            { strong: "MOSA billing account." },
            " Select Remove licenses on the subscription details page and enter the new total. Microsoft says the previous charge for the original number of licenses is deducted on your next invoice, with a prorated charge for the time at the original count and a charge for the new count.",
          ],
          [
            { strong: "Prepaid subscription." },
            " Renew with a product key for the smaller quantity. Reduce assignments to fit that quantity before extending the subscription with the new key.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "To reduce, select the subscription on ",
          { strong: "Billing > Your products" },
          " (or ",
          { strong: "Subscriptions" },
          " in the Simplified view), select ",
          { strong: "Remove licenses" },
          ", and enter the total you want to keep. Turning off recurring billing leaves the subscription active until it expires and clears existing scheduled changes.",
        ],
      },
      {
        type: "h2",
        id: "licensemeter-part",
        text: "Where LicenseMeter fits",
      },
      {
        type: "p",
        text: [
          "LicenseMeter's ",
          {
            text: "Microsoft 365 connector",
            href: "/connectors/microsoft",
          },
          " is read-only. It reads purchased and assigned SKU counts through the LicenseAssignment.Read.All permission, and it does not change your tenant on its own. The ",
          { strong: "Unassigned paid seats" },
          " finding means purchased capacity exceeds assignments, and the documentation asks you to check planned onboarding and contract reduction dates. Findings are review candidates, not instructions.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "The check." },
            " LicenseMeter skips catalog-identified free and capacity SKUs. When enabled trial quantities are available, it subtracts them from enabled units before subtracting assignments. This finding uses subscription inventory and assignment counts.",
          ],
          [
            { strong: "The inventory." },
            " Licenses & prices shows your inventory and the price book. Enter your contract price per seat and check price coverage before sharing an estimate.",
          ],
          [
            { strong: "Per-product numbers." },
            " The list_licenses tool on the read-only MCP server (Pro and MSP) returns purchased, assigned and unused seats for each Microsoft 365 product, with the monthly price and the monthly cost of unused seats.",
          ],
          [
            { strong: "CSV imports." },
            " A directory imported from CSV does not establish the number of purchased seats, so it does not produce this finding. Use the live connector for it.",
          ],
          [
            { strong: "The decision date." },
            " The renewal calendar records a contract and its notice period as a planning step. It does not submit a cancellation or change the agreement, and an estimate is not a guaranteed refund.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "The read-only Microsoft 365 scan and the Unassigned paid seats finding are included on the Free plan. See ",
          {
            text: "pricing",
            href: "/pricing",
          },
          ", the ",
          {
            text: "detection rules",
            href: "https://docs.licensemeter.com/findings/rules/",
          },
          " and ",
          {
            text: "Licenses and prices",
            href: "https://docs.licensemeter.com/licenses-and-prices/",
          },
          ". For the regular check of counts, assignment method and ownership, see ",
          {
            text: "how to manage Microsoft 365 licenses",
            href: "/blog/manage-microsoft-365-licenses",
          },
          ".",
        ],
      },
      { type: "h2", id: "faq", text: "Frequently asked questions" },
      {
        type: "list",
        items: [
          [
            {
              strong:
                "How can I find unused Microsoft 365 licenses across a tenant and check which ones can be reclaimed?",
            },
            " Start with the seats nobody holds: the script at the top of this guide lists every user-assignable SKU whose enabled units, minus trial units, exceed its assigned units. Then check the seats that are assigned but not used, which are licenses on ",
            {
              text: "disabled accounts",
              href: "/blog/remove-license-from-disabled-user",
            },
            ", on ",
            {
              text: "inactive users",
              href: "/blog/find-inactive-users-microsoft-365",
            },
            " and on ",
            {
              text: "licensed guests",
              href: "/blog/find-licensed-guest-users-microsoft-365",
            },
            ". Reclaiming an assignment frees a seat. It lowers your bill only when the subscription quantity is reduced under Billing > Your products, or through your reseller, and that is limited by your billing account type and reduction window.",
          ],
          [
            { strong: "Does an unassigned license cost money?" },
            " Yes, if the seat is part of a subscription you pay for. Microsoft advises removing licenses you do not plan to reassign so you are not paying for more than you need. When you can do that depends on your billing account type.",
          ],
          [
            {
              strong:
                "Why does the Licenses page show a different total than Your products?",
            },
            " The Licenses page might add up all subscriptions for the same product name, while Your products shows a row for each subscription.",
          ],
          [
            {
              strong:
                "Why does a product show many enabled units and none assigned?",
            },
            " Check appliesTo and the product name. WINDOWS_STORE is a company-level SKU and FLOW_FREE is a free user SKU. Both can show large enabled counts that should be excluded from a paid-seat review. The script skips company SKUs and flags 10,000 or more enabled units in its Check column, which is in the CSV even when your console hides it.",
          ],
          [
            { strong: "Can I reduce below the number of assigned licenses?" },
            " No. Microsoft says you cannot reduce the number of licenses if all of them are assigned to users. If you need to free seats, review how assignments are granted and what access users would lose before unassigning any.",
          ],
          [
            {
              strong: "Is a license on a disabled account an unassigned seat?",
            },
            " It counts as an assigned seat until its license is removed. See ",
            {
              text: "how to remove licenses from disabled Microsoft 365 users",
              href: "/blog/remove-license-from-disabled-user",
            },
            ". Once removed, it becomes an unassigned seat.",
          ],
          [
            {
              strong:
                "Do I need the beta Graph cmdlets to read license counts?",
            },
            " No. subscribedSkus and the subscriptions list are both in Microsoft Graph v1.0, with Get-MgSubscribedSku and Get-MgDirectorySubscription in the v1.0 module. The script uses no beta endpoint.",
          ],
          [
            { strong: "Does the script change anything in my tenant?" },
            " No. It reads SKUs and subscriptions and writes a CSV on your machine. Assigning, removing or reducing licenses are separate steps.",
          ],
        ],
      },
      {
        type: "h2",
        id: "no-script-licensemeter-free",
        text: "No script: the same check with the LicenseMeter Free plan",
      },
      {
        type: "p",
        text: [
          "If you would rather not write, schedule and maintain this script, the LicenseMeter Free plan runs the same check without one. Connect a Microsoft 365 tenant read-only with admin consent, and the nightly sync reads purchased and assigned seat counts through the LicenseAssignment.Read.All permission. It produces the ",
          {
            text: "Unassigned paid seats",
            href: "/waste/unassigned-microsoft-365-licenses",
          },
          " finding, skips catalog-identified free and capacity SKUs and subtracts enabled trial quantities when they are available. Enter your contract price per seat under Licenses & prices to price the gap, and export the result as PDF or CSV. For recurring reviews, see ",
          {
            text: "the guide to PowerShell license audits",
            href: "/blog/powershell-license-audit-enough",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "Free has no time limit, needs no card and has no seat or tenant limit. You can connect as many tenants as you like, and the portfolio view across client tenants is included, so an MSP can compare client tenants side by side without a paid plan. Free comes without support. Pro and MSP add email support, a signed DPA and optional one-click ",
          {
            text: "Reclaim",
            href: "https://docs.licensemeter.com/findings/reclaim/",
          },
          ". See ",
          { text: "the plans", href: "/pricing" },
          " and ",
          { text: "how MSPs use the portfolio", href: "/msp" },
          ". To compare LicenseMeter with the admin center and other tools, see ",
          {
            text: "Microsoft 365 license management tools, compared with prices",
            href: "/compare/best-microsoft-365-license-management-tools",
          },
          ".",
        ],
      },
      { type: "h2", id: "sources", text: "Sources" },
      {
        type: "p",
        text: [
          "Microsoft pages were read between 2026-12-21 and 2026-12-22. Microsoft can change them, so check the current version before you rely on a detail.",
        ],
      },
      {
        type: "list",
        items: [
          [
            {
              text: "subscribedSku resource type",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/subscribedsku?view=graph-rest-1.0",
            },
            ", ",
            {
              text: "licenseUnitsDetail resource type",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/licenseunitsdetail?view=graph-rest-1.0",
            },
            " and ",
            {
              text: "List subscribedSkus",
              href: "https://learn.microsoft.com/en-us/graph/api/subscribedsku-list?view=graph-rest-1.0",
            },
            ": consumedUnits, prepaidUnits and its status counts, appliesTo, subscriptionIds, the permission and $select.",
          ],
          [
            {
              text: "Get-MgSubscribedSku",
              href: "https://learn.microsoft.com/en-us/powershell/module/microsoft.graph.identity.directorymanagement/get-mgsubscribedsku",
            },
            ": the v1.0 PowerShell cmdlet and its -All parameter.",
          ],
          [
            {
              text: "List subscriptions",
              href: "https://learn.microsoft.com/en-us/graph/api/directory-list-subscriptions?view=graph-rest-1.0",
            },
            ", ",
            {
              text: "companySubscription resource type",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/companysubscription?view=graph-rest-1.0",
            },
            " and ",
            {
              text: "Get-MgDirectorySubscription",
              href: "https://learn.microsoft.com/en-us/powershell/module/microsoft.graph.identity.directorymanagement/get-mgdirectorysubscription",
            },
            ": isTrial, status, totalLicenses, nextLifecycleDateTime, Organization.Read.All and the cmdlet.",
          ],
          [
            {
              text: "Look up current licenses in the Microsoft 365 admin center",
              href: "https://learn.microsoft.com/en-us/intune/fundamentals/licensing/assign-licenses#look-up-current-licenses",
            },
            " shows where to find available licenses.",
          ],
          [
            {
              text: "Assign or unassign licenses for users in the Microsoft 365 admin center",
              href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/assign-licenses-to-users?view=o365-worldwide",
            },
            ": the Licenses page, how direct and group assignments are listed, the aggregate total, Errors & Issues, subscription ownership and removing unused licenses.",
          ],
          [
            {
              text: "Buy or remove licenses for a Microsoft business subscription",
              href: "https://learn.microsoft.com/en-us/microsoft-365/commerce/buy-licenses?view=o365-worldwide",
            },
            " covers billing roles, the assigned-licenses limit, the MCA window, MOSA and prepaid purchases, resellers and trial subscriptions.",
          ],
          [
            {
              text: "Manage customer subscriptions in Partner Center",
              href: "https://learn.microsoft.com/en-us/partner-center/customers/create-a-new-subscription#increase-or-decrease-licenses-in-new-commerce-license-based-subscriptions",
            },
            " covers seat reductions for CSP new commerce subscriptions.",
          ],
          [
            {
              text: "Manage recurring billing in the Microsoft 365 admin center",
              href: "https://learn.microsoft.com/en-us/microsoft-365/commerce/renew-your-subscription?view=o365-worldwide",
            },
            ": what turning off recurring billing does.",
          ],
          [
            {
              text: "LicenseMeter detection rules",
              href: "https://docs.licensemeter.com/findings/rules/",
            },
            ", ",
            {
              text: "Licenses and prices",
              href: "https://docs.licensemeter.com/licenses-and-prices/",
            },
            ", ",
            {
              text: "renewal calendar",
              href: "https://docs.licensemeter.com/renewals/",
            },
            ", ",
            {
              text: "MCP server",
              href: "https://docs.licensemeter.com/mcp/",
            },
            ", the ",
            {
              text: "unassigned seats page",
              href: "/waste/unassigned-microsoft-365-licenses",
            },
            " and ",
            {
              text: "pricing",
              href: "/pricing",
            },
            ": product behavior and plan availability, read on 2026-12-21.",
          ],
        ],
      },
    ],
  },
  {
    slug: "manage-microsoft-365-licenses",
    title: "How to manage Microsoft 365 licenses: assign, check, remove",
    seoTitle: "How to manage Microsoft 365 and Office 365 licenses",
    seoDescription:
      "Assign, check and remove Microsoft 365 and Office 365 licenses in the admin center. Step by step, with a monthly routine, error fixes and seat rules.",
    description:
      "Manage Microsoft 365 licenses in the admin center under Billing > Licenses: assign them, then check seat counts, assignment errors and ownership every month.",
    excerpt:
      "To manage Microsoft 365 licenses, open Billing > Licenses in the Microsoft 365 admin center, select a product, and assign licenses to users or groups or unassign them when someone no longer needs one. Then repeat a short check once a month: compare purchased and assigned seats, clear assignment errors and confirm who owns each product.",
    publishedOn: "2026-12-06",
    updatedOn: "2027-01-02",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "Keep the seat counts in view between checks",
      body: "LicenseMeter's read-only Microsoft 365 connector reads assigned licenses and purchased versus assigned seat counts, and flags paid seats that nobody holds or that sit on disabled accounts.",
      primary: {
        label: "See unassigned paid seats",
        href: "/waste/unassigned-microsoft-365-licenses",
      },
      secondary: {
        label: "Read the Microsoft 365 connector docs",
        href: "https://docs.licensemeter.com/connectors/microsoft/",
      },
    },
    body: [
      {
        type: "p",
        text: [{ strong: "Last updated: 2027-01-02." }],
      },
      {
        type: "p",
        text: [
          "You manage Microsoft 365 licenses in the Microsoft 365 admin center. Go to ",
          { strong: "Billing > Licenses" },
          ", select a product and choose ",
          { strong: "Assign licenses" },
          " to give it to users or groups, or select users or groups and choose ",
          { strong: "Unassign licenses" },
          " to free their seats. To change licenses for specific people instead of one product, open ",
          { strong: "Users > Active users" },
          " and use ",
          { strong: "Licenses and Apps" },
          " on one user or ",
          { strong: "Manage product licenses" },
          " across selected users. Microsoft says to use group assignment when you license a large number of users.",
        ],
      },
      {
        type: "p",
        text: [
          "The rest of this guide is a routine for keeping assignments, seat counts and ownership correct, not a cleanup. When the check shows a larger problem, switch to the guide for that job: ",
          {
            text: "find unused Microsoft 365 licenses",
            href: "/blog/find-unused-microsoft-365-licenses",
          },
          " to look for waste, ",
          {
            text: "prepare a license review before renewal",
            href: "/blog/microsoft-365-license-review-before-renewal",
          },
          " to plan seat reductions, or the ",
          {
            text: "license audit and reclamation checklist",
            href: "/blog/license-audit-reclamation-checklist",
          },
          " for a tenant-wide cleanup.",
        ],
      },
      {
        type: "h2",
        id: "the-routine",
        text: "The monthly routine at a glance",
      },
      {
        type: "steps",
        items: [
          {
            title: "Count seats for each product.",
            body: [
              "Write down the purchased and assigned numbers and the subscription status.",
            ],
          },
          {
            title: "Check how each license is assigned.",
            body: [
              "Direct and group-based assignments are listed differently, and an overlap between them can conflict.",
            ],
          },
          {
            title: "Clear assignment errors.",
            body: [
              "Open Errors & issues for each product, fix the cause, then reprocess.",
            ],
          },
          {
            title: "Review joiners, movers and leavers.",
            body: [
              "Check usage location, the order of group changes and what a license removal affects.",
            ],
          },
          {
            title: "Confirm ownership.",
            body: [
              "Check who may change assignments, who owns each subscription and who confirms that a product is still needed.",
            ],
          },
          {
            title: "Change the seat count only when you can.",
            body: [
              "Buying and removing licenses follows the rules of your billing account, then you compare the counts again.",
            ],
          },
        ],
      },
      {
        type: "h2",
        id: "count-seats",
        text: "Count seats for each product",
      },
      {
        type: "p",
        text: [
          "Start with the numbers. In the Microsoft 365 admin center, open ",
          { strong: "Billing > Licenses" },
          ". Microsoft says this page might show an aggregate total for all subscriptions of the same product name, so the total can differ from the ",
          { strong: "Your products" },
          " page, which has a row for each subscription. If a number looks wrong, compare both pages before you change anything.",
        ],
      },
      {
        type: "p",
        text: [
          "For a record you can repeat, read the subscribed SKUs from Microsoft Graph. In the subscribedSku resource, ",
          { strong: "consumedUnits" },
          " is the number of licenses that have been assigned, and ",
          { strong: "prepaidUnits" },
          " holds the number and status of prepaid licenses. The least privileged permission is LicenseAssignment.Read.All, and the call supports only the $select query parameter. In Microsoft Graph PowerShell, the matching cmdlet is Get-MgSubscribedSku.",
        ],
      },
      {
        type: "p",
        text: [
          "For the limits of that permission and how to check an app grant in Entra, see ",
          {
            text: "what LicenseAssignment.Read.All allows",
            href: "/blog/microsoft-graph-licenseassignment-read-all",
          },
          ".",
        ],
      },
      {
        type: "code",
        label:
          "Microsoft Graph request for assigned seats and prepaid unit counts",
        code: "GET https://graph.microsoft.com/v1.0/subscribedSkus?$select=skuPartNumber,consumedUnits,prepaidUnits",
      },
      {
        type: "p",
        text: ["Inside prepaidUnits, read the status counts too:"],
      },
      {
        type: "list",
        items: [
          [
            { strong: "enabled" },
            " is the number of units enabled for the active subscription.",
          ],
          [
            { strong: "warning" },
            " counts units whose subscription has expired and is in its grace period before cancellation.",
          ],
          [
            { strong: "suspended" },
            " counts units that cannot be assigned but can still be reactivated before they are deleted.",
          ],
          [
            { strong: "lockedOut" },
            " counts units locked out because the subscription was canceled.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Keep one row per product and month: purchased, assigned and the status counts. A log turns a single number into a trend, so a sudden change gives you a reason to ask who changed assignments. Take the purchased number from your subscription or billing records. Two scripts that save and compare enabled and assigned counts are in ",
          {
            text: "how to track Microsoft 365 license changes month over month",
            href: "/blog/track-microsoft-365-license-changes",
          },
          ". If assigned seats sit well below purchased seats, see ",
          {
            text: "how to find unassigned Microsoft 365 licenses",
            href: "/blog/find-unassigned-microsoft-365-licenses",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "assignment-method",
        text: "Check how each license is assigned",
      },
      {
        type: "p",
        text: [
          "Microsoft supports two methods. A license assigned to a user is a direct assignment. A license assigned to a security group, mail-enabled group or Microsoft 365 group is group-based licensing. Microsoft's Graph documentation calls direct licensing an alternative to group-based licensing, and its admin center guidance says to use group assignment when you license a large number of users.",
        ],
      },
      {
        type: "p",
        text: [
          "The Licenses page shows the difference. A direct assignment lists the user individually. A group assignment lists the group name instead, and you open ",
          { strong: "Teams & groups > Active teams & groups" },
          " to see which users receive the license through it. Decide for each product which method is the rule, and treat the other as an exception you can name.",
        ],
      },
      {
        type: "p",
        text: [
          "If you want one group per department and a way to compare seats with a budget, read ",
          {
            text: "Microsoft 365 license pools",
            href: "/blog/microsoft-365-license-pools",
          },
          ". Know these limits before you rely on groups:",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "No nested groups." },
            " If you assign licenses to a nested group, only users in the first-level group are assigned licenses.",
          ],
          [
            { strong: "Usage location." },
            " A license cannot be assigned until the user's location is set. For group-based licensing, users without a location inherit the tenant location.",
          ],
          [
            { strong: "Roles." },
            " Assigning to a user needs at least the License Administrator or User Administrator role. Assigning to a group also allows the Groups Administrator role.",
          ],
          [
            { strong: "Batch size." },
            " The admin center assigns licenses to a maximum of 20 groups at a time.",
          ],
        ],
      },
      {
        type: "note",
        title: "Look for overlaps",
        text: [
          "Microsoft's example of a conflict is a user who has Office 365 E1 assigned directly and then receives Office 365 E3 through a group. Its listed fixes are to disable one conflicting plan, remove the redundant direct license, or adjust the group license assignment. The Exchange team has said since January 2023 that these Exchange Online plans can be combined, so check which plans your error names. The steps are in ",
          {
            text: "how to fix MutuallyExclusiveViolation",
            href: "/blog/fix-mutuallyexclusiveviolation-license-assignment",
          },
          ". To read which assignments a user holds, see ",
          {
            text: "how to verify a license was removed after offboarding",
            href: "/blog/verify-license-removal-after-offboarding#check-assignment-source",
          },
          ", which covers licenseAssignmentStates and its assignedByGroup property.",
        ],
      },
      {
        type: "h2",
        id: "assignment-errors",
        text: "Clear assignment errors",
      },
      {
        type: "p",
        text: [
          "Microsoft notes that errors from direct assignment appear immediately, while group-based licensing records the failure on the user object and surfaces it later in the admin portal. That is the reason this check belongs in a monthly routine: a failed group assignment can sit unnoticed.",
        ],
      },
      {
        type: "steps",
        items: [
          {
            title: "Open the errors for each product.",
            body: [
              "Go to ",
              { strong: "Billing > Licenses" },
              ", select the product and open the ",
              { strong: "Errors & issues" },
              " tab. It lists users who have license assignment problems.",
            ],
          },
          {
            title: "Read the error.",
            body: ["Select a user to see what type of error they encountered."],
          },
          {
            title: "Fix the cause, not the symptom.",
            body: [
              "Use the table below. Free a license, adjust a plan or correct the usage location first.",
            ],
          },
          {
            title: "Reprocess.",
            body: [
              "Select the affected user or group and choose ",
              { strong: "Reprocess" },
              ". For groups it works on up to 20 users at a time, and it applies the license again using the current configuration and available licenses.",
            ],
          },
        ],
      },
      {
        type: "table",
        caption: "Common license assignment errors and Microsoft's fixes",
        head: ["Error", "What Microsoft says it means", "Fix"],
        rows: [
          [
            ["Not enough licenses"],
            [
              "There are not enough available licenses for one of the products assigned to the group.",
            ],
            [
              "Buy more licenses, remove unused direct assignments, or free licenses from other groups or users.",
            ],
          ],
          [
            ["Conflicting service plans"],
            [
              "A service plan in one product conflicts with a service plan already assigned through another product.",
            ],
            [
              "Disable one conflicting plan, remove the redundant direct license, or adjust the group license assignment.",
            ],
          ],
          [
            ["Usage location is not allowed"],
            [
              "The user's usage location is missing or set to an unsupported location.",
            ],
            [
              "Set the correct usage location, or remove users in unsupported locations from the licensed group.",
            ],
          ],
          [
            ["Other products depend on this license"],
            [
              "A license or service plan cannot be removed because another assigned product depends on it.",
            ],
            [
              "Remove or reassign the dependent service before you remove the prerequisite.",
            ],
          ],
          [
            ["More than one product on a group"],
            [
              "If one product fails, the other products in that group might not be assigned either.",
            ],
            [
              "Inspect the affected users and find which product caused the failure.",
            ],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "If you script the check, each user's licenseAssignmentStates property returns licenseAssignmentState items with a state and an error for each assignment. The state values are Active, ActiveWithError, Disabled and Error. The error values are CountViolation, MutuallyExclusiveViolation, DependencyViolation, ProhibitedInUsageLocationViolation, UniquenessViolation and Other. For a removal that fails because another product depends on the license, see ",
          {
            text: "how to fix a DependencyViolation error when removing a license",
            href: "/blog/fix-dependencyviolation-license-removal",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "joiners-movers-leavers",
        text: "Review joiners, movers and leavers",
      },
      {
        type: "list",
        items: [
          [
            { strong: "Joiners." },
            " Set the usage location when you create the account, so the license can be assigned. If the license comes from a group, add the user to the right group.",
          ],
          [
            { strong: "Movers." },
            " When a user moves between licensed groups, add them to the destination group first, confirm the new license on their Licenses page, and only then remove them from the original group. Removing them first can cause a brief loss of access to licensed services while group-based licensing finishes processing.",
          ],
          [
            { strong: "Leavers." },
            " Removing a license is not instant cleanup, and it does not block sign-in on its own. Exchange Online data associated with the account is held for 30 days after the license is removed; after that grace period the data is deleted and cannot be recovered. Microsoft adds that the data is linked to the retention policy, and content that matches retention labels is retained for discovery. Once the license is removed, the mailbox is no longer searchable with eDiscovery tools such as Content Search or eDiscovery (Premium), while files in OneDrive for Business are not deleted unless the user account is deleted or removed through Active Directory synchronization. If the person still has Microsoft 365 apps installed, they see Unlicensed Product and activation errors. Block sign-in and check holds, retention and eDiscovery needs before removing a license. The steps are in ",
            {
              text: "how to remove licenses from disabled Microsoft 365 users",
              href: "/blog/remove-license-from-disabled-user",
            },
            ", and ",
            {
              text: "how to verify a license was removed after offboarding",
              href: "/blog/verify-license-removal-after-offboarding",
            },
            " covers the check afterwards.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "If a leaver's mailbox becomes a shared mailbox, see ",
          {
            text: "whether a Microsoft 365 shared mailbox needs a license",
            href: "/blog/shared-mailbox-license",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "If licenses come through groups and you want group owners to confirm membership on a schedule, Microsoft Entra access reviews can do that. They require Microsoft Entra ID Governance or Microsoft Entra Suite for your member users, though capabilities previously generally available in Microsoft Entra ID P2 still operate on P2. ",
          {
            text: "Using Entra access reviews for license cleanup",
            href: "/blog/entra-access-reviews-license-cleanup",
          },
          " covers what they review and what they leave out.",
        ],
      },
      {
        type: "h2",
        id: "ownership",
        text: "Confirm who owns what",
      },
      {
        type: "p",
        text: [
          "Ownership has three parts. Check each one every month, because people change roles faster than licenses change.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Who can change assignments." },
            " Microsoft requires at least a License Administrator or User Administrator to assign licenses to users, and also allows Groups Administrator for group-based licensing. Review the list of people who hold those roles, and remove anyone who no longer needs them.",
          ],
          [
            { strong: "Who owns the subscription." },
            " Microsoft says you cannot assign or unassign licenses for a self-service purchase subscription that a user in your organization bought, until you take over the purchase or trial subscription. If you bought a subscription through a reseller such as a Cloud Solution Provider partner, the admin center's Buy licenses and Remove licenses buttons are unavailable and you contact your partner to buy more licenses.",
          ],
          [
            { strong: "Who confirms the need." },
            " Name one business owner for each product who answers whether the seats are still needed. Write the name next to the product in your monthly log.",
          ],
        ],
      },
      {
        type: "h2",
        id: "seat-count",
        text: "Change the seat count only when you can",
      },
      {
        type: "p",
        text: [
          "Unassigning a license does not lower what you buy. Microsoft's advice is to consider removing licenses from the subscription if you do not plan to reassign them. Two rules decide what is possible:",
        ],
      },
      {
        type: "list",
        items: [
          [
            "You cannot reduce the number of licenses if all of them are assigned to users. Unassign first, then remove from the subscription.",
          ],
          [
            "Your billing account type sets when you can reduce seats. On a Microsoft Customer Agreement (MCA) billing account, you can only remove licenses within seven days of buying or renewing your subscription, or within seven days of buying additional licenses mid-term, and recurring billing must be turned on; after that window, the subscription details page lists when plan changes take effect and reductions appear on the first invoice after renewal. On a Microsoft Online Subscription Agreement (MOSA) billing account, you can remove licenses on Your products (or Subscriptions in Simplified view) and Microsoft adjusts the next invoice with prorated charges. On a prepaid subscription activated with a product key, you cannot remove licenses directly and instead renew with a product key for fewer seats.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Buying and removing licenses needs a billing role, not only a license role: for a Microsoft Customer Agreement, a billing account or billing profile owner or contributor, and for a Microsoft Online Subscription Agreement, at least Billing Administrator. If you bought through a Microsoft representative, contact them to change the count. To find the date you can still reduce seats, follow ",
          {
            text: "the renewal review",
            href: "/blog/microsoft-365-license-review-before-renewal#real-deadline",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "licensemeter-part",
        text: "Where LicenseMeter fits",
      },
      {
        type: "p",
        text: [
          "LicenseMeter does not replace the admin center for this routine. Its ",
          {
            text: "Microsoft 365 connector",
            href: "/connectors/microsoft",
          },
          " is read-only and reads directory users and assigned licenses, plus purchased and assigned SKU counts through the LicenseAssignment.Read.All permission. Managed and bring-your-own connections refresh on a schedule and on request. LicenseMeter never changes your tenant on its own, and its findings are review candidates, not instructions.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Seat counts." },
            " The Unassigned paid seats finding flags purchased capacity that exceeds assignments, and Licenses & prices shows the inventory. Check ",
            { strong: "Last synced" },
            " on Overview before you compare it with the admin center.",
          ],
          [
            { strong: "Leaver licenses." },
            " The Disabled account still licensed finding lists disabled accounts that keep a paid assignment.",
          ],
          [
            { strong: "Ownership." },
            " An Admin can set an assignee, a due date, a ticket link and notes on a finding, and after an approved change the next sync resolves the finding when the condition is gone.",
          ],
          [
            { strong: "Assignment errors." },
            " They are not among LicenseMeter's detection rules, so keep that step in the Microsoft 365 admin center.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Scans, findings, reports and generated PowerShell scripts are included on the Free plan. On the Pro and MSP plans, an Owner can optionally connect ",
          {
            text: "one-click reclaim",
            href: "https://docs.licensemeter.com/findings/reclaim/",
          },
          " through a separate opt-in app with approval and a 14-day undo, while the core Microsoft 365 connector stays read-only. Reclaim removes only licenses assigned directly to a user: it skips any license assigned through a group, even when it is also assigned directly, and the review links to the group in Microsoft Entra and shows its type with guidance for dynamic, on-premises, role-assignable and mail-enabled groups. See ",
          {
            text: "pricing",
            href: "/pricing",
          },
          ", the ",
          {
            text: "detection rules",
            href: "https://docs.licensemeter.com/findings/rules/",
          },
          " and the ",
          {
            text: "remediation workflow",
            href: "https://docs.licensemeter.com/findings/workflow/",
          },
          " for details.",
        ],
      },
      {
        type: "h2",
        id: "faq",
        text: "Frequently asked questions",
      },
      {
        type: "list",
        items: [
          [
            { strong: "How do I manage Microsoft Office licenses?" },
            " The desktop apps in a Microsoft 365 subscription are Microsoft 365 Apps, and Microsoft says to assign licenses to users before you deploy them, so the assignments in this guide cover them. Each license covers up to five desktops, five tablets and five mobile devices and activates automatically without product keys as long as the device connects to the internet at least once every 30 days. If you remove a user's license, their installations enter reduced functionality mode, where documents can only be viewed and printed. Volume licensed versions of Office, such as Office LTSC, use Key Management Service (KMS), Multiple Activation Key (MAK) or Active Directory-based activation instead; KMS and MAK keys are under Billing > Your products > Volume licensing > View downloads and keys, which requires the VL Administrator or Product keys reader role.",
          ],
          [
            { strong: "Are Office 365 licenses managed in a different place?" },
            " No. Office 365 plans such as Office 365 E3 are separate products from Microsoft 365 plans, but you assign and unassign them in the same Microsoft 365 admin center, under Billing > Licenses or Users > Active users. The exception is a self-service purchase by a user: an admin has to take it over first.",
          ],
          [
            { strong: "How often should I run this routine?" },
            " Monthly works for most tenants. It is often enough to catch group assignment errors, which surface later than direct ones, and short enough to stay a routine. Shorten the interval if you onboard or offboard many people.",
          ],
          [
            { strong: "Should I assign licenses directly or through groups?" },
            " Microsoft says to use group assignment for a large number of users. Use direct assignment for exceptions you can name, and remember that nested groups are not supported.",
          ],
          [
            {
              strong:
                "Why does the Licenses page show a different total than Your products?",
            },
            " The Licenses page can add up all subscriptions for the same product name, while Your products shows a row for each subscription.",
          ],
          [
            { strong: "Why is a user in a licensed group still unlicensed?" },
            " Open the product's Errors & issues tab. Group assignment failures are recorded on the user object and surface later, and the usual causes are too few licenses, conflicting service plans and a missing or unsupported usage location.",
          ],
          [
            { strong: "Does unassigning a license reduce my bill?" },
            " No. It frees the seat for someone else. To pay for fewer seats, remove licenses from the subscription while your billing account allows it.",
          ],
        ],
      },
      {
        type: "h2",
        id: "sources",
        text: "Sources",
      },
      {
        type: "p",
        text: [
          "Microsoft pages were read on 2026-12-06, except the Microsoft 365 Apps and volume licensing pages, which were read on 2026-12-16. The assignment page was read again on 2027-01-02. Microsoft can change them, so check the current version before you rely on a detail.",
        ],
      },
      {
        type: "list",
        items: [
          [
            {
              text: "Assign or unassign licenses for users in the Microsoft 365 admin center",
              href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/assign-licenses-to-users?view=o365-worldwide",
            },
            ": roles, direct and group display, errors and issues, removal effects and subscription ownership.",
          ],
          [
            {
              text: "Assign or unassign licenses to a group in the Microsoft 365 admin center",
              href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/manage-group-licenses?view=o365-worldwide",
            },
            ": group-based licensing limits, moving users between groups, error causes and fixes, and reprocessing.",
          ],
          [
            {
              text: "Buy or remove licenses for a Microsoft business subscription",
              href: "https://learn.microsoft.com/en-us/microsoft-365/commerce/licenses/buy-licenses?view=o365-worldwide",
            },
            ": billing roles, reducing the count and the removal window.",
          ],
          [
            {
              text: "subscribedSku resource type",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/subscribedsku?view=graph-rest-1.0",
            },
            ", ",
            {
              text: "List subscribedSkus",
              href: "https://learn.microsoft.com/en-us/graph/api/subscribedsku-list?view=graph-rest-1.0",
            },
            " and ",
            {
              text: "licenseUnitsDetail resource type",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/licenseunitsdetail?view=graph-rest-1.0",
            },
            ": consumedUnits, prepaidUnits, status counts, the permission and $select.",
          ],
          [
            {
              text: "licenseAssignmentState resource type",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/licenseassignmentstate?view=graph-rest-1.0",
            },
            ": state and error values.",
          ],
          [
            {
              text: "user: assignLicense",
              href: "https://learn.microsoft.com/en-us/graph/api/user-assignlicense?view=graph-rest-1.0",
            },
            ": direct licensing as an alternative to group-based licensing.",
          ],
          [
            {
              text: "Overview of licensing and activation in Microsoft 365 Apps",
              href: "https://learn.microsoft.com/en-us/microsoft-365-apps/licensing-activation/overview-licensing-activation-microsoft-365-apps",
            },
            ", ",
            {
              text: "Overview of volume activation of Office",
              href: "https://learn.microsoft.com/en-us/office/volume-license-activation/plan-volume-activation-of-office",
            },
            " and ",
            {
              text: "Find and use product keys for volume licensing",
              href: "https://learn.microsoft.com/en-us/microsoft-365/commerce/product-keys-for-vl?view=o365-worldwide",
            },
            ": assigning licenses before deployment, the five-device allowance and 30-day check-in, reduced functionality mode after removal, KMS, MAK and Active Directory-based activation, and volume licensing key roles and location.",
          ],
          [
            {
              text: "LicenseMeter Microsoft 365 connector",
              href: "https://docs.licensemeter.com/connectors/microsoft/",
            },
            ", ",
            {
              text: "detection rules",
              href: "https://docs.licensemeter.com/findings/rules/",
            },
            ", ",
            {
              text: "remediation workflow",
              href: "https://docs.licensemeter.com/findings/workflow/",
            },
            ", ",
            {
              text: "one-click reclaim",
              href: "https://docs.licensemeter.com/findings/reclaim/",
            },
            " and ",
            {
              text: "pricing",
              href: "/pricing",
            },
            ": product behavior and plan availability, read on 2026-12-16.",
          ],
        ],
      },
    ],
  },
  {
    slug: "audit-adobe-and-microsoft-licenses",
    title: "How to audit Adobe and Microsoft licenses in the same review",
    description:
      "Compare Adobe Admin Console assignments with Microsoft Entra ID, review seats tied to disabled or unmatched accounts, and verify approved changes.",
    excerpt:
      "To audit Adobe and Microsoft licenses in the same review, export the user list from the Adobe Admin Console and the user list from Microsoft Entra ID, match them by email address, and look for Adobe users whose Entra account is disabled or missing. Remove their Adobe product profile assignments only after you check who they are and what they own, then verify the approved changes in both admin centers.",
    publishedOn: "2026-12-05",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "See Adobe seats held by disabled or unmatched accounts",
      body: "LicenseMeter's read-only Adobe connector cross-checks product profile entitlements against Entra ID and flags seats whose account is disabled or has no match. The connector reads entitlements and has no Creative Cloud activity signal.",
      primary: {
        label: "See the Adobe connector",
        href: "/connectors/adobe",
      },
      secondary: {
        label: "Read the Adobe connector docs",
        href: "https://docs.licensemeter.com/connectors/adobe/",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "This guide covers Microsoft 365 and Adobe Creative Cloud for enterprise named-user licenses. Use the same review list to record the Adobe product profile, the matching Entra account, and any Microsoft 365 licenses still assigned. For the Microsoft side of a leaver, see ",
          {
            text: "how to remove licenses from disabled Microsoft 365 users",
            href: "/blog/remove-license-from-disabled-user",
          },
          " and ",
          {
            text: "how to verify a license was removed after offboarding",
            href: "/blog/verify-license-removal-after-offboarding",
          },
          ". For a tenant-wide process, use the ",
          {
            text: "license audit and reclamation checklist",
            href: "/blog/license-audit-reclamation-checklist",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "the-checks",
        text: "The checks at a glance",
      },
      {
        type: "steps",
        items: [
          {
            title: "Export both user lists.",
            body: [
              "One CSV from the Adobe Admin Console and one from Microsoft Entra ID, both unfiltered.",
            ],
          },
          {
            title: "Match Adobe users to Entra accounts.",
            body: [
              "Compare email addresses, then look at the rows that match a disabled account and the rows that match nothing.",
            ],
          },
          {
            title: "Check before you remove access.",
            body: [
              "Assets, admin roles, group-based assignments and the way your directory is managed decide how you remove a seat.",
            ],
          },
          {
            title: "Remove the Adobe assignment.",
            body: [
              "Remove the approved assignment at its source, or remove organization access if the person is leaving.",
            ],
          },
          {
            title: "Verify afterwards.",
            body: [
              "Check Adobe and Microsoft assignments against the changes you approved. If you use LicenseMeter, review the finding after a successful sync.",
            ],
          },
        ],
      },
      {
        type: "h2",
        id: "export-both-lists",
        text: "Export both lists",
      },
      {
        type: "p",
        text: [
          "In the Adobe Admin Console, go to ",
          { strong: "Users > Users" },
          ", select the More Options icon in the upper-right corner and choose ",
          { strong: "Export users list to CSV" },
          ". Use Email to match users and Product Configurations to identify product profiles. Check User Groups and the profile in the console for access inherited through group membership. See ",
          {
            text: "Adobe's guide to managing users in bulk",
            href: "https://helpx.adobe.com/business/enterprise/users/users-and-groups/bulk-upload-users.html",
          },
          " for the fields. The Adobe identity type tells you who manages sign-in. Federated ID uses the organization's identity provider for single sign-on. Enterprise ID is managed by the organization and authenticated by Adobe. An Adobe ID is managed by the individual and authenticated by Adobe. An individual Adobe ID can also have a Business Profile with organization-owned assets. See ",
          {
            text: "Adobe's identity type guide",
            href: "https://helpx.adobe.com/business/enterprise/identity-sso/set-up-identity/identity-types.html",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "In the Microsoft Entra admin center, go to ",
          { strong: "Users > All users > Download users" },
          " and select Start. The CSV includes userPrincipalName, mail, userType and accountEnabled, among other properties. Microsoft notes that the download reflects any filters applied, so clear them first. Otherwise a missing row could mean a filtered row. See ",
          {
            text: "Microsoft's guide to downloading a list of users",
            href: "https://learn.microsoft.com/en-us/entra/identity/users/users-bulk-download",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "For the Microsoft license check, the optional Microsoft Graph beta query below lists disabled accounts and counts their assigned licenses. The accountEnabled field is a Boolean that supports ",
          { strong: "$filter" },
          " with eq. Use the Microsoft.Graph.Beta.Users module and consent to User.Read.All for this read. Keep the full Entra export for matching because this query returns only disabled accounts. See ",
          {
            text: "Microsoft's list users reference",
            href: "https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-beta",
          },
          ".",
        ],
      },
      {
        type: "code",
        label:
          "Microsoft Graph PowerShell: disabled accounts with their email addresses and license count",
        code: 'Connect-MgGraph -Scopes "User.Read.All"\nGet-MgBetaUser -Filter "accountEnabled eq false" -All `\n  -Property "id,displayName,userPrincipalName,mail,accountEnabled,assignedLicenses" |\n  Select-Object displayName, userPrincipalName, mail, accountEnabled,\n    @{ Name = "AssignedLicenses"; Expression = { $_.AssignedLicenses.Count } }',
      },
      {
        type: "p",
        text: [
          "For each disabled account with a Microsoft license, confirm the product and assignment source in the Microsoft 365 admin center. The count includes licenses inherited from groups. Check all assigning groups and any direct assignment, and preserve mailbox and OneDrive data as needed before removing the license.",
        ],
      },
      {
        type: "h2",
        id: "match-the-lists",
        text: "Match Adobe users to Entra accounts",
      },
      {
        type: "p",
        text: [
          "Compare the Adobe Email column with Entra userPrincipalName and mail, ignoring case and trimming spaces. For unmatched or conflicting results, check former addresses, aliases, guest records, and the Adobe username. Confirm who owns the seat with the business owner before acting. Microsoft Entra ID Sync allows the Adobe email and username to differ, so also check the provisioning attribute mapping where applicable. See ",
          {
            text: "Adobe's Microsoft Entra ID Sync guide",
            href: "https://helpx.adobe.com/business/enterprise/identity-sso/integrate-with-microsoft-entra/add-microsoft-entra-id-sync.html",
          },
          ".",
        ],
      },
      {
        type: "table",
        caption: "What a row in the comparison tells you",
        head: ["What you see", "What it may mean", "What to check"],
        rows: [
          [
            [
              "Adobe email matches an Entra account where accountEnabled is false",
            ],
            [
              "The Entra account is disabled, and the Adobe export shows a product profile assignment.",
            ],
            [
              "Confirm the person has left or should lose access, then go to the checks before removal.",
            ],
          ],
          [
            ["Adobe email matches no Entra userPrincipalName or mail"],
            [
              "The account may have been deleted after the person left. It may also belong to someone who uses a different email address, or to an external collaborator.",
            ],
            [
              "Search Entra by name and alternate addresses, and check whether the account is a Guest in userType. Investigate before treating the person as departed.",
            ],
          ],
          [
            ["The ID type is Adobe ID"],
            [
              "The individual manages the Adobe ID. It may still correspond to an employee or an approved external collaborator.",
            ],
            [
              "Ask the person who assigned the seat who it belongs to and whether it should stay.",
            ],
          ],
          [
            ["Adobe email matches an enabled Entra account"],
            ["The directory account is enabled."],
            [
              "Use the offboarding record or other evidence to decide whether to review the seat. The match gives you account status only.",
            ],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Disabling an account and removing its licenses are separate steps. Microsoft's guidance for former employees lists preventing sign-in as step 1 and removing the Microsoft 365 license as step 6. A disabled Entra account is a reason to check the Adobe assignment separately. See ",
          {
            text: "Microsoft's guide to removing a former employee",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/add-users/remove-former-employee",
          },
          ".",
        ],
      },
      {
        type: "note",
        title: "If you use Microsoft Entra ID Sync",
        text: [
          "Adobe documents that removing a synced user from all synced groups or soft-deleting them in Entra disables the Adobe directory account. A disabled synced user loses SSO and license access, while the directory record and cloud assets remain. Check the product's assignments and available license count in Adobe to verify seat availability. See ",
          {
            text: "Adobe's Microsoft Entra ID Sync FAQ",
            href: "https://helpx.adobe.com/business/enterprise/identity-sso/integrate-with-microsoft-entra/azure-sync-faq.html",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "checks-before-removal",
        text: "Check before you remove Adobe access",
      },
      {
        type: "p",
        text: [
          "Removal changes access and can delete content. Check these first.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Assets." },
            " Identify the organization-owned files and libraries and confirm who should receive them. Adobe offers immediate transfer, deferred transfer, or deletion where asset reclamation applies. Transfer needed content before permanently deleting a directory user.",
          ],
          [
            { strong: "Permanent deletion." },
            " Adobe warns that permanent deletion of a directory user can irreversibly delete associated cloud assets. Removing organization access leaves the directory record for Enterprise ID and Federated ID users.",
          ],
          [
            { strong: "Admin roles and groups." },
            " Select the user's name to review products, user groups, and administrative permissions. Check every source of the entitlement. If one person's access comes from a group, review their membership and the other permissions that membership grants before changing it.",
          ],
          [
            { strong: "How the directory is managed." },
            " Change synced memberships in the system that provisions them. Adobe warns that manual edits to synced users can be overwritten on the next sync.",
          ],
          [
            { strong: "Who the account belongs to." },
            " For rows with no Entra match, confirm with the owner before removing anything. A different email address or an external collaborator is a legitimate reason for a seat without a directory account.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "See Adobe's guides to ",
          {
            text: "managing users individually",
            href: "https://helpx.adobe.com/business/enterprise/users/users-and-groups/manage-users-individually.html",
          },
          " and ",
          {
            text: "managing directory users",
            href: "https://helpx.adobe.com/business/enterprise/users/users-and-groups/manage-directory-users.html",
          },
          ", and ",
          {
            text: "reclaiming assets",
            href: "https://helpx.adobe.com/business/enterprise/manage-storage-assets/manage-assets/asset-reclamation.html",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "remove-the-assignment",
        text: "Remove the Adobe assignment",
      },
      {
        type: "p",
        text: [
          "Removing a product profile assignment revokes the access that assignment grants. The user stays in your organization and may retain access through another profile or group. Removing the user from the organization revokes the permissions and services it grants.",
        ],
      },
      {
        type: "steps",
        items: [
          {
            title: "Remove from a product profile.",
            body: [
              "In the Admin Console, go to ",
              { strong: "Products" },
              ", select the product and the profile, open ",
              { strong: "Users" },
              ", select the users and choose ",
              { strong: "Remove Users" },
              ". Adobe says assignment changes may take a few minutes. See ",
              {
                text: "Adobe's guide to removing users from a product profile",
                href: "https://helpx.adobe.com/business/enterprise/products-entitlements/manage-product-profiles/remove-users.html",
              },
              ".",
            ],
          },
          {
            title: "Remove multiple users from one profile.",
            body: [
              "Within a product profile, open the menu on the Users tab and choose ",
              { strong: "Unassign users by CSV" },
              ". Download the current user list as the template, keep only the rows to remove, and upload it. Results are under ",
              { strong: "Bulk Operation Results" },
              ".",
            ],
          },
          {
            title: "Remove from the organization.",
            body: [
              "Go to ",
              { strong: "Users > Users" },
              ", select the users and choose ",
              { strong: "Remove Users" },
              ". If prompted, choose the approved asset disposition, then confirm.",
            ],
          },
        ],
      },
      {
        type: "p",
        text: [
          "If the same accounts still hold Microsoft licenses, handle them with the Microsoft guides linked at the top. LicenseMeter's Adobe connector is read-only, so it never changes anything in Adobe.",
        ],
      },
      {
        type: "h2",
        id: "verify-the-removal",
        text: "Verify the removal",
      },
      {
        type: "list",
        items: [
          [
            { strong: "In the product profile." },
            " After the change has applied, verify the approved assignments in the profile's Users tab and check for other groups or profiles that grant the same product. Check the product's available licenses if you intend to reassign a seat.",
          ],
          [
            { strong: "In a fresh export." },
            " Export the Adobe list again and verify the specific user and product profile changes you approved. Record the reason for keeping exceptions such as approved external collaborators.",
          ],
          [
            { strong: "In Directory Users." },
            " An Enterprise ID or Federated ID record may still appear under Directory Users after organization access is removed. Verify the product assignment separately.",
          ],
          [
            { strong: "In Entra." },
            " Confirm approved Microsoft license removals in the Microsoft 365 admin center. A freed seat can be reassigned. To reduce what you pay, check purchased quantities, contract terms, and the billing cycle separately.",
          ],
        ],
      },
      {
        type: "h2",
        id: "confirm-in-licensemeter",
        text: "Let LicenseMeter repeat the comparison",
      },
      {
        type: "p",
        text: [
          "Running the two exports by hand works for one review. The ",
          { text: "Adobe connector", href: "/connectors/adobe" },
          " reads product profile entitlements through Adobe's User Management API, including indirect memberships returned by Adobe. It checks active Adobe users with product profiles against the synced Entra directory and flags seats tied to a disabled Entra account or an unmatched Adobe email. Connect Microsoft 365 in the workspace before setting up Adobe. See the ",
          {
            text: "connector documentation",
            href: "https://docs.licensemeter.com/connectors/adobe/",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "LicenseMeter compares the Adobe email with synced Entra sign-in names and email aliases, ignoring case. A sign-in name takes precedence when the same address is another user's alias. Investigate unmatched seats for alternate addresses and external collaborators before approving removal. To review Adobe next to Slack, Zoom, Atlassian and Salesforce in one place, see ",
          {
            text: "how to review unused seats across Microsoft 365 and other SaaS",
            href: "/blog/review-unused-saas-seats-microsoft-365",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "After you verify the assignment in Adobe, run another sync. LicenseMeter resolves findings automatically when a successful refresh no longer observes the condition. Check the resolution reason since a new directory match can also clear a finding. An Admin or Owner can select ",
          { strong: "Sync now" },
          " to refresh sooner. See the ",
          {
            text: "remediation workflow",
            href: "https://docs.licensemeter.com/findings/workflow/",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "faq",
        text: "Frequently asked questions",
      },
      {
        type: "list",
        items: [
          [
            {
              strong: "Does disabling an Entra account remove the Adobe seat?",
            },
            " Do not assume it does. Microsoft treats blocking sign-in and removing a license as separate steps, and Adobe's documentation says users that leave the scope of Microsoft Entra ID Sync are by default only disabled. Check the user's product profiles in the Admin Console.",
          ],
          [
            {
              strong:
                "Does LicenseMeter show whether an Adobe user is inactive?",
            },
            " The connector reads product entitlements. It has no Creative Cloud activity signal.",
          ],
          [
            {
              strong:
                "Does removing a user from a product profile delete them from Adobe?",
            },
            " No. Adobe says it revokes the entitlement to that profile's apps and services and does not remove the user from your organization in the Admin Console.",
          ],
          [
            {
              strong:
                "Why does a seat show no Entra account for someone who still works here?",
            },
            " The Adobe email may differ from all synced Entra addresses, or the person may use an external account. Check Entra aliases and guest records and confirm the identity with the business owner.",
          ],
          [
            {
              strong: "Can LicenseMeter remove the Adobe seat?",
            },
            " No. The Adobe connector is read-only. The removal happens in the Adobe Admin Console or through the tool that manages your directory.",
          ],
        ],
      },
    ],
  },
  {
    slug: "what-does-inactive-user-mean-microsoft-365",
    title: "What does inactive user mean in Microsoft 365?",
    description:
      "An inactive Microsoft 365 user is an account not used within a window you choose, often 90 to 180 days. See which signals to check before removing a license.",
    excerpt:
      "In a Microsoft 365 license review, an inactive user is an account whose last recorded activity falls outside the review window. Before removing a license, check which signal the report used, how far back it looked, and whether the account still needs access.",
    publishedOn: "2026-12-04",
    updatedOn: "2026-12-17",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "Review inactive licensed users with the definition spelled out",
      body: "LicenseMeter's read-only Microsoft 365 connector flags inactive seats against a threshold you set, and shows which signals your tenant can supply, so you can check each candidate before changing a license.",
      primary: {
        label: "Review the inactive seat finding",
        href: "/waste/inactive-licensed-users",
      },
      secondary: {
        label: "Read how LicenseMeter detects inactive seats",
        href: "https://docs.licensemeter.com/findings/rules/",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "An inactive user in Microsoft 365 is an account that has not been used within a window you choose, usually judged by its last sign-in and, for a license review, its activity in the services the license covers. Microsoft Entra has no built-in report for inactive user accounts and ",
          {
            text: "says",
            href: "https://learn.microsoft.com/en-us/entra/identity/monitoring-health/howto-manage-inactive-user-accounts",
          },
          " that in many organizations a reasonable window is between 90 and 180 days, but a quiet account may still be legitimate, for example because the person is on vacation.",
        ],
      },
      {
        type: "h2",
        id: "the-definition",
        text: "The definition Microsoft gives",
      },
      {
        type: "p",
        text: [
          "Microsoft Entra defines inactive accounts as user accounts that members of your organization no longer require to gain access to your resources, and uses not signing in for a while as a key identifier to investigate continued need for access. For a Microsoft 365 license review, also check whether the user holds a paid license and has recorded activity in the services that license covers. See ",
          {
            text: "Microsoft's guidance on inactive user accounts",
            href: "https://learn.microsoft.com/en-us/entra/identity/monitoring-health/howto-manage-inactive-user-accounts",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "Record which activity signal and cutoff you use. For the steps to pull a list of candidates, see ",
          {
            text: "how to find inactive users in Microsoft 365",
            href: "/blog/find-inactive-users-microsoft-365",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "To review unassigned seats, disabled accounts and inactive accounts together, see ",
          {
            text: "how to find unused Microsoft 365 licenses",
            href: "/blog/find-unused-microsoft-365-licenses",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "If you manage customer tenants through Microsoft 365 Lighthouse, see ",
          {
            text: "what Lighthouse inactive users do and do not cover for license cleanup",
            href: "/blog/lighthouse-inactive-users-license-cleanup",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "three-timestamps",
        text: "The three sign-in timestamps in Microsoft Entra",
      },
      {
        type: "p",
        text: [
          "Microsoft Entra ID stores sign-in activity on the user object, in the ",
          { strong: "signInActivity" },
          " property, for as long as the user object exists. It holds three timestamps, each in UTC. They do not measure the same thing, so a report built on one can disagree with a report built on another.",
        ],
      },
      {
        type: "table",
        caption: "What each signInActivity timestamp records",
        head: [
          "Property",
          "What Microsoft says it records",
          "What it means for an inactive review",
        ],
        rows: [
          [
            [{ strong: "lastSignInDateTime" }],
            [
              "The last interactive sign-in attempt, whether the attempt was successful or not.",
            ],
            [
              "A failed attempt moves this date forward, so it can show an account as recently active when nobody got in.",
            ],
          ],
          [
            [{ strong: "lastNonInteractiveSignInDateTime" }],
            [
              "The last time a client attempted, successfully or unsuccessfully, to sign in on behalf of a user.",
            ],
            [
              "Can show a client attempted to sign in after the last interactive attempt. Check the successful timestamp for evidence of access.",
            ],
          ],
          [
            [{ strong: "lastSuccessfulSignInDateTime" }],
            [
              "The most recent successful interactive or non-interactive sign-in, available since December 1, 2023 and not backfilled.",
            ],
            [
              "The one Microsoft points to for when the account was actually accessed.",
            ],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Microsoft's resource reference says to use ",
          { strong: "lastSuccessfulSignInDateTime" },
          " when you need to know when the account was accessed, and notes that it can be used to build reports such as inactive users. For ",
          { strong: "lastSignInDateTime" },
          ", it notes that unsuccessful attempts are logged too, so the value might not accurately reflect actual system usage. For the exact wording, see the ",
          {
            text: "signInActivity resource type reference",
            href: "https://learn.microsoft.com/en-us/graph/api/resources/signinactivity?view=graph-rest-1.0",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "interactive-vs-non-interactive",
        text: "Interactive and non-interactive sign-ins",
      },
      {
        type: "p",
        text: [
          "Microsoft explains the reason for the non-interactive date: some users use clients to access tenant resources rather than signing in to your tenant directly. It says you can use the non-interactive date along with lastSignInDateTime to identify inactive users. An old interactive date next to a recent non-interactive date is a reason to check which client attempted access and whether it succeeded.",
        ],
      },
      {
        type: "p",
        text: [
          "Remember that the non-interactive value counts attempts, successful or not. A recent date there does not show that the person is working. Pair it with lastSuccessfulSignInDateTime when you need a successful event.",
        ],
      },
      {
        type: "p",
        text: [
          "In the Microsoft Entra admin center under ",
          { strong: "Entra ID > Users" },
          ", the column in Microsoft's all-users steps is ",
          { strong: "Last interactive sign-in time" },
          ", so that list column covers interactive sign-ins only. To inspect one user's recent sign-in activity in near real time, open the user's Overview and select ",
          { strong: "See all sign-ins" },
          " on the ",
          { strong: "Sign-ins" },
          " tile, or use Microsoft Graph when you need all three stored timestamps across users.",
        ],
      },
      {
        type: "h2",
        id: "licensing-and-permissions",
        text: "What you need to read the timestamps",
      },
      {
        type: "list",
        items: [
          [
            { strong: "Licensing." },
            " Microsoft states that reading lastSuccessfulSignInDateTime through Microsoft Graph requires a Microsoft Entra ID P1 or P2 license. The user list reference says the same for the signInActivity property.",
          ],
          [
            { strong: "Permissions." },
            " Grant the app AuditLog.Read.All and User.Read.All. When accessing activity logs as a signed-in administrator, Reports Reader is the least privileged role Microsoft lists.",
          ],
          [
            { strong: "Request shape." },
            " Include signInActivity in $select to return it in the users list. When you select or filter by signInActivity, each page contains at most 500 users. Follow @odata.nextLink, when present, for the remaining pages.",
          ],
        ],
      },
      {
        type: "code",
        label: "Microsoft Graph: list users with their sign-in activity",
        code: "GET https://graph.microsoft.com/v1.0/users?$select=displayName,userPrincipalName,accountEnabled,createdDateTime,assignedLicenses,signInActivity",
      },
      {
        type: "code",
        label:
          "Microsoft Graph: users whose last successful sign-in is on or before your cutoff",
        code: "GET https://graph.microsoft.com/v1.0/users?$select=displayName,userPrincipalName,accountEnabled,createdDateTime,assignedLicenses,signInActivity&$filter=signInActivity/lastSuccessfulSignInDateTime%20le%202026-06-01T00:00:00Z",
      },
      {
        type: "p",
        text: [
          "Microsoft Graph supports signInActivity on the v1.0 endpoint. Replace the date with your own cutoff, and use the unfiltered query to review accounts with a blank successful sign-in timestamp separately. Because signInActivity supports $filter (eq, ne, not, ge, le) without any other filterable properties in the same request, include fields such as accountEnabled, createdDateTime and assignedLicenses in $select and filter for enabled, licensed accounts after export. See ",
          {
            text: "Microsoft's list users reference",
            href: "https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-1.0",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "For the read-only Graph permissions used in a license review, see ",
          {
            text: "what LicenseAssignment.Read.All allows",
            href: "/blog/microsoft-graph-licenseassignment-read-all",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "choose-a-cutoff",
        text: "Choose a cutoff and read blank values carefully",
      },
      {
        type: "p",
        text: [
          "Microsoft notes that, in many organizations, a reasonable window for inactive user accounts is between 90 and 180 days. It also reminds you to consider every legitimate reason for not signing in, such as vacation. Write down the window and timestamp you use for each group of accounts so you can explain a result later.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Timing." },
            " The last sign-in date is stored on the user object and kept until the next sign-in. Microsoft says it can take up to 24 hours to update, and that interactive sign-ins typically show up in the sign-in report within 6 hours, so treat dates near your cutoff with care.",
          ],
          [
            { strong: "Blank values." },
            " lastSignInDateTime can be blank if the last attempted interactive sign-in was before April 2020 or the account was never used for a sign-in attempt. Microsoft Entra ID maintains non-interactive sign-ins back to May 2020, and added lastSuccessfulSignInDateTime on December 1, 2023 without backfilling earlier sign-ins, so read a blank there as no value recorded since that date rather than proof that the person never signed in.",
          ],
          [
            { strong: "Log retention." },
            " Individual Entra sign-in events are retained by default for seven days on Free and 30 days on P1 and P2. The last-sign-in summary on the user object can still be available after the underlying event expires. See ",
            {
              text: "Microsoft Entra data retention",
              href: "https://learn.microsoft.com/en-us/entra/identity/monitoring-health/reference-reports-data-retention",
            },
            ".",
          ],
          [
            { strong: "Scope." },
            " Microsoft's inactive accounts guidance applies to Microsoft Entra ID, does not apply to Azure AD B2C, and directs inactive guest cleanup to separate stale-guest guidance.",
          ],
        ],
      },
      {
        type: "h2",
        id: "what-a-timestamp-cannot-show",
        text: "What a sign-in timestamp cannot show",
      },
      {
        type: "p",
        text: [
          "A sign-in date is evidence about the account, not a statement about need. Some accounts are not meant to be used by a person at a keyboard, and they can look inactive by this measure while still serving a purpose. Examples to check with an owner before acting are service accounts, room accounts and shared mailboxes. For the licensing side of the last one, see ",
          {
            text: "whether a shared mailbox needs a license",
            href: "/blog/shared-mailbox-license",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "Sign-in data also says nothing about what the person did after signing in, or whether the account even holds a paid license. If you also want workload activity such as Exchange, OneDrive, SharePoint, Viva Engage and Microsoft Teams last active dates, combine it with the Microsoft 365 apps Active users report as described in ",
          {
            text: "the inactive users how-to",
            href: "/blog/find-inactive-users-microsoft-365",
          },
          ". Note that Microsoft 365 usage reports hide usernames and display names by default until a Global Administrator enables identifiable details in Org settings.",
        ],
      },
      {
        type: "h2",
        id: "check-before-acting",
        text: "What to check before you remove a license",
      },
      {
        type: "steps",
        items: [
          {
            title: "Name the timestamp and the cutoff.",
            body: [
              "Write down whether the report used lastSignInDateTime, lastNonInteractiveSignInDateTime, lastSuccessfulSignInDateTime or a workload activity date, and the number of days it applied.",
            ],
          },
          {
            title: "Look at more than one signal.",
            body: [
              "Compare the interactive, non-interactive and successful dates for the account. A recent value in any of them is a reason to look closer before you flag it.",
            ],
          },
          {
            title: "Check blanks and account age.",
            body: [
              "For a user with no value, check when the account was created and whether the data could exist yet, using the blank value cases above.",
            ],
          },
          {
            title: "Confirm whether access is still needed.",
            body: [
              "Check whether the person still works with your organization, which resources they need, and whether the account supports another process.",
            ],
          },
          {
            title: "Confirm with the owner or manager.",
            body: [
              "Ask about leave, seasonal roles and accounts used by automation, then record who agreed.",
            ],
          },
          {
            title: "Remove the license as a separate, recorded action.",
            body: [
              "Follow your own change process, check whether the license is assigned directly or through a group, and use ",
              {
                text: "the license removal guide",
                href: "/blog/remove-license-from-disabled-user",
              },
              " for holds, Exchange 30-day mailbox retention and OneDrive checks. Unassigning a license frees the seat to reassign, while lowering your bill requires removing seats from the subscription under your billing terms.",
            ],
          },
        ],
      },
      {
        type: "h2",
        id: "licensemeter-definition",
        text: "How LicenseMeter defines inactive",
      },
      {
        type: "p",
        text: [
          "LicenseMeter's read-only Microsoft 365 connector produces findings for review. It uses the newest available date across Exchange, OneDrive, SharePoint, Teams and Copilot usage, interactive and non-interactive sign-in attempts, and previously recorded activity. A recent failed sign-in attempt can therefore keep a licensed user out of the inactive findings.",
        ],
      },
      {
        type: "p",
        text: [
          "The ",
          { strong: "Inactive seat" },
          " finding flags a user whose newest date is older than the workspace's inactivity threshold. The default is 90 days, and an admin can choose 30, 60, 90, 120 or 180 days under ",
          { strong: "Settings" },
          ". A user with no recorded activity at all is handled by a separate rule, ",
          { strong: "Licensed but never active" },
          ", which can apply when activity data is available and the account is at least 30 days old. Disabled accounts and guests holding paid or unpriced licenses are evaluated under separate rules. Service, room and shared accounts can be kept out of per-user findings with ",
          { strong: "Excluded accounts" },
          " in Settings.",
        ],
      },
      {
        type: "p",
        text: [
          "Open ",
          { strong: "Settings > Detection capabilities" },
          " to see whether ",
          { strong: "Entra ID P1 sign-in activity" },
          ", ",
          { strong: "Identifiable usage reports" },
          " and ",
          { strong: "Copilot usage data" },
          " are available. Without Entra ID P1, detection falls back to identifiable usage reports; if report names are also concealed, LicenseMeter skips per-user inactivity findings and emits an unpriced aggregate count when concealed usage rows show users with no activity. Check what the latest sync could read before drawing conclusions from the findings. See ",
          {
            text: "inactive users still holding Microsoft 365 licenses",
            href: "/waste/inactive-licensed-users",
          },
          " and ",
          {
            text: "the detection rules reference",
            href: "https://docs.licensemeter.com/findings/rules/",
          },
          ". For how LicenseMeter compares with other tools on inactive-seat detection, see ",
          {
            text: "Microsoft 365 license management tools, compared with prices",
            href: "/compare/best-microsoft-365-license-management-tools",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "faq",
        text: "Frequently asked questions",
      },
      {
        type: "list",
        items: [
          [
            {
              strong: "Where can I check inactivity in Microsoft 365?",
            },
            " Review account sign-in dates in the Microsoft Entra admin center. For service activity, use the Microsoft 365 admin center usage reports.",
          ],
          [
            {
              strong: "Which timestamp should I use?",
            },
            " Microsoft points to lastSuccessfulSignInDateTime for determining when an account was accessed, and says it can be used to build reports such as inactive users. Review it next to lastSignInDateTime and lastNonInteractiveSignInDateTime, because each answers a different question.",
          ],
          [
            {
              strong: "Does a non-interactive sign-in count as activity?",
            },
            " The non-interactive timestamp records a client attempting, successfully or not, to sign in on behalf of a user. Microsoft suggests using it together with lastSignInDateTime to identify inactive users. Decide in advance whether an attempt by a client counts as use in your policy.",
          ],
          [
            {
              strong:
                "Do I need Microsoft Entra ID P1 to read these timestamps?",
            },
            " Microsoft documents that reading signInActivity through Microsoft Graph requires a Microsoft Entra ID P1 or P2 license, plus AuditLog.Read.All and a user-read permission such as User.Read.All when listing users. If the sign-in data is unavailable, check workload activity in the Microsoft 365 usage reports.",
          ],
          [
            {
              strong: "Which cutoff is right?",
            },
            " Microsoft says a reasonable window in many organizations is between 90 and 180 days, and that you should consider legitimate reasons such as vacation. The right number is the one your organization has approved and can explain.",
          ],
          [
            {
              strong: "How fresh is the sign-in date?",
            },
            " Microsoft says interactive sign-ins typically show up in the sign-in report within 6 hours, and that the stored last sign-in value can take up to 24 hours to update.",
          ],
        ],
      },
    ],
  },
  {
    slug: "check-microsoft-365-copilot-usage",
    title: "How to track Microsoft 365 Copilot usage per user",
    description:
      "Read-only Graph PowerShell script that joins current Microsoft 365 Copilot license holders with the per-user usage report to list idle seats, plus the admin center steps.",
    seoTitle: "Check Microsoft 365 Copilot usage per user",
    seoDescription:
      "See who uses their Microsoft 365 Copilot license: run the admin center usage report or Microsoft Graph, then match last activity to assigned seats.",
    excerpt:
      "To find who has a Microsoft 365 Copilot license but does not use it, join the Copilot usage user detail report from Microsoft Graph with the users who hold a Copilot license today. The script below does that read-only. Check when each seat was assigned and ask the user before you reassign it, because activity alone does not prove a seat is unneeded.",
    publishedOn: "2026-12-03",
    updatedOn: "2026-12-22",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "Review unused Copilot seats in your tenant",
      body: "LicenseMeter's read-only Microsoft 365 connector reads available Copilot usage reports and joins them with current license assignments so you can review idle seats before changing access.",
      primary: {
        label: "Review the unused Copilot finding",
        href: "/waste/unused-copilot-licenses",
      },
      secondary: {
        label: "Read the report privacy guide",
        href: "https://docs.licensemeter.com/troubleshooting/report-privacy/",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "To find people who have a Microsoft 365 Copilot license but do not use it, pull the per-user Copilot usage report from Microsoft Graph, join it with the users who hold a Copilot license today, and flag seats with no activity inside your window. The read-only script below does that and writes a CSV. Join against current assignments, because the admin center user table lists everyone who held a license in the past 180 days, and a user can sign in to Microsoft 365 every day without ever using Copilot. For the wider tenant review, see ",
          {
            text: "how to find unused Microsoft 365 licenses",
            href: "/blog/find-unused-microsoft-365-licenses",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "copilot-audit-script",
        text: "Script: list Copilot seats with no recent activity",
      },
      {
        type: "p",
        text: [
          "Microsoft conceals user names in usage reports by default, so the report holds hashed values until a Global Administrator clears the conceal setting after internal approval. Without names the join cannot work, and the script stops with an error instead of writing a misleading file.",
        ],
      },
      {
        type: "p",
        text: [
          "The usage call is ",
          {
            text: "getMicrosoft365CopilotUsageUserDetail under /copilot/reports in v1.0",
            href: "https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/api/admin-settings/reports/copilotreportroot-getmicrosoft365copilotusageuserdetail",
          },
          ". Its least privileged permission is ",
          {
            strong: "Reports.Read.All",
          },
          ", and a signed-in admin also needs a supported Entra role such as Reports Reader. Reading subscribed SKUs needs a role such as Directory Readers on top of that, because Reports Reader is not on that call's role list. The call returns usage only for users who hold a Microsoft 365 Copilot license, and it is not available in the US Government clouds or China operated by 21Vianet. The seat list uses ",
          {
            strong: "User.Read.All",
          },
          " and ",
          {
            strong: "LicenseAssignment.Read.All",
          },
          ".",
        ],
      },
      {
        type: "code",
        label:
          "Microsoft Graph PowerShell: Copilot license holders joined with the usage report",
        code: "# Read-only. Run as an account with a supported report role (for example Reports Reader) that can also read SKUs (for example Directory Readers).\nConnect-MgGraph -Scopes \"Reports.Read.All\",\"User.Read.All\",\"LicenseAssignment.Read.All\" -NoWelcome\n\n$staleDays = 60\n$cutoff    = (Get-Date).AddDays(-$staleDays)\n$csv       = Join-Path $PWD 'copilot-usage.csv'\n\n# 1. Per-user Copilot usage report (v1.0 streams a CSV file)\nInvoke-MgGraphRequest -Method GET -OutputFilePath $csv `\n  -Uri \"https://graph.microsoft.com/v1.0/copilot/reports/getMicrosoft365CopilotUsageUserDetail(period='D180')\"\n\n# 2. Who holds a Copilot license today (a tenant can have more than one Copilot SKU)\n$copilotSkus = Get-MgSubscribedSku -All |\n  Where-Object { $_.SkuPartNumber -like 'Microsoft_365_Copilot*' -or $_.SkuPartNumber -eq 'M365_Copilot' }\nif (-not $copilotSkus) { throw 'No Microsoft 365 Copilot SKU found. Check Get-MgSubscribedSku.' }\n\n$licensed = foreach ($sku in $copilotSkus) {\n  Get-MgUser -All -PageSize 999 `\n    -Filter \"assignedLicenses/any(x:x/skuId eq $($sku.SkuId))\" `\n    -ConsistencyLevel eventual -CountVariable seatCount `\n    -Property Id,DisplayName,UserPrincipalName,AccountEnabled\n}\n$licensed = $licensed | Sort-Object Id -Unique\n\n# 3. Join on user principal name\n$usage = @{}\nImport-Csv $csv | ForEach-Object {\n  if ($_.'User Principal Name') { $usage[$_.'User Principal Name'.ToLowerInvariant()] = $_ }\n}\nif (-not ($licensed | Where-Object { $usage.ContainsKey($_.UserPrincipalName.ToLowerInvariant()) })) {\n  throw 'No report row matched a licensed user. User names are concealed in usage reports by default.'\n}\n\n$report = foreach ($u in $licensed) {\n  $row      = $usage[$u.UserPrincipalName.ToLowerInvariant()]\n  $lastText = $row.'Last Activity Date'\n  $last     = if ($lastText) { [datetime]::Parse($lastText, [Globalization.CultureInfo]::InvariantCulture) }\n  $status   = if (-not $row) { 'NotInReport' }\n              elseif (-not $last) { 'NoActivityRecorded' }\n              elseif ($last -lt $cutoff) { 'Stale' }\n              else { 'Active' }\n  [pscustomobject]@{\n    UserPrincipalName = $u.UserPrincipalName\n    AccountEnabled    = $u.AccountEnabled\n    Status            = $status\n    LastCopilotActivity = $last\n  }\n}\n\n$report | Sort-Object Status | Export-Csv .\\copilot-seat-review.csv -NoTypeInformation\n$report | Group-Object Status | Select-Object Count, Name",
      },
      {
        type: "p",
        text: [
          "Change ",
          {
            strong: "$staleDays",
          },
          " to your policy. The script finds the Copilot SKU by part number, so run ",
          {
            strong: "Get-MgSubscribedSku",
          },
          " once and confirm the name in your tenant. Microsoft's ",
          {
            text: "licensing service plan reference",
            href: "https://learn.microsoft.com/en-us/entra/identity/users/licensing-service-plan-reference",
          },
          " lists Microsoft_365_Copilot, M365_Copilot and an education variant.",
        ],
      },
      {
        type: "h2",
        id: "copilot-script-coverage",
        text: "What the script catches and what it misses",
      },
      {
        type: "table",
        caption: "Coverage of the Copilot seat script",
        head: ["Case", "What the script does", "What to do"],
        rows: [
          [
            ["Seat holder with a Last Activity Date older than the window"],
            ["Flags it as Stale"],
            ["Ask the user or manager before reassigning the seat."],
          ],
          [
            ["Seat holder with a blank Last Activity Date"],
            ["Flags it as NoActivityRecorded"],
            [
              "Check when the seat was assigned. Microsoft says the date can also be blank when someone tried Copilot within 24 hours of assignment and not since.",
            ],
          ],
          [
            ["Seat holder missing from the report"],
            ["Flags it as NotInReport"],
            [
              "A new seat or a changed user principal name can cause it. Microsoft says activity usually appears within 48 hours of the end of the UTC day.",
            ],
          ],
          [
            ["Users who lost the license in the past 180 days"],
            ["Ignored, because the join starts from current license holders"],
            ["No action needed."],
          ],
          [
            ["Tenant conceals user names in usage reports"],
            ["Stops with an error, because no report row can match"],
            [
              "Microsoft hides names by default. A Global Administrator can show them after internal approval. The setting change is logged in the Purview audit log.",
            ],
          ],
          [
            ["Copilot Chat without a Copilot license"],
            ["Not in the Graph report"],
            ["Use the Copilot Chat usage report in the admin center."],
          ],
          [
            ["Several Copilot SKUs"],
            [
              "Reads Microsoft_365_Copilot, M365_Copilot and Microsoft_365_Copilot_EDU",
            ],
            [
              "Confirm the SKU names with Get-MgSubscribedSku. Suites that include Copilot, such as Microsoft 365 E7, are not matched, so add their part number by hand.",
            ],
          ],
          [
            ["Value of Copilot to the person"],
            [
              "Not measured. A last activity date shows that a feature was used, not that it helped",
            ],
            ["Treat the result as a reason to ask, not as a verdict."],
          ],
          [
            ["Several tenants (MSP)"],
            ["Reads one tenant per run"],
            ["Run it per tenant with Connect-MgGraph -TenantId."],
          ],
        ],
      },
      {
        type: "h2",
        id: "copilot-no-script",
        text: "No script: read the same data in the admin center",
      },
      {
        type: "p",
        text: [
          "The same report is available in the Microsoft 365 admin center, and the steps follow.",
        ],
      },
      {
        type: "h2",
        id: "the-checks",
        text: "The checks at a glance",
      },
      {
        type: "steps",
        items: [
          {
            title: "Confirm your role and report privacy.",
            body: [
              "Use a least-privileged reporting role, and check whether the tenant conceals user names in usage reports.",
            ],
          },
          {
            title: "Open the Microsoft Copilot usage report.",
            body: [
              "Review the summary metrics, timeframes and per-user last activity table in the Microsoft 365 admin center, then export to CSV.",
            ],
          },
          {
            title: "Pull the report via Microsoft Graph if you script it.",
            body: [
              "Call the /copilot/reports user detail endpoint with Reports.Read.All, and know that the older /reports path is beta only.",
            ],
          },
          {
            title: "Join the report with current Copilot assignments.",
            body: [
              "Filter out users who no longer hold a seat, and spot newly assigned users who do not appear yet.",
            ],
          },
          {
            title: "Check report caveats and user context.",
            body: [
              "Allow for reporting delays and confirm with the user or manager before removing or reassigning any license.",
            ],
          },
        ],
      },
      {
        type: "h2",
        id: "admin-center-report",
        text: "Check the Microsoft 365 admin center Copilot usage report",
      },
      {
        type: "p",
        text: [
          "Microsoft recommends using roles with the fewest permissions and limiting Global Administrator to emergency scenarios. To view usage reports, Microsoft lists roles including ",
          { strong: "Reports Reader" },
          ", ",
          { strong: "Exchange Administrator" },
          ", ",
          { strong: "SharePoint Administrator" },
          ", ",
          { strong: "Teams Administrator" },
          " and ",
          { strong: "Teams Communications Administrator" },
          ", ",
          { strong: "AI Administrator" },
          " and ",
          { strong: "Global Administrator" },
          ". ",
          { strong: "Usage Summary Reports Reader" },
          " and ",
          { strong: "User Experience Success Manager" },
          " are listed with no user details, so they cannot give you a per-user view. The admin center report is listed for the public cloud, GCC, GCC High and DoD, and not for Microsoft 365 operated by 21Vianet. See the full role list and availability table in ",
          {
            text: "Microsoft's usage reports overview",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/activity-reports/activity-reports?view=o365-worldwide",
          },
          ".",
        ],
      },
      {
        type: "steps",
        items: [
          {
            title: "Open the Copilot usage report.",
            body: [
              "In the Microsoft 365 admin center, select ",
              { strong: "Reports" },
              " (select ",
              { strong: "Show all" },
              " first if Reports is hidden), then ",
              { strong: "Usage" },
              ". Under Reports, select ",
              { strong: "Microsoft Copilot" },
              ", choose ",
              { strong: "Copilot" },
              ", and open the ",
              { strong: "Usage" },
              " tab.",
            ],
          },
          {
            title: "Pick a timeframe.",
            body: [
              "Filter the report at the top for the last ",
              { strong: "7, 28, 90 or 180 days" },
              ". The top cards show ",
              { strong: "Enabled Users" },
              " (unique users with Microsoft Copilot licenses over the selected timeframe), ",
              { strong: "Active Users" },
              " (enabled users who tried a user-initiated Copilot feature in one or more Microsoft 365 apps over that period) and ",
              { strong: "Active users rate" },
              ".",
            ],
          },
          {
            title: "Inspect and export the user table.",
            body: [
              "Scroll to the ",
              { strong: "User last activity" },
              " table. Use ",
              { strong: "Choose columns" },
              " to add or remove columns, and select ",
              { strong: "Export" },
              " to download a CSV file covering all users in the table.",
            ],
          },
        ],
      },
      {
        type: "p",
        text: [
          "For Copilot activity on a given day, Microsoft says the report typically becomes available within 48 hours of the end of that UTC day. The system also performs daily data validation checks for the past three days and fills any gaps it detects, so recent historical numbers can shift slightly. See ",
          {
            text: "Microsoft's Copilot usage report documentation",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/activity-reports/microsoft-365-copilot-usage?view=o365-worldwide",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "Microsoft counts a user as active in an app only when they perform an intentional action for a Copilot capability. Opening the Copilot chat pane from the Word ribbon does not count toward active usage; submitting a prompt in that pane does.",
        ],
      },
      {
        type: "p",
        text: [
          "The user-level table mixes period-scoped counts with fixed last-activity dates:",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Identity columns:" },
            " User name (the user's principal name) and Display name.",
          ],
          [
            { strong: "Timeframe-scoped columns:" },
            " Prompts submitted (any app), Copilot Chat (work) prompts submitted, Copilot Chat (web) prompts submitted, and Active Days (days the user submitted prompts to Microsoft Copilot Chat within the selected timeframe).",
          ],
          [
            { strong: "Overall Last activity date (UTC):" },
            " The most recent date the user sent a message to Microsoft Copilot Chat in Teams, Outlook, m365.cloud.microsoft/chat, Microsoft Edge, the Microsoft Copilot app, Word, Excel, PowerPoint or OneNote. Microsoft notes this date stays fixed even when you change the report timeframe.",
          ],
          [
            { strong: "Per-app last activity dates (UTC):" },
            " Separate columns for Teams, Word, Excel, PowerPoint, Outlook, OneNote, Loop, Copilot Chat (work), Copilot Chat (web), Microsoft 365 App and Microsoft Edge. Each shows the latest date of intentional activity in that app regardless of whether you selected 7, 28, 90 or 180 days.",
          ],
        ],
      },
      {
        type: "note",
        title: "The user table covers a 180-day licensing window",
        text: [
          "Microsoft notes that the user-level table lists every user who was licensed for Microsoft Copilot at any point over the past 180 days, even if the license was later removed or the user never had any Copilot activity. Do not treat every row in the export as an active license holder without checking current assignments.",
        ],
      },
      {
        type: "h2",
        id: "graph-api-report",
        text: "Query the Microsoft Graph Copilot usage user detail report",
      },
      {
        type: "p",
        text: [
          "If you want to pull the same per-user activity programmatically, call ",
          {
            strong: "copilotReportRoot: getMicrosoft365CopilotUsageUserDetail",
          },
          ". Microsoft's reference lists both a ",
          { strong: "v1.0" },
          " and a ",
          { strong: "beta" },
          " URL under ",
          { strong: "/copilot/reports" },
          ": ",
          {
            strong:
              "GET https://graph.microsoft.com/v1.0/copilot/reports/getMicrosoft365CopilotUsageUserDetail(period={period}, version={version})",
          },
          ". The older ",
          { strong: "reportRoot" },
          " function under ",
          { strong: "/reports" },
          " is documented for the ",
          { strong: "beta" },
          " endpoint only, and Microsoft states that APIs under ",
          { strong: "/beta" },
          " are subject to change and not supported in production applications. Its reference page tells callers to use the ",
          { strong: "/copilot" },
          " APIs going forward. See ",
          {
            text: "Microsoft's copilotReportRoot getMicrosoft365CopilotUsageUserDetail reference",
            href: "https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/api/admin-settings/reports/copilotreportroot-getmicrosoft365copilotusageuserdetail",
          },
          " and ",
          {
            text: "the older reportRoot reference",
            href: "https://learn.microsoft.com/en-us/graph/api/reportroot-getmicrosoft365copilotusageuserdetail?view=graph-rest-beta",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "The least-privileged permission is ",
          { strong: "Reports.Read.All" },
          ", delegated (work or school account) or application. For delegated access, the signed-in admin must also hold a supported Microsoft Entra role. For the ",
          { strong: "/copilot" },
          " API, Microsoft lists Company Administrator, AI Administrator, Exchange Administrator, SharePoint Administrator, Lync Administrator, Teams Service Administrator, Teams Communications Administrator and Reports Reader. Supported period values are ",
          { strong: "D7, D28, D90, D180" },
          " and ",
          { strong: "ALL" },
          ". Microsoft lists the API as available in the Global service only, not in US Government L4, US Government L5 (DOD) or China operated by 21Vianet. It returns usage data only for users who hold a Microsoft 365 Copilot license; unlicensed Copilot Chat usage is not available through Microsoft Graph reports APIs, and Microsoft points to the Copilot Chat usage report in the admin center for that.",
        ],
      },
      {
        type: "code",
        label:
          "Microsoft Graph PowerShell: export the Copilot usage user detail CSV",
        code: "Connect-MgGraph -Scopes 'Reports.Read.All'\n$uri = \"https://graph.microsoft.com/v1.0/copilot/reports/getMicrosoft365CopilotUsageUserDetail(period='D90')\"\nInvoke-MgGraphRequest -Method GET -Uri $uri -OutputFilePath copilot-usage.csv",
      },
      {
        type: "p",
        text: [
          "Per Microsoft's reference, the report fields include ",
          { strong: "Report Refresh Date" },
          ", ",
          { strong: "User Principal Name" },
          ", ",
          { strong: "Display Name" },
          ", ",
          { strong: "Last Activity Date" },
          ", prompt counts, active usage days, ",
          { strong: "Report Period" },
          " and last activity dates per app (Teams, Word, Excel, PowerPoint, Outlook, OneNote, Loop, Copilot Chat and Microsoft Edge); v1.0 streams CSV while beta returns JSON. The older beta ",
          { strong: "/reports" },
          " function uses D30 instead of D28, returns a smaller set of columns and, for ",
          { strong: "$format=text/csv" },
          ", answers with a ",
          { strong: "302 Found" },
          " redirect to a short-lived preauthenticated download URL. Its PowerShell cmdlet is ",
          { strong: "Get-MgBetaReportMicrosoft365CopilotUsageUserDetail" },
          ".",
        ],
      },
      {
        type: "h2",
        id: "concealed-user-names",
        text: "Handle concealed user names and report privacy",
      },
      {
        type: "p",
        text: [
          "Since September 1, 2021, Microsoft hides user, group and site names by default in Microsoft 365 usage reports to help organizations support local privacy laws. That setting applies across the Microsoft 365 admin center, Microsoft Graph usage reports, Power BI and Microsoft Teams admin center reports. When it is turned on, ",
          { strong: "User Principal Name" },
          " and ",
          { strong: "Display Name" },
          " come back as anonymous strings, so you cannot match report rows to individual users. See ",
          {
            text: "Microsoft's article on anonymous user names in reports",
            href: "https://learn.microsoft.com/en-us/troubleshoot/microsoft-365/admin/miscellaneous/reports-show-anonymous-user-name",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "Get internal privacy approval before changing this setting. It applies across the entire tenant, and Microsoft notes that showing identifiable user information is a logged event in the Microsoft Purview portal audit log. After approval, a ",
          { strong: "Global Administrator" },
          " can open ",
          { strong: "Settings > Org Settings > Services > Reports" },
          " in the Microsoft 365 admin center, clear ",
          { strong: "Conceal user, group, and site names in all reports" },
          " and select ",
          { strong: "Save" },
          ". Allow a few minutes for the change to take effect before running a new export.",
        ],
      },
      {
        type: "p",
        text: [
          "Keeping user names concealed is a valid choice when local privacy rules or works-council agreements require it. In that setup, use the aggregate active-user counts to gauge adoption and run license reviews through team owners instead of user-level exports. See ",
          {
            text: "how report privacy affects detection coverage",
            href: "https://docs.licensemeter.com/troubleshooting/report-privacy/",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "join-with-assignments",
        text: "Join the usage report with current license assignments",
      },
      {
        type: "p",
        text: [
          "Because the usage report includes everyone who held a Copilot license at any point over the past 180 days, you must join it with today's license assignments before building a review list. Joining also shows whether an account is disabled and whether the license is assigned directly or through a group.",
        ],
      },
      {
        type: "p",
        text: [
          "In the Microsoft 365 admin center, open ",
          { strong: "Billing > Licenses" },
          " and select your Copilot product. Direct assignments list individual users; group-based assignments list the group name, so open ",
          { strong: "Teams & groups > Active teams & groups" },
          " to see group members. Microsoft says you must be at least a License Administrator or User Administrator to assign or unassign licenses, so a reporting role alone will not be enough to act on what you find. See ",
          {
            text: "Microsoft's guide to assigning and unassigning licenses",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/assign-licenses-to-users?view=o365-worldwide",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "In Microsoft Graph PowerShell, read tenant SKUs and licensed users with ",
          { strong: "User.Read.All" },
          " and ",
          { strong: "Organization.Read.All" },
          ", as documented in ",
          {
            text: "Microsoft's guide to viewing licensed users with PowerShell",
            href: "https://learn.microsoft.com/en-us/microsoft-365/enterprise/view-licensed-and-unlicensed-users-with-microsoft-365-powershell?view=o365-worldwide",
          },
          ". Run ",
          { strong: "Get-MgSubscribedSku" },
          " first to confirm the exact ",
          { strong: "SkuPartNumber" },
          " in your tenant (",
          {
            text: "Microsoft's licensing service plan reference",
            href: "https://learn.microsoft.com/en-us/entra/identity/users/licensing-service-plan-reference",
          },
          " lists ",
          { strong: "Microsoft_365_Copilot" },
          " for Copilot for Microsoft 365 and ",
          { strong: "Microsoft_365_Copilot_EDU" },
          " for Microsoft 365 Copilot (Education Faculty), so your tenant may hold more than one Copilot SKU and the script below needs adjusting to match), then join those users with your exported CSV on ",
          { strong: "UserPrincipalName" },
          " when report names are visible.",
        ],
      },
      {
        type: "code",
        label:
          "Microsoft Graph PowerShell: join current Copilot license holders with the usage CSV",
        code: "Connect-MgGraph -Scopes 'User.Read.All', 'Organization.Read.All'\n$sku = Get-MgSubscribedSku -All | Where-Object SkuPartNumber -eq 'Microsoft_365_Copilot'\n$licensed = Get-MgUser -Filter \"assignedLicenses/any(x:x/skuId eq $($sku.SkuId))\" `\n  -ConsistencyLevel eventual -CountVariable copilotCount -All `\n  -Property UserPrincipalName, DisplayName, AccountEnabled\n\n$usageByUpn = @{}\nImport-Csv copilot-usage.csv | ForEach-Object {\n  if ($_.'User Principal Name') {\n    $usageByUpn[$_.'User Principal Name'.ToLowerInvariant()] = $_\n  }\n}\n\n$licensed | ForEach-Object {\n  $row = $usageByUpn[$_.UserPrincipalName.ToLowerInvariant()]\n  [pscustomobject]@{\n    UserPrincipalName = $_.UserPrincipalName\n    AccountEnabled    = $_.AccountEnabled\n    LastActivityDate  = $row.'Last Activity Date'\n  }\n}",
      },
      {
        type: "table",
        caption: "How to read the join between assignments and Copilot usage",
        head: ["What you see", "What it means", "Next step"],
        rows: [
          [
            ["Licensed today, recent Last Activity Date"],
            ["The user triggered at least one Copilot action recently."],
            ["Keep the seat out of the idle review list."],
          ],
          [
            ["Licensed today, stale or blank Last Activity Date"],
            ["No recorded Copilot action within your review window."],
            [
              "Treat as a candidate for review after checking assignment date and user context.",
            ],
          ],
          [
            ["Not licensed today, row present in CSV"],
            [
              "Historical row from the 180-day window after the license was removed.",
            ],
            ["Ignore for active seat reclamation."],
          ],
          [
            ["Licensed today, missing from CSV"],
            ["Newly assigned seat, or activity not yet reported."],
            [
              "Check when the seat was assigned in your own change records, and allow for the 48-hour report delay.",
            ],
          ],
        ],
      },
      {
        type: "h2",
        id: "activity-is-not-value",
        text: "Activity is not value: practical checks before any license change",
      },
      {
        type: "p",
        text: [
          "A last activity date or prompt count tells you only that someone triggered a Copilot feature on a given day. It does not measure whether Copilot saved time, improved output quality or fits the person's role. One curiosity prompt during a rollout does not prove ongoing value, and a quiet month does not automatically mean the license is wasted.",
        ],
      },
      {
        type: "p",
        text: [
          "Before removing or reassigning any Copilot seat, run these practical checks:",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Rule out known reporting gaps." },
            " Beyond the 48-hour reporting delay, Microsoft notes two cases where a user's last activity date can be blank or off: rare cases where the user only tried Copilot within less than 24 hours of license assignment and never afterward, and delayed client event uploads for Word, Excel, PowerPoint, OneNote or Outlook (for example, when someone disconnects from the internet right after an action).",
          ],
          [
            { strong: "Check overall account activity first." },
            " If the account is disabled or inactive across all Microsoft 365 workloads, address offboarding or account inactivity rather than only the Copilot add-on. See ",
            {
              text: "how to find inactive users in Microsoft 365",
              href: "/blog/find-inactive-users-microsoft-365",
            },
            ".",
          ],
          [
            { strong: "Treat usage data as a prompt to ask, not a verdict." },
            " The same principle applies as when you ",
            {
              text: "check whether Microsoft 365 E5 assignments need review",
              href: "/blog/check-microsoft-365-e5-assignments",
            },
            ": reports narrow the list of seats to verify, while the user or manager confirms whether the license is still needed or whether the person simply needs enablement.",
          ],
          [
            { strong: "Check direct versus group assignment." },
            " Group-based assignments appear on the Licenses page under the group name, not the user, so a seat granted through a group is freed by changing the group assignment or membership, not by editing the user. Microsoft warns that a user can be unlicensed until group-based licensing finishes processing a membership change, and that group license changes need at least a Groups Administrator, License Administrator or User Administrator.",
          ],
          [
            { strong: "Record the assignment before changing anything." },
            " Identify the affected account and services, check retention and downstream access, and write down the current assignments before making any license change. Microsoft documents unassigning per product: under Billing > Licenses, select the product, select the users, then select Unassign licenses.",
          ],
        ],
      },
      {
        type: "h2",
        id: "review-in-licensemeter",
        text: "What LicenseMeter shows for Copilot seats",
      },
      {
        type: "p",
        text: [
          "LicenseMeter's read-only Microsoft 365 connector reads directory users, assigned licenses, available Copilot usage reports through ",
          { strong: "Reports.Read.All" },
          " and report-privacy settings through ",
          { strong: "ReportSettings.Read.All" },
          ". It does not request mailbox, calendar, Teams message, OneDrive file or SharePoint document content.",
        ],
      },
      {
        type: "p",
        text: [
          "When per-user reporting is identifiable, the ",
          { strong: "Copilot seat unused" },
          " rule joins the Copilot usage report against current Copilot assignments and flags users whose last Copilot activity is more than 60 days old, or who never used Copilot at all. See ",
          {
            text: "unused Microsoft 365 Copilot licenses",
            href: "/waste/unused-copilot-licenses",
          },
          " and ",
          {
            text: "the detection rules reference",
            href: "https://docs.licensemeter.com/findings/rules/",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "LicenseMeter does not change report privacy on your behalf. If the tenant conceals user names, LicenseMeter reports the aggregate count of Copilot seats with no usage and prices only the portion not already covered by per-user findings. Check ",
          { strong: "Settings > Detection capabilities" },
          " for ",
          { strong: "Identifiable usage reports" },
          ", ",
          { strong: "Entra ID P1 sign-in activity" },
          " and ",
          { strong: "Copilot usage data" },
          ". An unavailable capability explains a limit in the evidence; it is not evidence that every Copilot seat is in use. Confirm report availability and adoption context before acting on any finding.",
        ],
      },
      {
        type: "h2",
        id: "faq",
        text: "Frequently asked questions",
      },
      {
        type: "list",
        items: [
          [
            {
              strong:
                "How do I audit assigned Microsoft 365 Copilot licenses and identify people who haven't used Copilot?",
            },
            " ",
            "List the users who hold a Copilot license today, join them with the Copilot usage user detail report from Microsoft Graph or the admin center, and flag seats with a blank or old Last Activity Date. The script at the top of this guide does that with Get-MgSubscribedSku, Get-MgUser and the v1.0 /copilot/reports endpoint. Check when each seat was assigned and ask the user or manager before you remove it.",
          ],
          [
            {
              strong: "How do I track Copilot usage over time?",
            },
            " The admin center report and Graph /copilot/reports endpoint cover rolling 7, 28, 90 or 180-day windows (Trend view shows daily chart trends, and admin center By day user exports only allow one date in the seven-day window ending on the report refresh date), while per-user last-activity columns hold only each user's latest date. To keep longer per-user history, export the user detail report on a regular schedule and store each dated snapshot alongside current license assignments. Each /copilot/reports row includes Report Refresh Date, Report Period, prompt and active-day totals and per-app last activity dates (such as Teams, Word, Excel, PowerPoint, Outlook, OneNote, Loop, Copilot Chat and Edge). Activity for a UTC day typically appears within 48 hours of the end of that day, and daily validation checks can update the past three days as gaps are filled, so avoid treating the most recent days in a pull as final.",
          ],
          [
            {
              strong:
                "How quickly does Copilot activity show up in the usage report?",
            },
            " Microsoft says activity for a given day typically becomes available within 48 hours of the end of that UTC day, and daily validation checks run across the past three days to fill gaps.",
          ],
          [
            {
              strong:
                "Why do users who no longer have a Copilot license still appear in the table?",
            },
            " The user-level table includes all users who held a Microsoft Copilot license at any point over the past 180 days, even if the license was later removed. Join the export with current license assignments before taking action.",
          ],
          [
            {
              strong:
                "Why does the report show anonymized strings instead of user names?",
            },
            " Microsoft conceals user, group and site names by default since September 1, 2021. After internal approval, a Global Administrator can clear Conceal user, group, and site names in all reports under Settings > Org Settings > Services > Reports; the change is logged in the Microsoft Purview audit log.",
          ],
          [
            {
              strong:
                "Can I use Microsoft Purview audit logs to measure Copilot usage instead?",
            },
            " Microsoft states that Purview audit log data is built for data security and compliance, not Copilot usage reporting, and aggregated metrics built from it may not match official Copilot usage reports. Microsoft recommends using the Microsoft Copilot usage report in the admin center or the Copilot Dashboard in Viva Insights.",
          ],
          [
            {
              strong:
                "Is the Microsoft Graph Copilot usage user detail API in v1.0?",
            },
            " Microsoft's reference lists a v1.0 URL under /copilot/reports/getMicrosoft365CopilotUsageUserDetail, which requires Reports.Read.All and returns usage data only for users who hold a Microsoft 365 Copilot license. The older reportRoot function under /reports is documented for beta only, and Microsoft states that beta APIs are subject to change and not supported in production applications.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "For a recurring review, see which ",
          {
            text: "tools track unused Copilot licenses",
            href: "/compare/unused-copilot-license-tools",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "no-script-licensemeter-free",
        text: "No script: the same check with the LicenseMeter Free plan",
      },
      {
        type: "p",
        text: [
          "If you would rather not write, schedule and maintain this script, the LicenseMeter Free plan runs the same check without one. Connect a Microsoft 365 tenant read-only with admin consent, and the nightly sync produces the ",
          {
            text: "Copilot seat unused",
            href: "/waste/unused-copilot-licenses",
          },
          " finding, priced per seat per month, with PDF and CSV exports. The rule joins the Copilot usage report with current assignments and flags users whose last Copilot activity is more than 60 days old, or who never used Copilot, when per-user reporting is identifiable.",
        ],
      },
      {
        type: "p",
        text: [
          "Free has no time limit, needs no card and has no seat or tenant limit. You can connect as many tenants as you like, and the portfolio view across client tenants is included, so an MSP can compare client tenants side by side without a paid plan. Free comes without support. Pro and MSP add email support, a signed DPA and optional one-click ",
          {
            text: "Reclaim",
            href: "https://docs.licensemeter.com/findings/reclaim/",
          },
          ". See ",
          {
            text: "the plans",
            href: "/pricing",
          },
          " and ",
          {
            text: "how MSPs use the portfolio",
            href: "/msp",
          },
          ".",
          " If your tenant conceals user names in reports, LicenseMeter reports an aggregate count of idle Copilot seats instead of names.",
        ],
      },
    ],
  },
  {
    slug: "verify-license-removal-after-offboarding",
    title:
      "How to verify a Microsoft 365 license was removed after offboarding",
    description:
      "Read licenseAssignmentStates in Microsoft Graph to confirm a leaver's Microsoft 365 license is gone, then compare the seat count and check errors.",
    seoTitle: "Verify M365 license removal after offboarding",
    seoDescription:
      "Confirm a leaver's Microsoft 365 license is really gone: check licenseAssignmentStates in Graph, compare seat counts and catch assignment errors.",
    excerpt:
      "To verify that a Microsoft 365 license was removed after offboarding, read the user's licenseAssignmentStates in Microsoft Graph and confirm that no assignment of that product remains, whether it was direct or inherited from a group. Then compare the product's assigned count with the count from before the change, and check LicenseMeter after the next sync to see whether the account still matches the finding.",
    publishedOn: "2026-12-02",
    updatedOn: "2026-12-14",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "See which departed accounts still hold licenses",
      body: "LicenseMeter uses its read-only connector to flag disabled accounts that still hold licenses. The finding resolves when a sync confirms the account no longer meets the rule.",
      primary: {
        label: "Review the finding",
        href: "/waste/disabled-accounts-still-licensed",
      },
      secondary: {
        label: "See how a removal is verified",
        href: "https://docs.licensemeter.com/findings/workflow/#understand-the-outcome",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "To verify that a Microsoft 365 license was removed, read the user's ",
          { strong: "licenseAssignmentStates" },
          " in Microsoft Graph and confirm that no entry for that product remains, whether it was assigned directly or inherited from a group (",
          { strong: "assignedByGroup" },
          "). Then compare the product's assigned seat count with the count from before the change.",
        ],
      },
      {
        type: "p",
        text: [
          "This guide covers one leaver, after the removal has been done or ordered. To clean up many disabled accounts, see ",
          {
            text: "how to remove licenses from disabled Microsoft 365 users",
            href: "/blog/remove-license-from-disabled-user",
          },
          ". For a tenant-wide process, use the ",
          {
            text: "license audit and reclamation checklist",
            href: "/blog/license-audit-reclamation-checklist",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "the-checks",
        text: "The checks at a glance",
      },
      {
        type: "steps",
        items: [
          {
            title: "Find out how the license was assigned.",
            body: [
              "The user may have held it directly, through a group, or both.",
            ],
          },
          {
            title: "Read the assignment state and any error.",
            body: [
              "Match entries by product SKU. Check any remaining assignment or error before calling the removal complete.",
            ],
          },
          {
            title: "Compare the assigned seat count.",
            body: [
              "Compare the product's assigned count with the count from before the change.",
            ],
          },
          {
            title: "Check before you remove anything else.",
            body: [
              "Holds, the 30-day Exchange Online period and retention matter if a leftover assignment needs removing.",
            ],
          },
          {
            title: "Confirm in LicenseMeter after the next sync.",
            body: [
              "Check whether the finding resolved. If it stays open, read the sync history and check for other assignments.",
            ],
          },
        ],
      },
      {
        type: "h2",
        id: "check-assignment-source",
        text: "Check whether the license was direct, inherited or both",
      },
      {
        type: "p",
        text: [
          "The assignment source tells you where to check for a remaining license. In the Microsoft 365 admin center, open ",
          { strong: "Billing > Licenses" },
          " and select the product. A direct assignment lists the user individually. A group assignment lists the group's name instead of its members. To see who receives the license through that group, open ",
          { strong: "Teams & groups > Active teams & groups" },
          " and view its members. To inspect one user directly, open ",
          { strong: "Users > Active users" },
          ", select the user, and check ",
          { strong: "Licenses and Apps" },
          ". See ",
          {
            text: "Microsoft's guide to assigning and unassigning licenses",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/assign-licenses-to-users?view=o365-worldwide",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "If the leaver also had Adobe seats, see ",
          {
            text: "how to audit Adobe and Microsoft licenses in the same review",
            href: "/blog/audit-adobe-and-microsoft-licenses",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "In Microsoft Graph, the user's ",
          { strong: "assignedLicenses" },
          " property includes inherited licenses and does not differentiate between direct and inherited ones. Read ",
          { strong: "licenseAssignmentStates" },
          " instead. Its ",
          { strong: "assignedByGroup" },
          " field is null for a direct assignment and holds the group's ID for an inherited one. See ",
          {
            text: "Microsoft's licenseAssignmentState reference",
            href: "https://learn.microsoft.com/en-us/graph/api/resources/licenseassignmentstate?view=graph-rest-beta",
          },
          ".",
        ],
      },
      {
        type: "code",
        label: "Microsoft Graph PowerShell: read one user's assignment states",
        code: 'Get-MgBetaUser -UserId "<UserId or UPN>" -Property LicenseAssignmentStates |\n  Select-Object -ExpandProperty LicenseAssignmentStates',
      },
      {
        type: "p",
        text: [
          "Microsoft Graph does not return licenseAssignmentStates by default, so request it explicitly with $select (or -Property LicenseAssignmentStates in PowerShell), or a successful read comes back without it. Microsoft lists the permissions that can read user properties in its ",
          {
            text: "Get a user reference",
            href: "https://learn.microsoft.com/en-us/graph/api/user-get?view=graph-rest-beta",
          },
          ". The same product can be assigned both ways. Check every entry with the product’s skuId. The seat stays assigned if the user still receives the product through a group.",
        ],
      },
      {
        type: "h2",
        id: "read-assignment-state",
        text: "Read the assignment state and any error",
      },
      {
        type: "p",
        text: [
          "Each entry in licenseAssignmentStates carries a ",
          { strong: "state" },
          " (Active, ActiveWithError, Disabled or Error), an ",
          { strong: "error" },
          ", and ",
          { strong: "lastUpdatedDateTime" },
          ", the timestamp when the state of the assignment was last updated. Microsoft's reference says error is null on a successful assignment, and Graph responses can also report \"None\". After a successful removal, the product's entry for that user should be gone. The user's ",
          {
            text: "licenseDetails",
            href: "https://learn.microsoft.com/en-us/graph/api/user-list-licensedetails?view=graph-rest-beta",
          },
          " cover directly assigned licenses and those assigned through licensed groups, so the product should be missing there as well. In PowerShell, ",
          { strong: "Get-MgBetaUserLicenseDetail -UserId" },
          " with the user's object ID or UPN lists them. Verify that both lookups succeeded before treating an empty result as evidence of removal.",
        ],
      },
      {
        type: "table",
        caption: "What an assignment entry tells you after a removal",
        head: ["What you see", "What it means", "What to do"],
        rows: [
          [
            [
              "No entry for the product, and the product is missing from the user's license details",
            ],
            ["The assignment is released for this user."],
            ["Move on to the seat count."],
          ],
          [
            [
              "Active assignment and ",
              { strong: "assignedByGroup" },
              " is null",
            ],
            ["The license is still assigned directly."],
            [
              "Remove it as described in the ",
              {
                text: "removal guide",
                href: "/blog/remove-license-from-disabled-user#remove-in-admin-center",
              },
              ".",
            ],
          ],
          [
            [
              "Active assignment and ",
              { strong: "assignedByGroup" },
              " holds a group ID",
            ],
            ["The user still inherits the license from that group."],
            [
              "Check whether the user should leave the group. Unassigning the license from the group affects everyone who gets it through that group. See ",
              {
                text: "removing a group-based license",
                href: "/blog/remove-license-from-disabled-user#remove-group-based-license",
              },
              ".",
            ],
          ],
          [
            ["State is Error or ActiveWithError, with an error value"],
            [
              "The assignment did not apply cleanly. Microsoft documents CountViolation, MutuallyExclusiveViolation, DependencyViolation, ProhibitedInUsageLocationViolation, UniquenessViolation and Other. For the dependency case, see ",
              {
                text: "how to fix a DependencyViolation error when removing a license",
                href: "/blog/fix-dependencyviolation-license-removal",
              },
              ".",
            ],
            [
              "In ",
              { strong: "Billing > Licenses" },
              ", select the product, open the ",
              { strong: "Errors & issues" },
              " tab, select the user and read the error. If the assignment should stay, fix the cause and select ",
              { strong: "Reprocess" },
              ". Reprocessing tries to apply the license again. If the user should lose a group-based assignment, remove the membership that grants it.",
            ],
          ],
          [
            ["A direct entry appears after you removed a group license"],
            [
              "Microsoft gives the example of a user with Audio Conferencing assigned directly. If you remove a group license that supplies Skype for Business, removal can fail or the inherited license can become a direct assignment.",
            ],
            [
              "Remove or reassign the dependent service before you remove the prerequisite.",
            ],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Group-based errors surface late. Microsoft notes that unlike direct assignment, where errors appear immediately, group-based licensing records the failure on the user object and surfaces it later in the admin portal. Processing time also varies with tenant size and current load, and in certain high load situations license changes for groups can take a long time. Microsoft gives no fixed time, so read the entry's state and lastUpdatedDateTime rather than waiting on a clock. See ",
          {
            text: "Microsoft's group license guide",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/manage-group-licenses?view=o365-worldwide",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "confirm-seat-count",
        text: "Compare the assigned seat count",
      },
      {
        type: "p",
        text: [
          "In ",
          { strong: "Billing > Licenses" },
          ", find the product and compare its assigned seat count with your baseline. The product row may combine multiple subscriptions with the same product name.",
        ],
      },
      {
        type: "p",
        text: [
          "Other assignments and removals can change the total. If the count is inconclusive or you have no baseline, use the user's assignment and license details to verify the removal. For purchased quantities, ",
          { strong: "Your products" },
          " shows a row per subscription.",
        ],
      },
      {
        type: "p",
        text: [
          "Unassigning a license frees the seat for reassignment. It does not by itself lower what you pay. Microsoft suggests removing the licenses from your subscription if you do not plan to reassign them, so that you are not paying for more than you need. In ",
          { strong: "Billing > Your products" },
          ", select the subscription and choose ",
          { strong: "Remove licenses" },
          ". The ",
          {
            text: "removal guide",
            href: "/blog/remove-license-from-disabled-user#reduce-subscription-quantity",
          },
          " has the steps. Check ",
          {
            text: "Microsoft’s subscription rules",
            href: "https://learn.microsoft.com/en-us/microsoft-365/commerce/licenses/buy-licenses?view=o365-worldwide",
          },
          " for when a reduction can take effect.",
        ],
      },
      {
        type: "h2",
        id: "checks-before-removing-more",
        text: "Check before you remove anything else",
      },
      {
        type: "p",
        text: [
          "If the checks above show a leftover assignment, the next step changes access again. Check these first.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Holds." },
            " If the mailbox is under a hold or must be preserved, check the retention requirements before changing the license. Microsoft documents an inactive mailbox workflow that applies a hold while the mailbox is correctly licensed, then deletes the corresponding account. See ",
            {
              text: "Microsoft’s inactive mailbox guidance",
              href: "https://learn.microsoft.com/en-us/purview/create-and-manage-inactive-mailboxes",
            },
            ".",
          ],
          [
            { strong: "The 30-day mailbox period." },
            " By default, removing the Exchange Online license disconnects a regular mailbox without a hold immediately. Reassign an Exchange Online license within 30 days to reconnect it before permanent deletion. See ",
            {
              text: "Microsoft’s mailbox recovery guidance",
              href: "https://learn.microsoft.com/en-us/troubleshoot/exchange/user-and-shared-mailboxes/no-soft-deleted-mailbox-after-license-removal",
            },
            ". If your tenant has ",
            {
              text: "Exchange Online Delicensing Resiliency",
              href: "https://learn.microsoft.com/en-us/exchange/recipients-in-exchange-online/manage-user-mailboxes/exchange-online-delicensing-resiliency",
            },
            " enabled, the user can appear unlicensed in Microsoft Entra and the admin center while mailbox access continues during an additional 30-day grace period unless you expedite delicensing.",
          ],
          [
            { strong: "OneDrive." },
            " Preserve or transfer needed files before removing a license that provides OneDrive. If the user account stays in place, an unlicensed OneDrive can still be archived and eventually be subject to deletion if it remains unpaid. Microsoft’s ",
            {
              text: "unlicensed OneDrive policy",
              href: "https://learn.microsoft.com/en-us/sharepoint/unlicensed-onedrive-accounts",
            },
            " explains the timelines and the exceptions for education, GCC and DoD customers.",
          ],
          [
            { strong: "Installed apps." },
            " If the person still has Microsoft 365 apps installed, they see Unlicensed Product and activation errors after the license is removed.",
          ],
          [
            { strong: "Other products in the group." },
            " Before you change group membership, check which other products the group assigns and whether the person still needs any of them.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "If a removal turns out to be wrong, LicenseMeter's documentation says reassigning the original license may restore access if a seat remains available, but does not guarantee recovery of data already deleted under a service's retention rules. For a leaver whose mailbox becomes a shared mailbox, see ",
          {
            text: "the licensing checks for shared mailboxes",
            href: "/blog/shared-mailbox-license",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "confirm-in-licensemeter",
        text: "Confirm the result in LicenseMeter after the next sync",
      },
      {
        type: "p",
        text: [
          "LicenseMeter's Microsoft 365 connector is read-only, so it reports what Microsoft returns at sync time. Its documentation says to perform an approved license change through the provider's administration tools and then refresh LicenseMeter to verify the result. See the ",
          {
            text: "remediation workflow",
            href: "https://docs.licensemeter.com/findings/workflow/",
          },
          ".",
        ],
      },
      {
        type: "steps",
        items: [
          {
            title: "Run or wait for a sync.",
            body: [
              "A scheduled live sync runs daily at 03:00 UTC on the hosted service. An Admin or Owner can select ",
              { strong: "Sync now" },
              " to refresh sooner. Viewers cannot run refreshes.",
            ],
          },
          {
            title: "Check the run.",
            body: [
              { strong: "Last synced" },
              " on Overview shows freshness, but a recent timestamp does not by itself prove that every provider returned every signal. In ",
              { strong: "Settings > Sync history" },
              ", success means the run completed, partial means some source steps did not complete, and failed needs investigation before you rely on fresh results. See ",
              {
                text: "verify your first sync",
                href: "https://docs.licensemeter.com/getting-started/first-sync/",
              },
              " for recovery steps.",
            ],
          },
          {
            title: "Find the finding.",
            body: [
              "LicenseMeter resolves a finding automatically when its condition is no longer present. A verified license removal adds to ",
              { strong: "Realized savings (30d)" },
              " when it can be credited. Other resolutions appear under ",
              { strong: "No longer flagged" },
              ". A workflow status alone does not verify the outcome.",
            ],
          },
          {
            title: "Read what is left.",
            body: [
              "If the finding stays open, check that the Microsoft source step completed, then see which paid assignments still match the rule. A different product can keep a disabled account flagged. See ",
              {
                text: "the detection rules",
                href: "https://docs.licensemeter.com/findings/rules/",
              },
              ".",
            ],
          },
        ],
      },
      {
        type: "p",
        text: [
          "Savings on the invoice still depend on the contract and billing cycle.",
        ],
      },
      {
        type: "note",
        title: "If you removed the license with one-click reclaim",
        text: [
          "Reclaim is included in the ",
          { text: "Pro and MSP plans", href: "/pricing" },
          " and stays off until a workspace Owner connects it. The request page shows each user as Removed, Skipped or Failed, with the reason. Reclaim removes only direct assignments and skips a product if the user still receives it through a group. If an entry is Skipped, read the reason before choosing what to check next. The findings a removal resolves close as License removed. Undo is available for 14 days while reclaim stays connected, provided a seat is available. See ",
          {
            text: "the reclaim documentation",
            href: "https://docs.licensemeter.com/findings/reclaim/",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "faq",
        text: "Frequently asked questions",
      },
      {
        type: "list",
        items: [
          [
            { strong: "How long until the seat is released?" },
            " Microsoft does not publish a fixed time for group-based changes. It says processing time varies based on tenant size and current load. Read the assignment entry and its lastUpdatedDateTime instead of waiting.",
          ],
          [
            { strong: "Does LicenseMeter show the change right away?" },
            " No. It reads Microsoft on its next sync, which is the scheduled daily run at 03:00 UTC on the hosted service, or a run an Admin or Owner starts with Sync now.",
          ],
          [
            { strong: "Is the mailbox deleted when the license is removed?" },
            " By default, a regular Exchange Online mailbox without a hold disconnects immediately when its license is removed. Reassign the license within 30 days to reconnect it before permanent deletion.",
          ],
          [
            { strong: "Does deleting the account release the license?" },
            " Microsoft says that when you delete a user account, their license is immediately available to assign to someone else. Settle OneDrive and mailbox retention before you delete an account. See ",
            {
              text: "how to reclaim licenses from deleted users",
              href: "/blog/reclaim-licenses-from-deleted-users",
            },
            ".",
          ],
          [
            {
              strong:
                "The seat is free in Microsoft but the finding is still open. Why?",
            },
            " The sync may not have run since the change, or the run may have been partial or failed. Check Last synced and Sync history. If the run succeeded, another assignment on the account may still match the finding's rule.",
          ],
          [
            {
              strong:
                "What action should be taken first if a DependencyViolation error appears when a license is removed?",
            },
            " Find which other assigned product or service plan still depends on the license. Remove or reassign that dependent product or service plan first, then remove the prerequisite license and reprocess the assignment. See ",
            {
              text: "how to fix a DependencyViolation error when removing a license",
              href: "/blog/fix-dependencyviolation-license-removal",
            },
            ".",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "After verifying an individual removal, ",
          {
            text: "check for other disabled accounts that still hold licenses",
            href: "/waste/disabled-accounts-still-licensed",
          },
          ". For ongoing audits, see the ",
          {
            text: "comparison of Microsoft 365 license management tools",
            href: "/compare/best-microsoft-365-license-management-tools",
          },
          ".",
        ],
      },
    ],
  },
  {
    slug: "find-unused-microsoft-365-licenses",
    title: "How to find unused Microsoft 365 licenses",
    description:
      "Find unused Microsoft 365 licenses with admin center reports, Microsoft Graph and PowerShell, or LicenseMeter. Compare permissions and limits.",
    excerpt:
      "To find unused Microsoft 365 licenses, look for three things: seats you pay for that nobody holds, licenses assigned to disabled accounts, and licenses on accounts with no recent activity. In the Microsoft 365 admin center, the Licenses page, the Active users report and the Entra user list show the inputs, and you join them by hand. Microsoft Graph or PowerShell can list each user's assigned licenses next to their last successful sign-in from a single users query. Treat every result as a candidate to confirm with the account owner, not as an instruction to remove a license.",
    publishedOn: "2026-12-01",
    updatedOn: "2026-12-13",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "See which seats are unused in your tenant",
      body: "LicenseMeter's read-only connector checks unassigned seats, disabled accounts and inactive licensed users every night and prices each finding.",
      primary: {
        label: "Review the unassigned seats finding",
        href: "/waste/unassigned-microsoft-365-licenses",
      },
      secondary: {
        label: "Review inactive licensed users",
        href: "/waste/inactive-licensed-users",
      },
    },
    body: [
      {
        type: "p",
        text: [{ strong: "Last updated: 2026-12-13." }],
      },
      {
        type: "h2",
        id: "the-steps",
        text: "The method at a glance",
      },
      {
        type: "steps",
        items: [
          {
            title: "Choose a cutoff.",
            body: [
              "Decide how many days without activity count as unused. Microsoft says 90 to 180 days is reasonable for many organizations.",
            ],
          },
          {
            title: "Count seats nobody holds.",
            body: [
              "Compare the licenses you bought with the licenses assigned, per product.",
            ],
          },
          {
            title: "List licensed accounts that are disabled or inactive.",
            body: [
              "Join each user's assigned licenses with their last activity and sign-in dates.",
            ],
          },
          {
            title: "Read the gaps in the data.",
            body: [
              "Blank dates, concealed names and group-based licenses all change what a result means.",
            ],
          },
          {
            title: "Confirm before you remove anything.",
            body: [
              "Each result is a candidate. Ask the owner and check mailboxes.",
            ],
          },
        ],
      },
      {
        type: "h2",
        id: "what-counts-as-unused",
        text: "What counts as an unused license",
      },
      {
        type: "list",
        items: [
          [
            { strong: "Unassigned seats." },
            " You pay for the seat, but no user or group holds it. The fix is a smaller subscription, not a removal from a user. When you can reduce it depends on your agreement.",
          ],
          [
            { strong: "Licenses on disabled accounts." },
            " The account is disabled, but it still holds a paid assignment. See ",
            {
              text: "how to remove licenses from disabled Microsoft 365 users",
              href: "/blog/remove-license-from-disabled-user",
            },
            ".",
          ],
          [
            { strong: "Licenses on inactive accounts." },
            " The account is enabled, but nothing shows recent use. Microsoft suggests a window of 90 to 180 days, and warns that people can be away for legitimate reasons, such as leave. See ",
            {
              text: "Microsoft's guidance on inactive accounts",
              href: "https://learn.microsoft.com/en-us/entra/identity/monitoring-health/howto-manage-inactive-user-accounts",
            },
            " and our guide to ",
            {
              text: "finding inactive users in Microsoft 365",
              href: "/blog/find-inactive-users-microsoft-365",
            },
            ".",
          ],
        ],
      },
      {
        type: "h2",
        id: "admin-center",
        text: "Find them in the Microsoft 365 admin center",
      },
      {
        type: "steps",
        items: [
          {
            title: "See who holds each product",
            body: [
              "Open ",
              { strong: "Billing > Licenses" },
              " and select a product. Direct assignments list the user. Group-based assignments list the group name, so open ",
              { strong: "Teams & groups > Active teams & groups" },
              " to see who receives the license through it. The page may add up several subscriptions of the same product. See ",
              {
                text: "Microsoft's assign or unassign licenses page",
                href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/assign-licenses-to-users?view=o365-worldwide",
              },
              ".",
            ],
          },
          {
            title: "Check last activity per workload",
            body: [
              "Open ",
              { strong: "Reports > Usage" },
              ", select ",
              { strong: "Microsoft 365 apps" },
              ", then the ",
              { strong: "Active users" },
              " tab. Use ",
              { strong: "Choose columns" },
              " for the last active dates of Exchange, OneDrive, SharePoint, Viva Engage and Microsoft Teams, and select ",
              { strong: "Export" },
              " for a CSV of all users. The report also shows whether each user has an Exchange, OneDrive, SharePoint, Viva Engage or Teams license, but not which product it comes from. See ",
              {
                text: "Microsoft's Active users report",
                href: "https://learn.microsoft.com/en-us/microsoft-365/admin/activity-reports/active-users-ww?view=o365-worldwide",
              },
              ".",
            ],
          },
          {
            title: "Add the last sign-in in Microsoft Entra",
            body: [
              "In the Microsoft Entra admin center, sign in as at least a Reports Reader, open ",
              { strong: "Entra ID > Users" },
              ", add the ",
              { strong: "Last interactive sign-in time" },
              " column, and filter with ",
              { strong: "<=" },
              " and your cutoff date.",
            ],
          },
        ],
      },
      {
        type: "p",
        text: [
          "Microsoft says Entra ID has no built-in report for inactive user accounts, so you join these views yourself, for example in a spreadsheet. Usage reports conceal user names by default; our ",
          {
            text: "inactive users guide",
            href: "/blog/find-inactive-users-microsoft-365#concealed-user-names",
          },
          " covers how to change that after internal approval.",
        ],
      },
      {
        type: "h2",
        id: "microsoft-graph",
        text: "Find them with Microsoft Graph or PowerShell",
      },
      {
        type: "p",
        text: [
          "Graph can answer the seat question and the activity question in two calls. The permissions below are the ones Microsoft documents for the properties used here.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Seats bought and assigned: " },
            "GET /subscribedSkus returns, per product, prepaidUnits and consumedUnits. consumedUnits is the number of licenses assigned, and prepaidUnits.enabled is the number of units enabled for the active subscription. The least privileged permission Microsoft lists is LicenseAssignment.Read.All. See ",
            {
              text: "the subscribedSku resource",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/subscribedsku?view=graph-rest-1.0",
            },
            " and ",
            {
              text: "List subscribedSkus",
              href: "https://learn.microsoft.com/en-us/graph/api/subscribedsku-list?view=graph-rest-1.0",
            },
            ".",
          ],
          [
            { strong: "Assigned licenses and last sign-in per user: " },
            "GET /users with $select for assignedLicenses, accountEnabled and signInActivity. User.Read.All reads the users. signInActivity also needs AuditLog.Read.All and a Microsoft Entra ID P1 or P2 license in the tenant. When signInActivity is selected, the maximum page size is 500. See ",
            {
              text: "List users",
              href: "https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-1.0",
            },
            ".",
          ],
          [
            { strong: "Which sign-in date to use: " },
            "lastSuccessfulSignInDateTime is the most recent successful interactive or non-interactive sign-in. Microsoft added it on December 1, 2023 and did not backfill it. lastSignInDateTime records the last interactive attempt, successful or not, so it can overstate real use. See ",
            {
              text: "the signInActivity resource",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/signinactivity?view=graph-rest-1.0",
            },
            ".",
          ],
          [
            { strong: "Workload activity: " },
            "GET /reports/getOffice365ActiveUserDetail(period='D90') returns per-user activity detail for one reporting period. It needs Reports.Read.All, and the supported periods are D7, D30, D90 and D180. For delegated access, Microsoft also requires an appropriate Entra role. See ",
            {
              text: "getOffice365ActiveUserDetail",
              href: "https://learn.microsoft.com/en-us/graph/api/reportroot-getoffice365activeuserdetail?view=graph-rest-1.0",
            },
            ".",
          ],
        ],
      },
      {
        type: "code",
        label: "Microsoft Graph requests",
        code: `GET https://graph.microsoft.com/v1.0/subscribedSkus

GET https://graph.microsoft.com/v1.0/users?$select=displayName,userPrincipalName,accountEnabled,assignedLicenses,signInActivity

GET https://graph.microsoft.com/v1.0/users?$filter=signInActivity/lastSuccessfulSignInDateTime le 2026-09-02T00:00:00Z`,
      },
      {
        type: "p",
        text: [
          "The filter on signInActivity cannot be combined with other filterable properties, and 2026-09-02 is 90 days before 2026-12-01. Users without a recorded sign-in have no value to compare, so look at them in the unfiltered list.",
        ],
      },
      {
        type: "code",
        label:
          "The seat and inactivity checks with the Microsoft Graph PowerShell module",
        code: `Connect-MgGraph -Scopes "User.Read.All","AuditLog.Read.All","LicenseAssignment.Read.All"

# Seats you pay for versus seats assigned, per product
Get-MgSubscribedSku | Select-Object SkuPartNumber,
  @{ n = "Purchased"; e = { $_.PrepaidUnits.Enabled } },
  ConsumedUnits,
  @{ n = "Unassigned"; e = { $_.PrepaidUnits.Enabled - $_.ConsumedUnits } }

# Licensed accounts with no successful sign-in since the cutoff
$cutoff = (Get-Date).AddDays(-90)
Get-MgUser -All -Property DisplayName,UserPrincipalName,AccountEnabled,AssignedLicenses,SignInActivity |
  Where-Object { $_.AssignedLicenses.Count -gt 0 } |
  Where-Object {
    $last = $_.SignInActivity.LastSuccessfulSignInDateTime
    -not $last -or $last -lt $cutoff
  } |
  Select-Object DisplayName,UserPrincipalName,AccountEnabled,
    @{ n = "LastSuccessfulSignIn"; e = { $_.SignInActivity.LastSuccessfulSignInDateTime } }`,
      },
      {
        type: "note",
        title: "Check the script in a test tenant first",
        text: [
          "This script only reads. It was written from Microsoft's documentation and its logic was checked with sample objects, but it has not been run against a production tenant, so try it on a test tenant or a small group of users before you rely on the output. The seat count is indicative, because units in Warning or Suspended state are reported separately in prepaidUnits.",
        ],
      },
      {
        type: "h2",
        id: "read-the-results",
        text: "Read the results before you act",
      },
      {
        type: "list",
        items: [
          [
            { strong: "Group-based licenses. " },
            "assignedLicenses includes licenses inherited from groups and does not tell direct and inherited assignments apart. Use licenseAssignmentStates for that. See ",
            {
              text: "the user resource",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/user?view=graph-rest-1.0",
            },
            " and ",
            {
              text: "how to remove a group-based license",
              href: "/blog/remove-license-from-disabled-user#remove-group-based-license",
            },
            ".",
          ],
          [
            { strong: "Blank dates. " },
            "A user with no value in a sign-in or activity column is not proof of inactivity. Check the age of the account and whether the report covers the workload.",
          ],
          [
            { strong: "Sign-in lag. " },
            "Microsoft notes that the last sign-in shown in the Entra admin center can take up to 24 hours to update. Treat dates close to your cutoff with care.",
          ],
          [
            { strong: "Mailboxes. " },
            "Removing a license that includes Exchange Online can start a deletion countdown for the mailbox. Read ",
            {
              text: "whether a shared mailbox needs a license",
              href: "/blog/shared-mailbox-license",
            },
            " and the ",
            {
              text: "reclamation checklist",
              href: "/blog/license-audit-reclamation-checklist",
            },
            " before you remove anything.",
          ],
          [
            { strong: "Expensive suites. " },
            "A recent sign-in does not show that an expensive plan is needed. See ",
            {
              text: "how to check whether E5 assignments need review",
              href: "/blog/check-microsoft-365-e5-assignments",
            },
            ".",
          ],
        ],
      },
      {
        type: "h2",
        id: "estimate-the-cost",
        text: "Estimate what unused licenses cost you",
      },
      {
        type: "p",
        text: [
          "Your own numbers give a better answer than any average: for each product, multiply the unused seats by the price you actually pay per seat per month, then by 12 for the year. Count three groups separately, then treat the total as an estimate to confirm, not a saving you can bank.",
        ],
      },
      {
        type: "steps",
        items: [
          {
            title: "Take the price you actually pay.",
            body: [
              "Match each SKU to the exact line item in your contract, not a list price or a similar product name. If your agreement is billed annually, divide by 12 first so every product uses a monthly per-seat figure.",
            ],
          },
          {
            title: "Count unassigned paid seats.",
            body: [
              "For each paid product (leave out free and trial SKUs, which also appear in subscribedSkus), subtract consumedUnits from the paid enabled seats. If assigned exceeds enabled, treat unassigned seats as zero, then multiply by the monthly price. ",
              {
                text: "A read-only v1.0 script lists the gap per SKU",
                href: "/blog/find-unassigned-microsoft-365-licenses",
              },
              ".",
            ],
          },
          {
            title: "Count licensed disabled accounts.",
            body: [
              "For each disabled account that still holds paid assignments, add the monthly price of every paid license on that account, after setting aside accounts that must keep a license for mailbox holds or retention.",
            ],
          },
          {
            title: "Count licensed inactive accounts.",
            body: [
              "Filter to enabled accounts with no sign-in or workload activity since your cutoff (the PowerShell inactivity query above includes disabled accounts unless you filter on AccountEnabled, which would count a disabled, inactive account twice). Check blank dates and shared or service accounts first, then add the monthly price of every paid license on the remaining accounts.",
            ],
          },
          {
            title: "Add the groups up, then multiply by 12.",
            body: [
              "The monthly total is the sum of the three groups, and the yearly figure is that total multiplied by 12.",
            ],
          },
        ],
      },
      {
        type: "p",
        text: [
          "For example, with 10 unused seats of one product at a price of P per seat per month, the monthly cost is 10 x P and the yearly cost is 10 x P x 12. Replace the 10 and the P with your own figures. This guide does not quote an average waste rate or a price, because the share of unused seats and the price both differ by tenant and by agreement.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Inactive accounts are candidates. " },
            "Confirm each one with the account owner before you count it as a saving. Microsoft warns that people can be away for legitimate reasons, so the inactive group is the least certain of the three.",
          ],
          [
            {
              strong:
                "Unassigning a user license does not lower the bill by itself. ",
            },
            "Microsoft requires you to unassign licenses from users before you can remove those seats from a subscription. Until the subscription quantity drops, freeing a user's seat only saves money when reassigning it avoids buying a new seat.",
          ],
          [
            { strong: "Not every unused seat can be removed before renewal. " },
            "Microsoft says that on an MCA billing account you can only remove licenses within seven days of buying or renewing the subscription (or within seven days of buying mid-period additions), and only when recurring billing is turned on; reductions made after that seven-day period appear on the first invoice after the renewal date. Subscriptions bought through a Microsoft representative, a reseller or a prepaid product key follow separate rules, so check your billing account type, purchase channel and agreement before you plan around a removal date. See ",
            {
              text: "how to prepare a license review before renewal",
              href: "/blog/microsoft-365-license-review-before-renewal",
            },
            " and ",
            {
              text: "Microsoft's buy or remove licenses page",
              href: "https://learn.microsoft.com/en-us/microsoft-365/commerce/licenses/buy-licenses?view=o365-worldwide",
            },
            ".",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "LicenseMeter runs these checks on every plan, including Free, across ",
          { strong: "Overview" },
          ", ",
          { strong: "Findings" },
          ", ",
          { strong: "Licenses & prices" },
          " and the CSV and PDF exports. Priced findings carry a monthly cost from an editable price book prefilled with default list-price estimates for common Microsoft 365 SKUs, while unpriced products start at zero and can understate the total until you enter your contract prices and check ",
          { strong: "Price accuracy" },
          ". LicenseMeter skips the inactivity rules for accounts already flagged as disabled, and its ",
          {
            text: "first-review guide",
            href: "https://docs.licensemeter.com/getting-started/first-review/",
          },
          " likewise warns not to add overlapping findings together as though they were independent savings. On the Pro and MSP plans (and in self-hosted installations), the read-only ",
          {
            text: "MCP server",
            href: "https://docs.licensemeter.com/mcp/",
          },
          " exposes the same figures: ",
          { strong: "list_licenses" },
          " matches the license inventory CSV and returns, per Microsoft 365 product, the purchased, assigned and unassigned paid seats (reported as unused seats) with the monthly price and monthly cost of those unassigned seats, while ",
          { strong: "get_waste_summary" },
          " and ",
          { strong: "list_findings" },
          " cover open findings across unassigned, disabled and inactive seats. Read ",
          {
            text: "how to set contract prices",
            href: "https://docs.licensemeter.com/licenses-and-prices/",
          },
          ", or start from the ",
          {
            text: "unassigned seats finding",
            href: "/waste/unassigned-microsoft-365-licenses",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "compare-the-methods",
        text: "Compare the three methods",
      },
      {
        type: "table",
        caption:
          "Admin center, Graph or PowerShell, and LicenseMeter compared on effort, what each shows and the main limits. Checked 2026-12-01.",
        head: ["Method", "Effort", "What it shows", "Limits"],
        rows: [
          [
            ["Admin center reports"],
            [
              "Manual. Three views to open, export and join in a spreadsheet each time.",
            ],
            [
              "Who holds each product, last active date per workload, last interactive sign-in time in Entra.",
            ],
            [
              "No built-in inactive-accounts report. User names are concealed by default. No cost per finding. A point-in-time view unless you repeat it.",
            ],
          ],
          [
            ["Graph or PowerShell"],
            [
              "A script you write, test and maintain. Needs an admin or app with the permissions above.",
            ],
            [
              "Seat counts, assigned licenses, enabled state and last sign-in for every user.",
            ],
            [
              "Sign-in data needs Entra ID P1 or P2 and AuditLog.Read.All. You handle paging, errors and scheduling. No cost per finding.",
            ],
          ],
          [
            ["LicenseMeter"],
            [
              "One admin consent for read-only permissions, then a nightly sync.",
            ],
            [
              "Findings for unassigned paid seats, disabled accounts still licensed, licenses never used and inactive seats, each with a monthly cost from your price book.",
            ],
            [
              "Depends on the data your tenant exposes, such as sign-in activity and unconcealed report names. Findings are candidates. Removing a license is a separate step.",
            ],
          ],
        ],
      },
      {
        type: "h2",
        id: "where-licensemeter-fits",
        text: "Where LicenseMeter fits",
      },
      {
        type: "p",
        text: [
          "LicenseMeter is a hosted SaaS product at licensemeter.com (it can also be self-hosted). Its Microsoft 365 connector is read-only and runs a sync every night. The ",
          { strong: "Unassigned paid seats" },
          ", ",
          { strong: "Disabled account still licensed" },
          ", ",
          { strong: "Licensed but never active" },
          " and ",
          { strong: "Inactive seat" },
          " findings correspond to the checks in this guide, and each finding carries a monthly cost. The costs come from an editable price book that is prefilled with list-price estimates, so enter your contract prices before you quote a saving. See the ",
          {
            text: "detection rules",
            href: "https://docs.licensemeter.com/findings/rules/",
          },
          ". The Free plan has no time limit. To review seats in Slack, Zoom, Atlassian, Salesforce and Adobe next to Microsoft 365, see ",
          {
            text: "how to review unused seats across Microsoft 365 and other SaaS",
            href: "/blog/review-unused-saas-seats-microsoft-365",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "Sign-in timestamps need a Microsoft Entra ID P1 or P2 license. Without it, detection falls back to the Microsoft 365 usage reports, and concealed report names limit some findings. ",
          {
            text: "Settings > Detection capabilities",
            href: "https://docs.licensemeter.com/troubleshooting/report-privacy/",
          },
          " shows which signals your workspace has. For help choosing between a script and a tool, see ",
          {
            text: "the guide to PowerShell license audits",
            href: "/blog/powershell-license-audit-enough",
          },
          ". To compare LicenseMeter with other tools and the admin center, see ",
          {
            text: "Microsoft 365 license management tools, compared with prices",
            href: "/compare/best-microsoft-365-license-management-tools",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "LicenseMeter does not remove a license on its own. You can act on a finding with a generated PowerShell script that your admins review and run, or, on the hosted Pro and MSP plans and in self-hosted installations, an Owner can connect ",
          {
            text: "one-click reclaim",
            href: "https://docs.licensemeter.com/findings/reclaim/",
          },
          ", which removes licenses assigned directly to a user (not licenses that user also receives through a group) only after an approved request, and can be undone for 14 days while reclaim stays connected.",
        ],
      },
      {
        type: "h2",
        id: "faq",
        text: "Frequently asked questions",
      },
      {
        type: "list",
        items: [
          [
            { strong: "How long without activity makes a license unused?" },
            " Microsoft does not set one value for everyone. It says 90 to 180 days is a reasonable window for many organizations. Pick one value and use it for every check.",
          ],
          [
            {
              strong: "Why is the last sign-in empty for some licensed users?",
            },
            " The user may never have signed in, or may have last signed in before Microsoft added lastSuccessfulSignInDateTime on December 1, 2023, which was not backfilled. Microsoft also documents that signInActivity details require an Entra ID P1 or P2 license.",
          ],
          [
            { strong: "Does an unassigned seat cost money?" },
            " Yes, if the seat is part of an active subscription you pay for. When you can reduce the quantity depends on your agreement and its change window. See ",
            {
              text: "how to prepare a license review before renewal",
              href: "/blog/microsoft-365-license-review-before-renewal",
            },
            ".",
          ],
          [
            { strong: "Can I find unused licenses without writing a script?" },
            " Yes. The admin center reports work without code but need manual joining, and LicenseMeter joins the same signals for you.",
          ],
          [
            { strong: "How many of my licenses are probably unused?" },
            " It depends on the tenant, so measure instead of guessing. Count unassigned paid seats, paid licenses on disabled accounts and paid licenses on enabled inactive accounts as described in ",
            {
              text: "the cost estimate section",
              href: "/blog/find-unused-microsoft-365-licenses#estimate-the-cost",
            },
            ", then multiply each product's unused seats by the monthly per-seat price in your contract.",
          ],
        ],
      },
      {
        type: "h2",
        id: "sources",
        text: "Sources",
      },
      {
        type: "p",
        text: [
          "All Microsoft pages were read on 2026-12-01, except the buy or remove licenses page, which was read on 2026-12-13. Microsoft can change them, so check the current version before you rely on a detail.",
        ],
      },
      {
        type: "list",
        items: [
          [
            {
              text: "Buy or remove licenses for a Microsoft business subscription",
              href: "https://learn.microsoft.com/en-us/microsoft-365/commerce/licenses/buy-licenses?view=o365-worldwide",
            },
            ": unassigning licenses from users before reducing a subscription, the seven-day removal rule and post-window invoice timing for MCA billing accounts, the recurring billing requirement, and purchase-channel exceptions.",
          ],
          [
            {
              text: "List users, Microsoft Graph v1.0",
              href: "https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-1.0",
            },
            ": permissions, signInActivity requirements, page size, filter support.",
          ],
          [
            {
              text: "signInActivity resource type",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/signinactivity?view=graph-rest-1.0",
            },
            ": the three sign-in properties and the December 1, 2023 date.",
          ],
          [
            {
              text: "subscribedSku resource type",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/subscribedsku?view=graph-rest-1.0",
            },
            " and ",
            {
              text: "List subscribedSkus",
              href: "https://learn.microsoft.com/en-us/graph/api/subscribedsku-list?view=graph-rest-1.0",
            },
            ": consumedUnits, prepaidUnits and the permission.",
          ],
          [
            {
              text: "user resource type",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/user?view=graph-rest-1.0",
            },
            ": assignedLicenses and licenseAssignmentStates.",
          ],
          [
            {
              text: "reportRoot: getOffice365ActiveUserDetail",
              href: "https://learn.microsoft.com/en-us/graph/api/reportroot-getoffice365activeuserdetail?view=graph-rest-1.0",
            },
            ": permission and periods.",
          ],
          [
            {
              text: "Manage inactive user accounts in Microsoft Entra ID",
              href: "https://learn.microsoft.com/en-us/entra/identity/monitoring-health/howto-manage-inactive-user-accounts",
            },
            ": the 90 to 180 day window, the Reports Reader role and the Entra admin center steps.",
          ],
          [
            {
              text: "Microsoft 365 apps Active users report",
              href: "https://learn.microsoft.com/en-us/microsoft-365/admin/activity-reports/active-users-ww?view=o365-worldwide",
            },
            ": admin center path, columns and export.",
          ],
          [
            {
              text: "Assign or unassign licenses for users",
              href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/assign-licenses-to-users?view=o365-worldwide",
            },
            ": the Licenses page and how direct and group assignments appear.",
          ],
          [
            {
              text: "LicenseMeter detection rules",
              href: "https://docs.licensemeter.com/findings/rules/",
            },
            " and ",
            {
              text: "one-click reclaim",
              href: "https://docs.licensemeter.com/findings/reclaim/",
            },
            ": product behavior, read on 2026-12-01. ",
            {
              text: "Review your first finding",
              href: "https://docs.licensemeter.com/getting-started/first-review/",
            },
            ", ",
            {
              text: "Licenses and prices",
              href: "https://docs.licensemeter.com/licenses-and-prices/",
            },
            ", the ",
            {
              text: "MCP server",
              href: "https://docs.licensemeter.com/mcp/",
            },
            " page and ",
            {
              text: "LicenseMeter pricing",
              href: "https://www.licensemeter.com/pricing",
            },
            ": overlapping findings, the price book, plan availability and MCP tools, read on 2026-12-13.",
          ],
        ],
      },
    ],
  },
  {
    slug: "microsoft-365-license-review-before-renewal",
    title: "How to prepare a Microsoft 365 license review before renewal",
    seoTitle: "Microsoft 365 license review before renewal: seats and tools",
    seoDescription:
      "Decide how many Microsoft 365 seats to renew: a seat formula with an example, the last date to reduce, and which tools supply each number.",
    description:
      "Find the last date to reduce Microsoft 365 seats, refresh data, shortlist candidates, check Exchange retention and record the decision before renewal.",
    excerpt:
      "To prepare a Microsoft 365 license review before renewal, find the last date on which you can still reduce seats, then work back from it: refresh your data, shortlist reclaim candidates, validate them and check Exchange retention. The renewal date is not always that deadline, so read your agreement and the subscription details page before you plan the work.",
    publishedOn: "2026-12-01",
    updatedOn: "2026-12-31",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "Plan the review around your own dates",
      body: "Record each agreement with its notice period in LicenseMeter, and review open findings against the decision deadline it displays.",
      primary: {
        label: "Read how the renewal calendar works",
        href: "https://docs.licensemeter.com/renewals/",
      },
      secondary: {
        label: "Read how to review findings",
        href: "https://docs.licensemeter.com/findings/",
      },
    },
    body: [
      {
        type: "p",
        text: [
          {
            strong:
              "For each product, renew the assigned seats people still need, plus approved new hires, plus a small reserve.",
          },
          " Do not renew the number on the last invoice. The Microsoft 365 admin center gives you purchased seats, assigned seats and activity. LicenseMeter reads the same counts and the available activity, and estimates the cost of flagged seats that have a price. On Pro and MSP it also suggests a seat count for upcoming paid renewals with enough data. Someone who knows the team still has to confirm the result.",
        ],
      },
      {
        type: "h2",
        id: "the-steps",
        text: "The review at a glance",
      },
      {
        type: "steps",
        items: [
          {
            title: "Find the real deadline.",
            body: [
              "Work from the date you can still reduce seats, not from the renewal date.",
            ],
          },
          {
            title: "Get fresh data.",
            body: [
              "Check that your last sync is recent and that your prices are covered.",
            ],
          },
          {
            title: "Shortlist reclaim candidates.",
            body: ["Treat each finding as a candidate, not as an instruction."],
          },
          {
            title: "Validate with owners and check retention.",
            body: [
              "Confirm the need, and know what an Exchange Online removal starts.",
            ],
          },
          {
            title: "Reduce seats inside the window that applies to you.",
            body: [
              "If too few seats are free, unassign licenses from users first. Then lower the quantity.",
            ],
          },
          {
            title: "Record the decision.",
            body: [
              "Write down what you decided, which dates apply and what changed.",
            ],
          },
        ],
      },
      {
        type: "h2",
        id: "real-deadline",
        text: "Find the real deadline",
      },
      {
        type: "p",
        text: [
          "Start with the date by which a change has to be made. LicenseMeter's renewal docs say the notice period determines how far ahead you need to act, and to check the displayed decision deadline rather than assuming the renewal date is the last day you can reduce or cancel seats. Microsoft's own rules add more conditions, and they depend on how the subscription was bought. Work through these in order:",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "How the subscription was bought." },
            " Microsoft says that if you bought your subscription through a Microsoft representative, you contact them directly to increase or reduce your license count.",
          ],
          [
            { strong: "The billing account type." },
            " With an MCA billing account type, Microsoft allows an immediate reduction only within seven days of buying or renewing the subscription. If you buy licenses in the middle of your billing period, you have seven days from when you buy them to reduce the number you bought. A reduction made later shows on the first invoice after the renewal date.",
          ],
          [
            { strong: "A partner subscription." },
            " If you buy through a Cloud Solution Provider, the partner changes the quantity. For new commerce subscriptions, Microsoft lets partners schedule a lower quantity for the renewal while the subscription is active and set to renew automatically. An immediate reduction is generally possible only within seven days of purchase or of the completed renewal. Seats added midterm have their own seven days, for those seats only. Ask your partner for the date by which they need your number.",
          ],
          [
            { strong: "The subscription details page." },
            " In its section for an MCA billing account, Microsoft describes a limited time window after you buy or renew, or after you recently bought more. If the window is closed, the subscription details page lists the date when your change takes effect.",
          ],
          [
            { strong: "Recurring billing." },
            " In its section for an MCA billing account, Microsoft says you can only remove licenses when recurring billing is turned on. For subscriptions paid by credit or debit card or a billing profile, recurring billing is on by default, and Microsoft continues to bill at the end of the subscription term period.",
          ],
          [
            { strong: "A product key." },
            " Microsoft says that if you used a product key to add licenses and want fewer, you must renew with a product key that has fewer licenses.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "The details are in Microsoft's ",
          {
            text: "guide to buying or removing licenses",
            href: "https://learn.microsoft.com/en-us/microsoft-365/commerce/licenses/buy-licenses?view=o365-worldwide",
          },
          ", its ",
          {
            text: "Partner Center article on subscriptions",
            href: "https://learn.microsoft.com/en-us/partner-center/customers/create-a-new-subscription",
          },
          " and its ",
          {
            text: "article on recurring billing",
            href: "https://learn.microsoft.com/en-us/microsoft-365/commerce/subscriptions/renew-your-subscription?view=o365-worldwide",
          },
          ". This guide does not state any other term or cancellation rule. Read your agreement and the subscription details page for the rest.",
        ],
      },
      {
        type: "p",
        text: [
          "To track the same dates for your other SaaS contracts, see ",
          {
            text: "how to track SaaS renewal dates and decide which seats to keep",
            href: "/blog/track-saas-renewal-dates",
          },
          ". Then record the agreement in LicenseMeter. Use ",
          { strong: "Renewals" },
          " to record a vendor contract and its decision window, so license review is connected to the date when you can change a commitment. See the ",
          {
            text: "renewal calendar docs",
            href: "https://docs.licensemeter.com/renewals/",
          },
          ".",
        ],
      },
      {
        type: "note",
        title: "A renewal entry is a plan, not a request.",
        text: [
          "Saving or editing a renewal in LicenseMeter is a planning action. It does not submit cancellation, notify a vendor or modify the underlying contract. Confirm terms and deadlines with your agreement owner.",
        ],
      },
      {
        type: "h2",
        id: "fresh-data",
        text: "Get fresh data before you count seats",
      },
      {
        type: "p",
        text: [
          "A shortlist built on old data wastes the review. Open ",
          { strong: "Findings" },
          " and check data freshness and contract-price coverage first. After syncing, set the license price book to your agreements. If you have not connected Microsoft 365 yet, the ",
          {
            text: "Microsoft 365 connector docs",
            href: "https://docs.licensemeter.com/connectors/microsoft/",
          },
          " cover the read-only permissions and consent.",
        ],
      },
      {
        type: "note",
        title: "An estimate is not a refund.",
        text: [
          "An opportunity estimate is not a guaranteed refund. Purchased commitments, renewal dates, minimum quantities and discounts determine what your organization can actually save.",
        ],
      },
      {
        type: "h2",
        id: "shortlist",
        text: "Shortlist reclaim candidates",
      },
      {
        type: "p",
        text: [
          "LicenseMeter's findings identify accounts that still hold licenses and help you investigate inactivity. Keep the shortlist to candidates you can explain. These are possible starting points:",
        ],
      },
      {
        type: "p",
        text: [
          "To build the first list of candidates, including seats nobody holds, see ",
          {
            text: "how to find unused Microsoft 365 licenses",
            href: "/blog/find-unused-microsoft-365-licenses",
          },
          ".",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Inactive seats." },
            " See ",
            {
              text: "inactive licensed users",
              href: "/waste/inactive-licensed-users",
            },
            ", and how to ",
            {
              text: "find inactive users in Microsoft 365",
              href: "/blog/find-inactive-users-microsoft-365",
            },
            ".",
          ],
          [
            { strong: "Disabled accounts that still hold a license." },
            " See ",
            {
              text: "disabled accounts still licensed",
              href: "/waste/disabled-accounts-still-licensed",
            },
            ".",
          ],
          [
            { strong: "Suites such as E5." },
            " If E5 is on the list, the relevant finding is service plans disabled on a paid suite. See how to ",
            {
              text: "check whether Microsoft 365 E5 assignments need review",
              href: "/blog/check-microsoft-365-e5-assignments",
            },
            ".",
          ],
          [
            { strong: "Desktop apps." },
            " Pro and MSP include Software Metering for the Windows apps you deploy through Intune, so you can see which desktop licenses go unused before a renewal. It has its own optional Microsoft consent and a collector that runs as an Intune Remediation, which needs qualifying Remediations licensing. See ",
            {
              text: "Intune software metering",
              href: "/blog/intune-software-metering",
            },
            ".",
          ],
          [
            { strong: "Windows 365 Cloud PCs." },
            " Cloud PC usage comes from Intune's connection time reports, not from sign-in data. See ",
            {
              text: "how to find and reclaim underused Windows 365 Cloud PCs",
              href: "/blog/find-underused-windows-365-cloud-pcs",
            },
            ".",
          ],
        ],
      },
      {
        type: "h2",
        id: "how-many-seats",
        text: "Decide how many seats to keep",
      },
      {
        type: "p",
        text: [
          "Do this once per product, because a spare E3 seat does not cover a missing Copilot seat. The numbers below are an example, not customer data.",
        ],
      },
      {
        type: "table",
        caption: "Example seat calculation for one product on one subscription",
        head: ["Line", "Seats", "Where the number comes from"],
        rows: [
          [["Purchased"], ["200"], ["The subscription in the admin center"]],
          [["Assigned"], ["188"], ["Licenses held by users today"]],
          [
            ["Assigned but not needed"],
            ["23"],
            ["Your shortlist, after owners confirmed it"],
          ],
          [["Still needed"], ["165"], ["188 minus 23"]],
          [["Approved new hires"], ["6"], ["HR or the hiring managers"]],
          [["Reserve"], ["4"], ["Your decision, with a reason"]],
          [
            [{ strong: "Seats to renew" }],
            [{ strong: "175" }],
            ["165 plus 6 plus 4, so 25 fewer than purchased"],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Taking a license away from a user frees the seat, but you keep paying for it until the subscription quantity goes down. In this example, at least 13 of the 188 assigned seats must be unassigned before the quantity can drop to 175. Unassigning all 23 leaves 10 free seats for the hires and the reserve.",
        ],
      },
      {
        type: "h2",
        id: "tools",
        text: "Which tools help you decide",
      },
      {
        type: "p",
        text: [
          "Microsoft's own tools are enough for a one-time review of a small tenant, if you join the exports yourself. A dedicated tool helps when you want the numbers joined, priced and kept current. Checked on December 31, 2026.",
        ],
      },
      {
        type: "table",
        caption: "Tools for a Microsoft 365 license review before renewal",
        head: ["Tool", "What it gives you", "What is left for you"],
        rows: [
          [
            [{ strong: "Microsoft 365 admin center" }],
            [
              "Subscriptions and quantities, plus ",
              {
                text: "usage reports",
                href: "https://learn.microsoft.com/en-us/microsoft-365/admin/activity-reports/activity-reports?view=o365-worldwide",
              },
              " that generally cover the last 7, 30, 90 and 180 days. The ",
              {
                text: "Active users report",
                href: "https://learn.microsoft.com/en-us/microsoft-365/admin/activity-reports/active-users-ww?view=o365-worldwide",
              },
              " exports to CSV.",
            ],
            ["Join users, activity and prices in a spreadsheet."],
          ],
          [
            [{ strong: "Usage analytics in Power BI" }],
            [
              "Trends for the last 12 months. ",
              {
                text: "User details cover the last full calendar month",
                href: "https://learn.microsoft.com/en-us/microsoft-365/admin/usage-analytics/usage-analytics?view=o365-worldwide",
              },
              ".",
            ],
            [
              "Use another source for each person's activity over a longer period. Microsoft's ",
              {
                text: "setup guide",
                href: "https://learn.microsoft.com/en-us/microsoft-365/admin/usage-analytics/enable-usage-analytics?view=o365-worldwide",
              },
              " asks for a Power BI Pro license.",
            ],
          ],
          [
            [{ strong: "Microsoft Graph PowerShell" }],
            [
              {
                text: "Purchased and assigned units per product",
                href: "https://learn.microsoft.com/en-us/graph/api/resources/subscribedsku?view=graph-rest-1.0",
              },
              ", and sign-in dates per user. ",
              {
                text: "Sign-in dates need Entra ID P1 or P2",
                href: "https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-1.0",
              },
              ", the AuditLog.Read.All permission and permission to read users.",
            ],
            [
              "Write and maintain the scripts, and add prices. A sign-in does not prove that someone used a given product.",
            ],
          ],
          [
            [{ strong: "LicenseMeter Free" }],
            [
              "Findings for disabled, inactive and never active accounts and unassigned seats, with estimated costs where your price book has a price. Also a calendar for contract dates. When upcoming renewals have paid seats to cut and their decision deadline has not passed, you see one combined number for them.",
            ],
            ["Work out the seat count per product, and confirm with owners."],
          ],
          [
            [{ strong: "LicenseMeter Pro and MSP" }],
            [
              "A renewal savings plan: the seats to renew and to cut for upcoming paid renewals with enough data, estimated yearly savings where your prices allow it, a calendar export and reminder emails.",
            ],
            ["Confirm with owners, add planned hires and change the quantity."],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "For each Microsoft product, the plan starts with the assigned seats and subtracts the ones that open or acknowledged findings mark as reclaimable, counting each person once per product. It adds a buffer to the rest, 5% by default, rounds up to a whole seat and caps the result at the seats you pay for now. To plan for hires, an Admin can set target seats for a whole contract. They replace the calculated number unless an earlier contract already covers some of the same subscriptions. A renewal labeled as a conservative estimate may have more reclaimable seats than it shows, because some activity was not available per user. LicenseMeter plan prices are on the ",
          { text: "pricing page", href: "/pricing" },
          ". For tools from other vendors, see the ",
          {
            text: "comparison of Microsoft 365 license management tools",
            href: "/compare/best-microsoft-365-license-management-tools",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "validate-and-retention",
        text: "Validate with owners and check Exchange retention",
      },
      {
        type: "p",
        text: [
          "Before changing Microsoft licenses, identify the affected account and services, check retention and downstream access, and record the current assignments. Ask whoever owns the person's work or the service whether the license is still needed, and note the answer next to the candidate.",
        ],
      },
      {
        type: "note",
        title: "Exchange Online starts a countdown.",
        text: [
          "By default, removing a license that includes Exchange Online disconnects a regular user mailbox that has no hold. Microsoft deletes it permanently after 30 days unless a license is assigned again. Check holds and retention before the removal, not after it.",
        ],
      },
      {
        type: "p",
        text: [
          "Reassigning the original license may restore access if a seat remains available, but it does not guarantee recovery of data already deleted under a service's retention rules. The ",
          {
            text: "license audit reclamation checklist",
            href: "/blog/license-audit-reclamation-checklist",
          },
          " covers each of these checks in detail.",
        ],
      },
      {
        type: "p",
        text: [
          "If any mailbox in the review is a shared mailbox, see ",
          {
            text: "whether a Microsoft 365 shared mailbox needs a license",
            href: "/blog/shared-mailbox-license",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "reduce-seats",
        text: "Reduce seats inside the window that applies to you",
      },
      {
        type: "p",
        text: [
          "Microsoft says you can buy or remove licenses for your business subscriptions in the Microsoft 365 admin center. It also says you can't reduce the number of licenses for your subscription if all licenses are currently assigned to users. If too few seats are free for the reduction you planned, unassign licenses from users first, then lower the subscription quantity. These are two separate steps, and the second one may be subject to a window, depending on your billing account type, as described above.",
        ],
      },
      {
        type: "p",
        text: [
          "For the first step, one-click reclaim removes unused Microsoft 365 licenses from LicenseMeter instead of a PowerShell script. It is included in the Pro and MSP plans and is off until a workspace Owner connects it. It removes only licenses assigned directly to a user. A license that comes through a group is shown as not reclaimable: change the user's group membership or the group's license assignment instead, and check who else is affected. A request needs approval, every user is checked again in Microsoft right before anything changes, and every removal can be undone for 14 days. Undo first checks that a seat is free, and works as long as reclaim is still connected. Undo assigns the license again. By default, a license assigned within 30 days can reconnect a regular user mailbox that has no hold. Check the user, holds and the state of the mailbox before the removal. See ",
          {
            text: "how one-click reclaim works",
            href: "https://docs.licensemeter.com/findings/reclaim/",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "record-decision",
        text: "Record the decision",
      },
      {
        type: "p",
        text: [
          "Write down the quantity you decided on, the dates you worked from, the candidates you removed and the ones you kept, with the reason. Keep the record of the previous assignments with it. After the change, a later sync can confirm whether an issue has been resolved.",
        ],
      },
      {
        type: "p",
        text: [
          "On Pro and MSP, Owners and Admins get reminder emails for paid annual and multi-year renewals in the plan, with a calendar file attached. The reminders are scheduled at 90, 60 and 30 days before the renewal. A renewal that LicenseMeter first sees 45 days out gets the 60 day reminder. They can be turned off for the workspace or by each person. A Microsoft subscription on a monthly New Commerce term gets only the 30 day reminder, and only if an Admin includes it on the Renewals page. Subscriptions that are entirely on trial get none.",
        ],
      },
      {
        type: "h2",
        id: "faq",
        text: "Frequently asked questions",
      },
      {
        type: "list",
        items: [
          [
            {
              strong: "How many Microsoft 365 seats should I keep at renewal?",
            },
            " For each product, take the assigned seats people still need, add approved new hires and add a small reserve. With 165 needed seats, 6 hires and a reserve of 4, renew 175.",
          ],
          [
            {
              strong:
                "Which tools help with a Microsoft 365 license review before renewal?",
            },
            " The Microsoft 365 admin center covers quantities and activity, and Microsoft Graph PowerShell adds account sign-in dates if you have Entra ID P1 or P2, the AuditLog.Read.All permission and permission to read users. LicenseMeter reads seat counts and available activity directly from Microsoft 365 and, on the Free plan, estimates the cost of flagged seats that have a price. Pro and MSP add the seats to renew and cut for upcoming paid renewals with enough data.",
          ],
          [
            {
              strong: "Is the renewal date the last day I can reduce seats?",
            },
            " Not necessarily. The notice period determines how far ahead you need to act, so check the displayed decision deadline. For an MCA billing account with recurring billing on, an immediate reduction is possible within seven days of buying or renewing, and licenses added midterm have their own seven days. Outside that window, the subscription details page lists the date when the change takes effect.",
          ],
          [
            {
              strong: "Does saving a renewal in LicenseMeter cancel anything?",
            },
            " No. It is a planning action. It does not submit cancellation, notify a vendor or modify the underlying contract.",
          ],
          [
            {
              strong: "Can I reduce seats when every license is assigned?",
            },
            " No. Microsoft says to first remove licenses from users, then remove the licenses from the subscription.",
          ],
          [
            {
              strong:
                "I bought through a Microsoft representative. Where do I reduce seats?",
            },
            " Microsoft says to contact them directly to reduce your license count.",
          ],
          [
            {
              strong:
                "What happens to the mailbox when I remove an Exchange Online license?",
            },
            " By default, a regular user mailbox without a hold is disconnected, and Microsoft deletes it permanently after 30 days unless an Exchange Online license is assigned again. With one-click reclaim, undo within 14 days assigns the license again, provided a seat is free and reclaim is still connected.",
          ],
          [
            {
              strong: "Is an opportunity estimate what I will save?",
            },
            " Not by itself. Purchased commitments, renewal dates, minimum quantities and discounts determine what you can actually save.",
          ],
        ],
      },
    ],
  },
  {
    slug: "check-microsoft-365-e5-assignments",
    title: "How to check whether Microsoft 365 E5 assignments need review",
    description:
      "Graph PowerShell script listing Microsoft 365 E5 holders with E5-only service plans and last sign-in, plus what to check before moving anyone to E3.",
    excerpt:
      "Microsoft Graph cannot tell you whether someone uses E5 features, so no script decides who can move to E3. The script below lists every E5 holder with the E5-only plans still on and the last sign-in, which gives you the first candidates. A sign-in is account activity, so confirm each E5 workload in its own admin portal before you change anything.",
    publishedOn: "2026-11-30",
    updatedOn: "2026-12-22",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "Review E5 assignments with evidence",
      body: "See how LicenseMeter flags inactive seats and disabled accounts that still hold a license, and what to check before removing one.",
      primary: {
        label: "Review the inactive seat finding",
        href: "/waste/inactive-licensed-users",
      },
      secondary: {
        label: "Review disabled accounts that are still licensed",
        href: "/waste/disabled-accounts-still-licensed",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "You cannot read from Microsoft Graph whether someone uses the E5-only features, so no single script can say who can move from E5 to E3. What a script can do is list every Microsoft 365 E5 holder with the E5-only service plans still switched on for them and their last sign-in. Disabled accounts, accounts with no recent sign-in and users whose E5-only plans are all switched off are the first downgrade candidates. For everyone else, the answer comes from checking each E5 workload in its own admin portal.",
        ],
      },
      {
        type: "h2",
        id: "e5-review-script",
        text: "Script: list E5 holders and the E5-only plans still on",
      },
      {
        type: "p",
        text: [
          "The script reads the ",
          {
            strong: "SPE_E5",
          },
          " subscription, each holder's ",
          {
            strong: "disabledPlans",
          },
          " and sign-in activity. It needs ",
          {
            strong: "User.Read.All",
          },
          ", ",
          {
            strong: "AuditLog.Read.All",
          },
          " and ",
          {
            strong: "Directory.Read.All",
          },
          ", and Entra ID P1 or P2 for signInActivity, per Microsoft's ",
          {
            text: "List users reference",
            href: "https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-1.0",
          },
          ". The ",
          {
            strong: "$e5Only",
          },
          " list holds the 49 plan names that Microsoft's ",
          {
            text: "licensing service plan reference",
            href: "https://learn.microsoft.com/en-us/entra/identity/users/licensing-service-plan-reference",
          },
          " shows under SPE_E5 and not under SPE_E3, for example Microsoft Entra ID P2 (AAD_PREMIUM_P2) and Microsoft Defender for Endpoint (WINDEFATP). Microsoft changes that list, so refresh it from the reference before you rely on it.",
        ],
      },
      {
        type: "code",
        label:
          "Microsoft Graph PowerShell: E5 holders, E5-only plans still on and last sign-in",
        code: "# Read-only. Lists Microsoft 365 E5 (SPE_E5) holders with the evidence a downgrade review needs.\nConnect-MgGraph -Scopes \"User.Read.All\",\"AuditLog.Read.All\",\"Directory.Read.All\" -NoWelcome\n\n$days   = 90\n$cutoff = (Get-Date).ToUniversalTime().AddDays(-$days)\n\n# The 49 service plans in SPE_E5 that are not in SPE_E3, from Microsoft's\n# 'Product names and service plan identifiers for licensing' CSV (checked 2026-12-22).\n# Microsoft changes this list, so refresh it before you rely on it.\n$e5Only = @(\n  'AAD_PREMIUM_P2','ADALLOM_S_O365','ADALLOM_S_STANDALONE','ATA',\n  'BI_AZURE_P2','BPOS_S_TODO_3','CDS_O365_P3','COMMUNICATIONS_COMPLIANCE',\n  'COMMUNICATIONS_DLP','CUSTOMER_KEY','Content_Explorer','CustomerLockboxA_Enterprise',\n  'DATA_INVESTIGATIONS','DYN365_CDS_O365_P3','Defender_for_Iot_Enterprise','EQUIVIO_ANALYTICS',\n  'EXCEL_PREMIUM','EXCHANGE_ANALYTICS','FLOW_O365_P3','FORMS_PLAN_E5',\n  'INFORMATION_BARRIERS','INFO_GOVERNANCE','INSIDER_RISK','INSIDER_RISK_MANAGEMENT',\n  'KAIZALA_STANDALONE','LOCKBOX_ENTERPRISE','M365_ADVANCED_AUDITING','M365_AUDIT_PLATFORM',\n  'MCOEV','MCOMEETADV','MICROSOFTENDPOINTDLP','MICROSOFT_COMMUNICATION_COMPLIANCE',\n  'MIP_S_CLP2','MIP_S_Exchange','ML_CLASSIFICATION','MTP',\n  'PAM_ENTERPRISE','POWERAPPS_O365_P3','POWER_VIRTUAL_AGENTS_O365_P3','PREMIUM_ENCRYPTION',\n  'PROJECT_O365_P3','PURVIEW_DISCOVERY','RECORDS_MANAGEMENT','RMS_S_PREMIUM2',\n  'SAFEDOCS','STREAM_O365_E5','THREAT_INTELLIGENCE','WHITEBOARD_PLAN3',\n  'WINDEFATP'\n)\n\n$e5 = Get-MgSubscribedSku -All | Where-Object SkuPartNumber -eq 'SPE_E5'\nif (-not $e5) { throw 'No SPE_E5 subscription in this tenant.' }\n$e5Id = \"$($e5.SkuId)\".ToLower()\n\n$planName = @{}\n$e5.ServicePlans | Where-Object { $_.ServicePlanName -in $e5Only } |\n  ForEach-Object { $planName[\"$($_.ServicePlanId)\".ToLower()] = $_.ServicePlanName }\n\n$users = Get-MgUser -All -PageSize 500 `\n  -Filter \"assignedLicenses/any(x:x/skuId eq $($e5.SkuId))\" `\n  -ConsistencyLevel eventual -CountVariable e5Count `\n  -Property Id,DisplayName,UserPrincipalName,AccountEnabled,CreatedDateTime,AssignedLicenses,LicenseAssignmentStates,SignInActivity\n\n$report = foreach ($u in $users) {\n  $lic = $u.AssignedLicenses | Where-Object { \"$($_.SkuId)\".ToLower() -eq $e5Id } | Select-Object -First 1\n  $off = @($lic.DisabledPlans | ForEach-Object { \"$_\".ToLower() })\n  $stillOn = @($planName.Keys | Where-Object { $_ -notin $off } | ForEach-Object { $planName[$_] })\n\n  $newest = @(\n    $u.SignInActivity.LastSuccessfulSignInDateTime,\n    $u.SignInActivity.LastSignInDateTime,\n    $u.SignInActivity.LastNonInteractiveSignInDateTime\n  ) | Where-Object { $_ } | Sort-Object -Descending | Select-Object -First 1\n\n  $signal = if (-not $u.AccountEnabled) { 'DisabledAccount' }\n            elseif (-not $newest -and $u.CreatedDateTime -ge $cutoff) { 'NewAccount' }\n            elseif (-not $newest -or $newest -lt $cutoff) { 'NoRecentSignIn' }\n            elseif ($stillOn.Count -eq 0) { 'ListedE5PlansAllOff' }\n            else { 'E5PlansOn_CheckWorkloads' }\n\n  $src = $u.LicenseAssignmentStates | Where-Object { \"$($_.SkuId)\".ToLower() -eq $e5Id }\n  [pscustomobject]@{\n    UserPrincipalName = $u.UserPrincipalName\n    Signal            = $signal\n    LastSignIn        = $newest\n    E5OnlyPlansOn     = $stillOn -join '; '\n    AssignedBy        = ($src | ForEach-Object { if ($_.AssignedByGroup) { 'Group' } else { 'Direct' } }) -join ','\n  }\n}\n\n$report | Sort-Object Signal | Export-Csv .\\e5-review.csv -NoTypeInformation\n\"$e5Count users hold SPE_E5.\"\n$report | Group-Object Signal | Select-Object Count, Name",
      },
      {
        type: "h2",
        id: "e5-script-coverage",
        text: "What the script catches and what it misses",
      },
      {
        type: "table",
        caption: "Coverage of the E5 review script",
        head: ["Case", "What the script does", "What to do"],
        rows: [
          [
            ["Disabled account holding E5"],
            ["Signal DisabledAccount"],
            [
              "Follow the offboarding and retention checks, then remove the license.",
            ],
          ],
          [
            ["No sign-in since the cutoff"],
            ["Signal NoRecentSignIn"],
            [
              "Confirm that the person has left or no longer needs the account.",
            ],
          ],
          [
            ["Every plan in the $e5Only list switched off in the assignment"],
            ["Signal ListedE5PlansAllOff"],
            [
              "The seat pays for plans nobody gets. Review it for E3 with the license owner.",
            ],
          ],
          [
            ["Account created inside the cutoff window"],
            ["Signal NewAccount"],
            ["Run the script again after the window passes."],
          ],
          [
            ["E5-only plans still on and the user signs in"],
            ["Signal E5PlansOn_CheckWorkloads"],
            [
              "Not decidable from license data. Ask the workload owners and look in each portal.",
            ],
          ],
          [
            ["Use of a specific E5 feature"],
            ["Not measured. A sign-in is account activity, not feature use"],
            [
              "Check Defender, Purview, Teams Phone and Power BI in their own portals.",
            ],
          ],
          [
            ["Other E5 products"],
            [
              "Reads SPE_E5 only. Office 365 E5 and other E5 variants are different SKUs",
            ],
            ["Change the part number or run it for each SKU."],
          ],
          [
            ["Group-based assignment"],
            ["AssignedBy shows Group"],
            ["Change the group or its membership, not the user."],
          ],
          [
            ["Sign-in data lag"],
            ["Microsoft says it can take up to 24 hours"],
            ["Leave a margin around the cutoff."],
          ],
          [
            ["Several tenants (MSP)"],
            ["Reads one tenant per run"],
            ["Run it per tenant with Connect-MgGraph -TenantId."],
          ],
        ],
      },
      {
        type: "h2",
        id: "e5-no-script",
        text: "No script: the checks one by one",
      },
      {
        type: "p",
        text: [
          "The same evidence can be collected by hand, as the steps below show.",
        ],
      },
      {
        type: "h2",
        id: "the-checks",
        text: "The checks at a glance",
      },
      {
        type: "steps",
        items: [
          {
            title: "Count the E5 assignments.",
            body: [
              "Know how many users hold Microsoft 365 E5 and who they are.",
            ],
          },
          {
            title: "Read the service plans on each assignment.",
            body: [
              "Use Microsoft Graph licenseDetails or Microsoft Graph PowerShell.",
            ],
          },
          {
            title: "Compare them with Microsoft's reference.",
            body: [
              "Check the plan names against the lists Microsoft gives for SPE_E5 and SPE_E3.",
            ],
          },
          {
            title: "Add account activity.",
            body: ["Sign-in times show account activity and nothing more."],
          },
          {
            title: "Check each workload.",
            body: ["Confirm use in the workload's own admin portal."],
          },
          {
            title: "Record the assignments, then decide.",
            body: [
              "Write down the current assignments before any license changes.",
            ],
          },
        ],
      },
      {
        type: "h2",
        id: "count-assignments",
        text: "Count the E5 assignments",
      },
      {
        type: "p",
        text: [
          "Start with the number of users who hold Microsoft 365 E5 and a list of who they are. Microsoft notes that the admin center might show an aggregate total of licenses for all subscriptions for the same product name. For example, one subscription with five licenses and another with eight licenses for the same product shows a total of 13. Check any total against your per-user list. See ",
          {
            text: "Microsoft's guide to assigning and unassigning licenses",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/assign-licenses-to-users?view=o365-worldwide",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "To review unassigned seats, disabled accounts and inactive accounts across the tenant, see ",
          {
            text: "how to find unused Microsoft 365 licenses",
            href: "/blog/find-unused-microsoft-365-licenses",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "read-service-plans",
        text: "Read the service plans on each assignment",
      },
      {
        type: "p",
        text: [
          "Microsoft notes that a user might not have access to all the services that are available in a license that's currently assigned to them. So read the service plans on each assignment instead of relying on the license name. There are two documented ways.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Microsoft Graph." },
            " The ",
            {
              text: "list licenseDetails",
              href: "https://learn.microsoft.com/en-us/graph/api/user-list-licensedetails?view=graph-rest-1.0",
            },
            " call returns licenseDetails. In the ",
            {
              text: "licenseDetails resource",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/licensedetails",
            },
            ", skuPartNumber is the SKU display name, and servicePlans holds information about the service plans assigned with the license. It is read-only.",
          ],
          [
            { strong: "PowerShell." },
            " ",
            {
              text: "Microsoft's PowerShell article",
              href: "https://learn.microsoft.com/en-us/microsoft-365/enterprise/view-account-license-and-service-details-with-microsoft-365-powershell?view=o365-worldwide",
            },
            " shows Get-MgSubscribedSku -Property SkuPartNumber, ServicePlans, Get-MgUserLicenseDetail -UserId with the user's sign-in name (UPN), and (Get-MgUserLicenseDetail -UserId <UPN> -Property ServicePlans).ServicePlans for the service plans of one user.",
          ],
        ],
      },
      {
        type: "h2",
        id: "compare-service-plans",
        text: "Compare the plans with Microsoft's reference",
      },
      {
        type: "p",
        text: [
          "Microsoft's ",
          {
            text: "licensing service plan reference",
            href: "https://learn.microsoft.com/en-us/entra/identity/users/licensing-service-plan-reference",
          },
          " lists Microsoft 365 E5 as SPE_E5 and Microsoft 365 E3 as SPE_E3. Under SPE_E5 it lists these service plan names, among others: AAD_PREMIUM_P2 (Microsoft Entra ID P2), WINDEFATP, MCOEV, BI_AZURE_P2, M365_ADVANCED_AUDITING, INSIDER_RISK, EXCEL_PREMIUM, MCOMEETADV, ADALLOM_S_STANDALONE, ATA, PAM_ENTERPRISE, THREAT_INTELLIGENCE, CUSTOMER_KEY, INFORMATION_BARRIERS and MIP_S_CLP2.",
        ],
      },
      {
        type: "p",
        text: [
          "The SPE_E3 list includes AAD_PREMIUM, MDE_LITE, MIP_S_CLP1 and ADALLOM_S_DISCOVERY, and does not list AAD_PREMIUM_P2, WINDEFATP, MIP_S_CLP2 or ADALLOM_S_STANDALONE. It has no MCOEV, BI_AZURE_P2, M365_ADVANCED_AUDITING or INSIDER_RISK entry. Both products list EXCHANGE_S_ENTERPRISE, OFFICESUBSCRIPTION, SHAREPOINTENTERPRISE, TEAMS1 and INTUNE_A.",
        ],
      },
      {
        type: "note",
        title: "A list of names, not a verdict.",
        text: [
          "This compares plan names on a reference page. It does not say what any plan does, what it costs or whether anyone needs it, and it is not a recommendation to change a license. Microsoft can change the plan lists, so read the current reference page.",
        ],
      },
      {
        type: "p",
        text: [
          "Use the comparison to see which of these plan names sit on each assignment, and read the reference page for the rest of each list. Those plans are what to ask about in the next checks.",
        ],
      },
      {
        type: "h2",
        id: "account-activity",
        text: "Add account activity and read it for what it is",
      },
      {
        type: "p",
        text: [
          "Microsoft Graph's ",
          {
            text: "signInActivity resource",
            href: "https://learn.microsoft.com/en-us/graph/api/resources/signinactivity",
          },
          " provides the last interactive or non-interactive sign-in attempt time for a specific user. Microsoft describes its properties with these cautions:",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "lastSignInDateTime" },
            " is the last interactive sign-in. Since unsuccessful attempts are also logged, Microsoft says this value might not accurately reflect actual system usage, and points to lastSuccessfulSignInDateTime for tracking actual account access.",
          ],
          [
            { strong: "lastNonInteractiveSignInDateTime" },
            ": Microsoft says to use the non-interactive sign-in date along with lastSignInDateTime to identify inactive users.",
          ],
        ],
      },
      {
        type: "note",
        title: "Sign-in is not feature use.",
        text: [
          "A sign-in is account activity. It is not use of any E5 feature, so it cannot tell you whether a service plan on the assignment is being used. For the wider inactivity process, see how to ",
          {
            text: "find inactive users in Microsoft 365",
            href: "/blog/find-inactive-users-microsoft-365",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "check-workloads",
        text: "Check each E5 workload in its own admin portal",
      },
      {
        type: "p",
        text: [
          "Once the plan names tell you which E5 plans a user holds, check each workload where it is administered. Neither license data nor sign-in evidence shows whether a feature behind a plan is in use. Ask the owner of the workload, look in that workload's own admin portal, and write down what you find next to the user or group of users.",
        ],
      },
      {
        type: "p",
        text: [
          "Also look for accounts that should not hold an assignment at all. A disabled directory account that retains a paid assignment needs an offboarding and retention check first. See how to ",
          {
            text: "remove a license from a disabled user",
            href: "/blog/remove-license-from-disabled-user",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "licensemeter-part",
        text: "What LicenseMeter shows and what it does not",
      },
      {
        type: "p",
        text: [
          "LicenseMeter brings Microsoft 365 license findings, SaaS seats and AI API spending into one workspace. For a review of E5 assignments, three Microsoft 365 findings are relevant:",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Inactive seat." },
            " Activity falls outside the workspace's configured inactivity window. Verify the user's current need. See ",
            {
              text: "inactive licensed users",
              href: "/waste/inactive-licensed-users",
            },
            ".",
          ],
          [
            { strong: "Disabled account still licensed." },
            " A disabled directory account retains a paid assignment. Check offboarding and retention requirements. See ",
            {
              text: "disabled accounts still licensed",
              href: "/waste/disabled-accounts-still-licensed",
            },
            ".",
          ],
          [
            { strong: "Service plans disabled on paid suite." },
            " Paid suite services are disabled. Check the intentional service-plan policy and the remaining benefits of the suite.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "LicenseMeter does not detect whether E5 features are unused, and it does not tell you that a user can move to another license. The plan comparison and the workload checks above stay with you.",
        ],
      },
      {
        type: "p",
        text: [
          "Check ",
          { strong: "Settings > Detection capabilities" },
          " for Identifiable usage reports, Entra ID P1 sign-in activity and Copilot usage data. An unavailable capability explains a limit in the evidence. It is not evidence that the tenant has no unused licenses.",
        ],
      },
      {
        type: "h2",
        id: "before-changing",
        text: "Before you change an assignment",
      },
      {
        type: "p",
        text: [
          "Before changing Microsoft licenses, identify the affected account and services, check retention and downstream access, and record the current assignments. Reassigning the original license may restore access if a seat remains available, but it does not guarantee recovery of data already deleted under a service's retention rules.",
        ],
      },
      {
        type: "p",
        text: [
          "When the review ends in a removal, the ",
          {
            text: "license audit reclamation checklist",
            href: "/blog/license-audit-reclamation-checklist",
          },
          " covers the steps from evidence to verification.",
        ],
      },
      {
        type: "h2",
        id: "faq",
        text: "Frequently asked questions",
      },
      {
        type: "list",
        items: [
          [
            {
              strong:
                "How do I check whether my E5 assignments are actually used or if people could move to E3?",
            },
            " ",
            "List each Microsoft 365 E5 holder with Microsoft Graph PowerShell, together with the E5-only service plans still switched on and the last sign-in, using the script at the top of this guide. Treat disabled accounts, accounts with no recent sign-in and assignments with every E5-only plan switched off as candidates. For the rest, confirm use of the E5 features in their own admin portals before you move anyone to E3, because a sign-in does not show feature use.",
          ],
          [
            {
              strong: "Does a recent sign-in mean an E5 assignment is needed?",
            },
            " No. A sign-in is account activity, not use of any E5 feature. Microsoft also says lastSignInDateTime might not accurately reflect actual system usage, because unsuccessful attempts are logged too.",
          ],
          [
            {
              strong: "Does LicenseMeter tell me which users can move to E3?",
            },
            " No. It surfaces inactive seats, licenses on disabled accounts and suites with disabled service plans, plus the sign-in evidence. You check each E5 workload in its own admin portal.",
          ],
          [
            { strong: "Where do I see the service plans on an assignment?" },
            " In the servicePlans collection of Microsoft Graph licenseDetails, or with Get-MgUserLicenseDetail in PowerShell.",
          ],
          [
            {
              strong:
                "Will the plan list on Microsoft's reference page stay the same?",
            },
            " It can change. Read the current page when you review.",
          ],
        ],
      },
      {
        type: "h2",
        id: "no-script-licensemeter-free",
        text: "No script: the inactive and disabled E5 seats with the LicenseMeter Free plan",
      },
      {
        type: "p",
        text: [
          "If you would rather not write, schedule and maintain this script, the LicenseMeter Free plan covers the inactive and disabled part of this review without one. Connect a Microsoft 365 tenant read-only with admin consent, and the nightly sync produces the ",
          {
            text: "Inactive seat",
            href: "/waste/inactive-licensed-users",
          },
          " finding, priced per seat per month, with PDF and CSV exports. It also flags disabled accounts that still hold a license and suites with service plans switched off. It does not tell you that a user can move to E3. That decision stays with the workload checks above.",
        ],
      },
      {
        type: "p",
        text: [
          "Free has no time limit, needs no card and has no seat or tenant limit. You can connect as many tenants as you like, and the portfolio view across client tenants is included, so an MSP can compare client tenants side by side without a paid plan. Free comes without support. Pro and MSP add email support, a signed DPA and optional one-click ",
          {
            text: "Reclaim",
            href: "https://docs.licensemeter.com/findings/reclaim/",
          },
          ". See ",
          {
            text: "the plans",
            href: "/pricing",
          },
          " and ",
          {
            text: "how MSPs use the portfolio",
            href: "/msp",
          },
          ".",
        ],
      },
    ],
  },
  {
    slug: "license-audit-reclamation-checklist",
    title:
      "How to turn a Microsoft 365 license audit into a reclamation checklist",
    description:
      "Turn Microsoft 365 audit findings into safe removals: confirm evidence, name an owner, check group licenses and mailboxes, remove, verify and plan for undo.",
    excerpt:
      "To turn a Microsoft 365 license audit into a reclamation checklist, treat each finding as a candidate rather than an instruction. Confirm the evidence and business context, record an owner and a decision, check how the license is assigned and what mailbox data depends on it, then remove it and verify the result after the next sync. Keep a record of the previous assignments so a removal can be reversed.",
    publishedOn: "2026-11-29",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "Work through your own findings",
      body: "Review each finding with its evidence, record an owner and a decision, and let the next sync confirm the result.",
      primary: {
        label: "Read how to review findings",
        href: "https://docs.licensemeter.com/findings/",
      },
      secondary: {
        label: "See how one-click reclaim works",
        href: "https://docs.licensemeter.com/findings/reclaim/",
      },
    },
    body: [
      {
        type: "h2",
        id: "the-checklist",
        text: "The checklist at a glance",
      },
      {
        type: "steps",
        items: [
          {
            title: "Pick candidates.",
            body: [
              "Start with the findings that matter most, and group them by person.",
            ],
          },
          {
            title: "Read the evidence and the context.",
            body: [
              "Confirm the account is not intentionally retained or needed for another role.",
            ],
          },
          {
            title: "Record an owner and a decision.",
            body: ["Write down who decided, by when, and why."],
          },
          {
            title: "Check how each license is assigned.",
            body: [
              "A direct assignment and a group assignment need different fixes.",
            ],
          },
          {
            title: "Check mailbox and retention.",
            body: ["Know what data depends on the license before it goes."],
          },
          {
            title: "Remove the license.",
            body: [
              "Use the admin center, PowerShell or one-click reclaim, and start small.",
            ],
          },
          {
            title: "Sync and verify.",
            body: [
              "Confirm the finding resolves, then decide whether to reduce the purchased quantity.",
            ],
          },
          {
            title: "Keep the undo path.",
            body: [
              "Record the old assignments so a license can be given back.",
            ],
          },
        ],
      },
      {
        type: "h2",
        id: "pick-candidates",
        text: "Pick candidates and read the evidence",
      },
      {
        type: "p",
        text: [
          "A finding is a reason to investigate an account, license or subscription. It is not an instruction to remove access automatically. If you are still building the list, ",
          {
            text: "find inactive users in Microsoft 365",
            href: "/blog/find-inactive-users-microsoft-365",
          },
          " first, or open the ",
          {
            text: "inactive licensed users",
            href: "/waste/inactive-licensed-users",
          },
          " finding.",
        ],
      },
      {
        type: "p",
        text: [
          "To include Adobe seats in the audit, see ",
          {
            text: "how to audit Adobe and Microsoft licenses in the same review",
            href: "/blog/audit-adobe-and-microsoft-licenses",
          },
          ".",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Choose the order." },
            " In ",
            { strong: "Findings" },
            ", use the filters and search to narrow the list, then prioritize by monthly impact, offboarding risk or an upcoming renewal. Check data freshness and contract-price coverage first.",
          ],
          [
            { strong: "Review one person at a time." },
            " Several findings can describe the same person or related entitlements. Follow the user profile link in the finding details and review them together before you quote a combined savings figure.",
          ],
          [
            { strong: "Confirm the business context." },
            " Check whether the account is intentionally retained, the person is on leave, access is needed for another role, or the product is covered by a fixed contract. Missing activity is only as reliable as the reports available to the connector.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "The ",
          {
            text: "review findings guide",
            href: "https://docs.licensemeter.com/findings/",
          },
          " walks through these checks in the product.",
        ],
      },
      {
        type: "h2",
        id: "record-decision",
        text: "Record the owner and the decision",
      },
      {
        type: "p",
        text: [
          "In a finding, an Admin can set a remediation status (Not planned, Planned, Remediation requested or In progress), an assignee from the current workspace, a due date, an external ticket URL and notes. The notes hold the decision context, approvals or next steps. Select ",
          { strong: "Save workflow" },
          " to store them.",
        ],
      },
      {
        type: "note",
        title: "Acknowledging is not removing.",
        text: [
          "Acknowledging a finding records review. It does not remove a license, resolve the detection condition or count as verified savings. The work happens at the provider, in a separate step.",
        ],
      },
      {
        type: "h2",
        id: "check-assignment-source",
        text: "Check how each license is assigned",
      },
      {
        type: "p",
        text: [
          "On the ",
          { strong: "Billing > Licenses" },
          " page of the Microsoft 365 admin center, a license assigned directly to a user lists that user individually. A license assigned to a group lists the group name instead of individual users. To see who receives it through the group, open ",
          { strong: "Teams & groups > Active teams & groups" },
          " and view the group's members. See ",
          {
            text: "Microsoft's guide to assigning and unassigning licenses",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/assign-licenses-to-users?view=o365-worldwide",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "LicenseMeter's reclaim removes only licenses assigned directly to a user. A license that comes through group-based licensing is shown as not reclaimable, also when it is assigned directly as well, because removing the direct assignment would not free the seat. Remove the user from the group in Microsoft Entra instead, or use the generated ",
          {
            text: "remediation script",
            href: "https://docs.licensemeter.com/exports/",
          },
          ". The ",
          {
            text: "group-based removal steps",
            href: "/blog/remove-license-from-disabled-user#remove-group-based-license",
          },
          " cover the admin center side.",
        ],
      },
      {
        type: "p",
        text: [
          "To make the group removal decision with the group's owner on a schedule, a Microsoft Entra access review of that group is one option. It requires Microsoft Entra ID Governance or Microsoft Entra Suite for your member users, though capabilities previously generally available in Microsoft Entra ID P2 still operate on P2. See ",
          {
            text: "whether Entra access reviews fit license cleanup",
            href: "/blog/entra-access-reviews-license-cleanup",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "check-mailbox-retention",
        text: "Check mailbox, retention and downstream access",
      },
      {
        type: "p",
        text: [
          "Before changing Microsoft licenses, identify the affected account and services, check retention and downstream access, and record the current assignments. Microsoft's guide describes what happens to a user's data when you remove their license:",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Exchange Online data" },
            " is held for 30 days. After the 30-day grace period the data is deleted and can't be recovered, although content that matches retention labels is retained for discovery.",
          ],
          [
            { strong: "Search stops." },
            " When the license is removed, the user's mailbox is no longer searchable with Content Search or eDiscovery (Premium).",
          ],
          [
            { strong: "OneDrive files" },
            ": Microsoft's guide says files saved in OneDrive for Business aren't deleted unless the user is deleted from the Microsoft 365 admin center or removed through Active Directory synchronization. Do not treat that as a guarantee. Copy or hand over any files that must be kept, and check your retention settings, before you remove the license.",
          ],
          [
            { strong: "Inactive mailboxes." },
            " With an Enterprise subscription such as Office 365 Enterprise E3, Exchange Online can preserve the mailbox data of a deleted user account by using inactive mailboxes.",
          ],
          [
            { strong: "Installed apps." },
            " A user who still has Microsoft 365 productivity apps installed sees Unlicensed Product and activation errors in Office.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "If a leaver's mailbox should become shared, check the ",
          {
            text: "licensing for a shared mailbox",
            href: "/blog/shared-mailbox-license",
          },
          " before you remove anything. The ",
          {
            text: "checks before removal for disabled users",
            href: "/blog/remove-license-from-disabled-user#check-before-removal",
          },
          " apply to any account on your list.",
        ],
      },
      {
        type: "h2",
        id: "remove-licenses",
        text: "Remove the licenses",
      },
      {
        type: "p",
        text: [
          "Start with a small batch and check it before you repeat the step. There are three ways to do the removal itself.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Microsoft 365 admin center." },
            " Microsoft requires at least a License or User Administrator to assign licenses, so use an account with that role. For one user, open ",
            { strong: "Users > Active users" },
            ", select the row, open ",
            { strong: "Licenses and Apps" },
            ", clear the licenses and select ",
            { strong: "Save changes" },
            ". For several users, select them, choose ",
            { strong: "Manage product licenses" },
            " and use ",
            { strong: "Unassign all" },
            " only when the decision is to remove every license from those accounts.",
          ],
          [
            { strong: "PowerShell." },
            " Microsoft documents removing licenses with the Microsoft Graph PowerShell SDK. A script generated from a finding is a proposal that requires separate review and execution. See ",
            {
              text: "Microsoft's PowerShell license removal guide",
              href: "https://learn.microsoft.com/en-us/microsoft-365/enterprise/remove-licenses-from-user-accounts-with-microsoft-365-powershell?view=o365-worldwide",
            },
            ".",
          ],
          [
            { strong: "One-click reclaim." },
            " Included in the Pro and MSP plans, and off until a workspace Owner connects it. It removes licenses from LicenseMeter with approval and a 14-day undo, through a separate opt-in Microsoft app. The Microsoft 365 connector stays read-only.",
          ],
        ],
      },
      {
        type: "h2",
        id: "use-one-click-reclaim",
        text: "How a reclaim request works",
      },
      {
        type: "p",
        text: [
          "On the ",
          { strong: "Findings" },
          " page, select the findings for the users whose licenses should go and choose ",
          { strong: "Request reclaim" },
          ". Up to 50 users fit in one request. The review page lists each user with the licenses to remove and the monthly saving, and shows why a user cannot be reclaimed: a license that comes through a group, a license the user no longer holds, a missing assignment source from the last sync, a matching finding exclusion or an open request.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Approval." },
            " By default, one admin requests and a different admin or owner approves in LicenseMeter. Owners can choose one-admin approval instead, where the requester confirms by typing the number of licenses. A request that is not approved and run within 14 days expires.",
          ],
          [
            { strong: "A fresh check." },
            " For each user, LicenseMeter reads the current licenses again and skips any license that is no longer assigned directly. The request page shows each user as Removed, Skipped or Failed, with the reason.",
          ],
          [
            { strong: "Scope." },
            " The reclaim app holds one Microsoft Graph application permission, LicenseAssignment.ReadWrite.All, and cannot change users, groups, mailboxes or files. Every request, approval, removal and undo is recorded in the activity log.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Removing a license that includes Exchange Online starts Microsoft's 30-day countdown before the mailbox is deleted, so check retention and downstream access before you approve, as you would for a manual removal. The ",
          {
            text: "one-click reclaim docs",
            href: "https://docs.licensemeter.com/findings/reclaim/",
          },
          " cover setup, approval rules and the activity log.",
        ],
      },
      {
        type: "h2",
        id: "sync-and-verify",
        text: "Sync, verify and reduce what you buy",
      },
      {
        type: "p",
        text: [
          "After an approved change, run another sync. LicenseMeter resolves a finding automatically when the relevant condition is no longer present, and records a reason for new automatic resolutions. A verified license removal or purchased-seat reduction adds to Realized savings (30d) when it can be credited. Other resolutions appear under No longer flagged. On Pro and MSP, the savings ledger reverses an entry if the seat is assigned again or bought back. Financial savings still depend on the contract and billing cycle. See the ",
          {
            text: "remediation workflow",
            href: "https://docs.licensemeter.com/findings/workflow/",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "Microsoft's advice after unassigning licenses: if you don't plan to reassign the unused licenses to other users, consider removing the licenses from your subscription so that you're not paying for more licenses than you need. The ",
          {
            text: "steps to reduce the subscription quantity",
            href: "/blog/remove-license-from-disabled-user#reduce-subscription-quantity",
          },
          " are in the disabled-user guide.",
        ],
      },
      {
        type: "h2",
        id: "keep-undo-path",
        text: "Keep the undo path",
      },
      {
        type: "p",
        text: [
          "Record the current assignments before you remove anything. Reassigning the original license may restore access if a seat remains available, but it does not guarantee recovery of data already deleted under a service's retention rules.",
        ],
      },
      {
        type: "p",
        text: [
          "With one-click reclaim, every removal can be undone for 14 days, from the request page or the Undo available list on the Reclaim page. Undo:",
        ],
      },
      {
        type: "list",
        items: [
          [
            "gives the user the same licenses back, with the same disabled service plans;",
          ],
          [
            "checks first that a seat is free, and seats in Microsoft's grace period count;",
          ],
          [
            "leaves a license alone that someone already assigned again by hand;",
          ],
          [
            "reverses the savings-ledger credit and reopens the findings the removal closed.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Undoing within 14 days restores the license and the mailbox with it. If no seat is free, the removal stays undoable: free or buy a seat in Microsoft 365, then undo again. After you disconnect reclaim, restore licenses in the Microsoft 365 admin center instead.",
        ],
      },
      {
        type: "h2",
        id: "faq",
        text: "Frequently asked questions",
      },
      {
        type: "list",
        items: [
          [
            { strong: "Do I need a paid plan to remove licenses?" },
            " No. You can remove licenses in the Microsoft 365 admin center or with PowerShell on any plan, and Free includes every scan, finding and report. One-click reclaim is included in Pro and MSP.",
          ],
          [
            {
              strong:
                "Does acknowledging a finding change anything in Microsoft 365?",
            },
            " No. Acknowledging records review. Neither acknowledging nor reopening a finding changes anything at the provider.",
          ],
          [
            { strong: "Why can't a user be reclaimed?" },
            " The review page shows the reason: a license that comes through a group, a license the user no longer holds, a user who is no longer in the directory, a missing assignment source from the last sync, a finding exclusion or an open request that already includes the user. At approval time, a license that is no longer assigned directly is marked Skipped.",
          ],
        ],
      },
    ],
  },
  {
    slug: "microsoft-graph-licenseassignment-read-all",
    title: 'What the "Read all license assignments" Graph permission allows',
    description:
      "See the limits of LicenseAssignment.Read.All, the permissions for a read-only license review, and how to check a grant in Entra.",
    excerpt:
      "LicenseAssignment.Read.All is a Microsoft Graph permission that allows an app to read license assignments for users and groups. As an application permission it works without a signed-in user and needs admin consent, and as a delegated permission it acts on behalf of the signed-in user.",
    publishedOn: "2026-11-28",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "Compare LicenseMeter's grant with the docs",
      body: "Read the connector's permission table and consent lines, then match them against the Admin consent tab in your tenant.",
      primary: {
        label: "Read the Microsoft 365 connector permissions",
        href: "https://docs.licensemeter.com/connectors/microsoft/#data-used",
      },
      secondary: {
        label: "Review LicenseMeter security",
        href: "/security",
      },
    },
    body: [
      {
        type: "h2",
        id: "what-it-allows",
        text: "What LicenseAssignment.Read.All allows",
      },
      {
        type: "p",
        text: [
          "LicenseAssignment.Read.All lets an app read license assignments for users and groups. It cannot assign, change or remove a license. ",
          'Microsoft\'s permissions reference lists it in two forms, both with the display text "Read all license assignments." The application permission "Allows an app to read license assignments for users and groups, without a signed-in user" and requires admin consent. The delegated permission allows the same read on behalf of the signed-in user, and Microsoft lists it as not requiring admin consent. See ',
          {
            text: "Microsoft's Graph permissions reference",
            href: "https://learn.microsoft.com/en-us/graph/permissions-reference",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "For ",
          { strong: "GET /subscribedSkus" },
          ", Microsoft marks LicenseAssignment.Read.All as the least privileged permission for both delegated and application access. Directory.Read.All, Directory.ReadWrite.All, Organization.Read.All and Organization.ReadWrite.All are listed as higher privileged alternatives. Microsoft's advice is to use a higher privileged permission only if your app requires it. See ",
          {
            text: "the List subscribedSkus permissions table",
            href: "https://learn.microsoft.com/en-us/graph/api/subscribedsku-list?view=graph-rest-1.0",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "subscribedskus-fields",
        text: "What the subscribedSkus counts show",
      },
      {
        type: "p",
        text: [
          "Each SKU in the response carries these fields, as defined in ",
          {
            text: "the subscribedSku resource reference",
            href: "https://learn.microsoft.com/en-us/graph/api/resources/subscribedsku?view=graph-rest-1.0",
          },
          ":",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "skuPartNumber:" },
            " the SKU part number, for example AAD_PREMIUM or RMSBASIC.",
          ],
          [
            { strong: "consumedUnits:" },
            " the number of licenses that have been assigned.",
          ],
          [
            { strong: "prepaidUnits:" },
            " information about the number and status of prepaid licenses.",
          ],
          [
            { strong: "appliesTo:" },
            " only SKUs with target class User are assignable.",
          ],
          [
            { strong: "capabilityStatus:" },
            " Enabled means prepaidUnits has at least one enabled unit. LockedOut means the customer canceled the subscription.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Inside prepaidUnits, ",
          {
            text: "the licenseUnitsDetail resource",
            href: "https://learn.microsoft.com/en-us/graph/api/resources/licenseunitsdetail?view=graph-rest-1.0",
          },
          " splits the units by status:",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "enabled:" },
            " units that are enabled for the active subscription of the SKU.",
          ],
          [
            { strong: "warning:" },
            " units in warning status. When the subscription has expired, there is a grace period to renew before it is canceled and moved to a suspended state.",
          ],
          [
            { strong: "suspended:" },
            " units suspended because the subscription was canceled. They can't be assigned but can still be reactivated before they're deleted.",
          ],
          [
            { strong: "lockedOut:" },
            " units locked out because the subscription was canceled.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Reading consumedUnits next to prepaidUnits puts assigned licenses beside the number and status of prepaid licenses for each SKU. The method supports only the $select query parameter and doesn't support $filter, so narrow the fields with $select and filter the results on your side.",
        ],
      },
      {
        type: "h2",
        id: "what-it-does-not-cover",
        text: "What LicenseAssignment.Read.All does not cover",
      },
      {
        type: "list",
        items: [
          [
            { strong: "Changing assignments." },
            ' Managing license assignments is a separate permission, LicenseAssignment.ReadWrite.All, shown as "Manage all license assignments". Its application form allows an app to manage license assignments for users and groups without a signed-in user. If you see this line in a dialog for a tool you expected to be read-only, stop and ask why.',
          ],
          [
            { strong: "Per-user licenseDetails without a signed-in user." },
            " For the List licenseDetails API, Microsoft lists delegated LicenseAssignment.Read.All as least privileged and application permissions as not supported. See ",
            {
              text: "the List licenseDetails permissions table",
              href: "https://learn.microsoft.com/en-us/graph/api/user-list-licensedetails?view=graph-rest-1.0",
            },
            ".",
          ],
          [
            { strong: "Listing users." },
            " LicenseAssignment.Read.All is not among the application permissions Microsoft lists for List users. The least privileged one there is User.Read.All. See ",
            {
              text: "the List users permissions table",
              href: "https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-1.0",
            },
            ".",
          ],
          [
            { strong: "Enabling or disabling accounts." },
            " Microsoft names User.EnableDisableAccount.All plus User.Read.All as the least privileged combination to read and write the accountEnabled property.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Directory.Read.All reads data in your organization's directory, such as users, groups and apps. Organization.Read.All reads the organization and related resources, such as subscribed SKUs and tenant branding information. For reading SKUs, Microsoft lists both as higher privileged than LicenseAssignment.Read.All.",
        ],
      },
      {
        type: "p",
        text: [
          "If your review ends with removing licenses from accounts that are already disabled, follow the ",
          {
            text: "license removal guide for disabled Microsoft 365 users",
            href: "/blog/remove-license-from-disabled-user",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "read-only-permission-set",
        text: "A read-only permission set for a license review",
      },
      {
        type: "p",
        text: [
          "LicenseMeter's live connector pairs LicenseAssignment.Read.All with four other read permissions. It reads directory users and assigned licenses, purchased and assigned SKU counts, available sign-in activity, usage and Copilot reports, and report-privacy settings. Each line shows the text Microsoft displays in the consent dialog and what the connector reads with it.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "User.Read.All" },
            ' ("Read all users\' full profiles"): directory users, enabled state and assigned licenses.',
          ],
          [
            { strong: "AuditLog.Read.All" },
            ' ("Read all audit log data"): sign-in timestamps, subject to the tenant\'s licensing and available signal.',
          ],
          [
            { strong: "Reports.Read.All" },
            ' ("Read all usage reports"): usage and Copilot activity reports.',
          ],
          [
            { strong: "LicenseAssignment.Read.All" },
            ' ("Read all license assignments."): purchased versus assigned seat counts.',
          ],
          [
            { strong: "ReportSettings.Read.All" },
            ' ("Read all admin report settings"): whether reports conceal user identities.',
          ],
          [
            { strong: "GroupMember.Read.All" },
            ' ("Read all group memberships"): license-assigning group types and reclaim policy exclusions.',
          ],
        ],
      },
      {
        type: "p",
        text: [
          "Microsoft lists all six application permissions as requiring admin consent. Read access is tenant-wide for the approved data, not limited to the person who signs in. The connector does not request mailbox, calendar, Teams message, OneDrive file or SharePoint document content. See ",
          {
            text: "the connector's data and permission table",
            href: "https://docs.licensemeter.com/connectors/microsoft/#data-used",
          },
          ".",
        ],
      },
      {
        type: "note",
        title: "The sixth line in the dialog",
        text: [
          "Microsoft adds \"Sign in and read user profile\" (User.Read, delegated) to the consent dialog itself. LicenseMeter's connector registration doesn't declare it, and the connector authenticates as an application without a signed-in user, so it never reads data on behalf of the approving administrator.",
        ],
      },
      {
        type: "h2",
        id: "check-grant-in-entra",
        text: "Check what an app was granted in Entra",
      },
      {
        type: "steps",
        items: [
          {
            title: "Open the enterprise application",
            body: [
              "Sign in to the Microsoft Entra admin center as at least a Cloud Application Administrator. Browse to ",
              { strong: "Entra ID > Enterprise apps > All applications" },
              " and select the application you want to check.",
            ],
          },
          {
            title: "Read the Admin consent tab",
            body: [
              "Select ",
              { strong: "Permissions" },
              ". The ",
              { strong: "Admin consent" },
              " tab shows permissions that apply to your entire organization. The ",
              { strong: "User consent" },
              " tab shows permissions granted to a specific user or group.",
            ],
          },
          {
            title: "Open the details of each permission",
            body: [
              "Select a permission from the list to open the ",
              { strong: "Permission Details" },
              " pane. Compare each entry with the permissions the vendor or app owner documented.",
            ],
          },
          {
            title: "Revoke a permission you don't expect",
            body: [
              "Before you revoke, confirm with the app's owner which feature relies on the permission. In the Admin consent tab, choose the permission, select the ",
              { strong: "..." },
              " control for it, then select ",
              { strong: "Revoke permission" },
              ". Revoking the current grant doesn't stop users from consenting again to the permissions the application requests.",
            ],
          },
        ],
      },
      {
        type: "p",
        text: [
          "You can't revoke permissions in the User consent tab using the portal. Microsoft points to Microsoft Graph API calls or PowerShell cmdlets for those.",
        ],
      },
      {
        type: "p",
        text: [
          "See ",
          {
            text: "Microsoft's guide to reviewing permissions granted to enterprise applications",
            href: "https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/manage-application-permissions",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "check-licensemeter-grant",
        text: "Check LicenseMeter's connector grant",
      },
      {
        type: "p",
        text: [
          "Accepting consent creates an enterprise application named ",
          { strong: "LicenseMeter Connector" },
          " in your tenant. Its publisher is Ugurlabs UG (haftungsbeschränkt) as a Microsoft verified publisher, and its application ID is ",
          { strong: "1a1a346a-05d5-4f54-87a5-5b5e63f9c610" },
          ". In Enterprise applications, clear the application type filter or search by name or application ID, then open Permissions. The Admin consent tab lists the six Microsoft Graph application permissions. No client secret or certificate is created in your tenant.",
        ],
      },
      {
        type: "p",
        text: [
          "A publisher shown as unverified, a different application name, or any permission containing write, manage or mail, file and chat content is not the LicenseMeter connector. Select Cancel and contact Support. See ",
          {
            text: "how to review Microsoft's approval screen and find the grant afterwards",
            href: "https://docs.licensemeter.com/connectors/microsoft-managed/",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "Consent grants no connector write permission. To end the connector's access, disconnect it and revoke that application's permissions in Entra, or delete the enterprise application. Previously collected data remains until separately deleted. The ",
          { text: "security overview", href: "/security" },
          " and the ",
          { text: "trust center", href: "/trust-center" },
          " describe how the rest of the service handles that data, and the ",
          { text: "FAQ", href: "/faq" },
          " answers whether LicenseMeter can change anything in your tenant.",
        ],
      },
      {
        type: "h2",
        id: "faq",
        text: "Frequently asked questions",
      },
      {
        type: "list",
        items: [
          [
            {
              strong:
                "Can LicenseAssignment.Read.All assign or remove licenses?",
            },
            ' No. Microsoft describes it as a read permission. Managing assignments is LicenseAssignment.ReadWrite.All, shown as "Manage all license assignments". LicenseMeter\'s connector never holds it. The separate, opt-in ',
            {
              text: "one-click reclaim app",
              href: "https://docs.licensemeter.com/findings/reclaim/",
            },
            " holds it as its single permission.",
          ],
          [
            { strong: "Does the delegated permission need admin consent?" },
            " Microsoft lists admin consent as not required for the delegated permission and required for the application permission.",
          ],
          [
            {
              strong:
                "Do I need Directory.Read.All or Organization.Read.All to read subscribedSkus?",
            },
            " No. Microsoft lists LicenseAssignment.Read.All as the least privileged permission for that API and the other two as higher privileged.",
          ],
          [
            {
              strong:
                "Can an app read a user's licenseDetails with application permissions?",
            },
            " Microsoft lists application permissions as not supported for List licenseDetails. The least privileged delegated permission there is LicenseAssignment.Read.All.",
          ],
          [
            { strong: "What does the User consent tab show?" },
            " Permissions granted to a specific user or group, as opposed to the organization-wide grants on the Admin consent tab. You can't revoke User consent permissions in the portal.",
          ],
        ],
      },
    ],
  },
  {
    slug: "intune-software-metering",
    title: "How to do software metering in Microsoft Intune",
    description:
      "Compare Intune inventory with SCCM software metering. Track Windows app starts with Event ID 4688 and Intune Remediations before renewing desktop licenses.",
    excerpt:
      "Microsoft Intune has no built-in software metering equivalent to Configuration Manager (SCCM). Discovered apps and App inventory show installed software only.",
    publishedOn: "2026-11-27",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "Preview Software Metering before rollout",
      body: "See a report with fictional device data or follow the setup guide for your Intune pilot.",
      primary: {
        label: "Explore the sample metering report",
        href: "https://docs.licensemeter.com/connectors/windows-metering/#see-it-in-the-sample-workspace-first",
      },
      secondary: {
        label: "Read the metering setup guide",
        href: "https://docs.licensemeter.com/connectors/windows-metering/",
      },
    },
    body: [
      {
        type: "h2",
        id: "intune-versus-sccm",
        text: "Intune app inventory and SCCM software metering",
      },
      {
        type: "p",
        text: [
          "To decide whether to renew licenses for Visio, Project, Acrobat Pro or a CAD tool, use Windows process auditing with Intune Remediations to collect app start evidence on the devices where you deployed it. See ",
          {
            text: "Microsoft's guide to Discovered apps and App inventory",
            href: "https://learn.microsoft.com/en-us/intune/app-management/discovered-apps",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "Configuration Manager meters Windows desktop apps with .exe files. Enable software metering in client settings and define rules by file name or original file name, with version and language criteria. Viewing reports requires a reporting services point. Clients submit data on a seven-day default collection schedule. Metering records and summaries stay in the Configuration Manager database until configurable site maintenance tasks delete them. See ",
          {
            text: "Microsoft's Configuration Manager software metering reference",
            href: "https://learn.microsoft.com/en-us/intune/configmgr/apps/deploy-use/monitor-app-usage-with-software-metering",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "check-remediations-requirements",
        text: "Check Intune Remediations requirements",
      },
      {
        type: "p",
        text: [
          "Start with a small group of Microsoft Entra joined or hybrid joined Windows devices. They must run Windows Enterprise, Pro or Education and be enrolled in Intune MDM, or be co-managed Windows devices. Their users need Windows Enterprise E3 or E5, Windows Education A3 or A5, or Windows Virtual Desktop Access (VDA) per user. An Intune Service Administrator must confirm licensing before the first use. See ",
          {
            text: "Microsoft's device and licensing requirements for Remediations",
            href: "https://learn.microsoft.com/en-us/intune/device-management/tools/deploy-remediations#prerequisites",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "collect-app-starts",
        text: "Collect Windows app starts with Event ID 4688",
      },
      {
        type: "steps",
        items: [
          {
            title: "Enable Audit Process Creation",
            body: [
              "In your approved Intune settings catalog or Group Policy, go to Advanced Audit Policy Configuration > Detailed Tracking and enable ",
              { strong: "Audit Process Creation (Success)" },
              ". Windows writes Event ID 4688 to the Security log when a process starts. Leave command-line auditing out of this setup because the event already identifies the new executable. On a pilot device, confirm Success is enabled with ",
              {
                strong:
                  'auditpol /get /subcategory:"{0CCE922B-69AE-11D9-BED3-505054503030}"',
              },
              ". Start a pilot app and confirm its executable appears in the event. See ",
              {
                text: "Microsoft's Audit Process Creation policy",
                href: "https://learn.microsoft.com/en-us/previous-versions/windows/it-pro/windows-10/security/threat-protection/auditing/audit-process-creation",
              },
              " and ",
              {
                text: "the Event ID 4688 field reference",
                href: "https://learn.microsoft.com/en-us/previous-versions/windows/it-pro/windows-10/security/threat-protection/auditing/event-4688",
              },
              ".",
            ],
          },
          {
            title: "Size the Security log for the pilot",
            body: [
              "The default maximum is 20 MB. If old events are overwritten between runs, try 100 to 200 MB as a starting point. Set the maximum through Administrative Templates > Windows Components > Event Log Service > Security > Specify the maximum log file size (KB), or the equivalent Group Policy setting. Restart the device, then confirm the applied size with ",
              { strong: "wevtutil gl Security" },
              ".",
            ],
          },
          {
            title: "Assign a detection-only script",
            body: [
              "In the Intune admin center, open Devices > Scripts and remediations. Upload a UTF-8 detection script that reads Event ID 4688 locally and matches the executable names you want to meter. Return a compact device-level summary within Intune's 2,048-character output limit and exit with code 0 after a successful run. Keep personal data, including user names and raw event contents, out of collection and output. Set ",
              { strong: "Run this script using the logged-on credentials" },
              " to No so it runs as SYSTEM, and set ",
              { strong: "Run script in 64-bit PowerShell" },
              " to Yes. Assign it to the pilot group hourly.",
            ],
          },
          {
            title: "Check collection and coverage before expanding",
            body: [
              "Verify that a known pilot app start appears in the script output. Keep a local checkpoint so you can carry results across runs and identify gaps when events roll over before the script can read them. Intune can run the script hourly, but it sends recurring results when they change and sends an unchanged result every seven days. Check reporting and coverage before widening the assignment. See ",
              {
                text: "Microsoft's Remediations deployment and reporting guidance",
                href: "https://learn.microsoft.com/en-us/intune/device-management/tools/deploy-remediations",
              },
              ".",
            ],
          },
        ],
      },
      {
        type: "h2",
        id: "before-reclaiming-licenses",
        text: "What to check before reclaiming a desktop app license",
      },
      {
        type: "list",
        items: [
          [
            { strong: "Wait for a full observation window." },
            " Choose 30, 60 or 90 days and confirm uninterrupted coverage on the device. Treat missing results, stale checkpoints and lost events as unknown.",
          ],
          [
            { strong: "Check the work the app supports." },
            " Ask the app owner about seasonal work, infrequent tasks and shared devices where a quiet period can still be normal.",
          ],
          [
            { strong: "Check which executable started." },
            " Look for background launches and other programs that share the same executable name before you interpret a start as evidence of demand.",
          ],
          [
            { strong: "Confirm the assignment and owner." },
            " Verify who or what holds the license and confirm continued access needs with the owner before uninstalling the app or reclaiming the seat.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "For a separate review of cloud account activity, see ",
          {
            text: "how to find inactive users in Microsoft 365",
            href: "/blog/find-inactive-users-microsoft-365",
          },
          ". For Windows 365 Cloud PCs, which have their own connection time reports, see ",
          {
            text: "how to find and reclaim underused Windows 365 Cloud PCs",
            href: "/blog/find-underused-windows-365-cloud-pcs",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "licensemeter-software-metering",
        text: "How LicenseMeter Software Metering collects app starts",
      },
      {
        type: "p",
        text: [
          "LicenseMeter generates a workspace-specific detection script and combines its start results with Intune install status. It covers Intune-deployed Win32, Microsoft Store, WinGet and line-of-business apps, plus Microsoft 365 Apps with Visio and Project listed separately. The report shows which devices have the app installed and which started it during the observation window. See ",
          {
            text: "the Software Metering report overview",
            href: "/blog/software-metering",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "Metering uses a separate Microsoft Entra app with its own consent. LicenseMeter reads results live from Intune and caches them in server memory for at most five minutes, without storing them. The collector reports no user names, command lines or file paths. Software Metering is included in ",
          { text: "the Pro and MSP plans", href: "/pricing#software-metering" },
          ".",
        ],
      },
      {
        type: "h2",
        id: "faq",
        text: "Frequently asked questions",
      },
      {
        type: "list",
        items: [
          [
            { strong: "What does Discovered apps show on personal devices?" },
            " It collects managed apps on personal devices. On corporate devices, it inventories both managed and unmanaged apps.",
          ],
          [
            { strong: "Can I measure app starts from before rollout?" },
            " Start your observation window with the first collector run. A short Security log cannot reconstruct months of activity.",
          ],
          [
            { strong: "Does a start tell me how long someone used the app?" },
            " A start records a process launch. Measuring foreground time or productive work would require different evidence.",
          ],
          [
            { strong: "Can I preview the report before granting consent?" },
            " Yes. Choose Open the sample tenant, then Software Metering in the sidebar to explore fictional results without granting Microsoft permissions.",
          ],
        ],
      },
    ],
  },
  {
    slug: "find-inactive-users-microsoft-365",
    title: "How to find inactive users in Microsoft 365",
    description:
      "Read-only Microsoft Graph PowerShell script to list licensed Microsoft 365 users with no sign-in for 90 days, with what it misses and a no-script option.",
    seoTitle: "Find inactive licensed Microsoft 365 users (Graph PowerShell)",
    seoDescription:
      "Entra ID has no built-in inactive user report. Combine the Microsoft 365 Active users report with last sign-in times to find inactive licensed accounts.",
    excerpt:
      "To find inactive licensed users in Microsoft 365, read each licensed user's signInActivity from Microsoft Graph and list the accounts whose newest sign-in is older than your cutoff. The script below does that read-only. A blank value is not proof that an account is unused, so check the edge cases before you remove a license.",
    publishedOn: "2026-11-26",
    updatedOn: "2026-12-22",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "Review inactive licensed users",
      body: "See how LicenseMeter flags inactive seats and what to check before removing a license.",
      primary: {
        label: "Review the inactive seat finding",
        href: "/waste/inactive-licensed-users",
      },
      secondary: {
        label: "Review licensed accounts with no usable activity",
        href: "/waste/licensed-but-never-active",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "To find Microsoft 365 users who hold a license but have been inactive for 90 days, read each licensed user's sign-in activity from Microsoft Graph and keep the accounts whose newest sign-in is older than your cutoff. The script below does that read-only and writes a CSV. It needs Microsoft Entra ID P1 or P2 in the tenant, because Microsoft returns ",
          {
            strong: "signInActivity",
          },
          " only for tenants with a premium license. Treat the output as a list to review, not a list to remove.",
        ],
      },
      {
        type: "h2",
        id: "graph-powershell-script",
        text: "Script: list inactive licensed users with Microsoft Graph PowerShell",
      },
      {
        type: "p",
        text: [
          "Install the SDK once with ",
          {
            strong: "Install-Module Microsoft.Graph -Scope CurrentUser",
          },
          ", then run the script as an account that can read sign-in activity and subscribed SKUs, such as a Global Reader. The three scopes are ",
          {
            strong: "User.Read.All",
          },
          " for the users, ",
          {
            strong: "AuditLog.Read.All",
          },
          ", which Microsoft's ",
          {
            text: "List users reference",
            href: "https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-1.0",
          },
          " requires for signInActivity, and ",
          {
            strong: "Directory.Read.All",
          },
          ". Microsoft's ",
          {
            text: "troubleshooting guide for sign-in activity queries",
            href: "https://learn.microsoft.com/en-us/troubleshoot/entra/entra-id/users-groups-entra-apis/b2c-or-tenant-premium-license-sign-in-activities",
          },
          " says to request both audit and directory scopes, because ",
          {
            strong: "AuditLog.Read.All",
          },
          " alone can fail intermittently when the tenant's license information is not cached. Change ",
          {
            strong: "$days",
          },
          " to match your policy.",
        ],
      },
      {
        type: "code",
        label:
          "Microsoft Graph PowerShell: licensed users with no sign-in since the cutoff",
        code: "# Read-only. signInActivity needs Microsoft Entra ID P1 or P2 in the tenant.\nConnect-MgGraph -Scopes \"User.Read.All\",\"AuditLog.Read.All\",\"Directory.Read.All\" -NoWelcome\n\n$days   = 90\n$cutoff = (Get-Date).ToUniversalTime().AddDays(-$days)\n\n# SKU id -> product name, so the CSV shows names instead of GUIDs\n$skuNames = @{}\nGet-MgSubscribedSku -All | ForEach-Object { $skuNames[$_.SkuId] = $_.SkuPartNumber }\n\n$users = Get-MgUser -All -PageSize 500 `\n  -Filter 'assignedLicenses/$count ne 0' -ConsistencyLevel eventual -CountVariable licensedCount `\n  -Property Id,DisplayName,UserPrincipalName,UserType,AccountEnabled,CreatedDateTime,AssignedLicenses,SignInActivity\n\n$report = foreach ($u in $users) {\n  # Newest of the three timestamps. Failed attempts count as activity,\n  # so the list errs toward fewer candidates, not more.\n  $newest = @(\n    $u.SignInActivity.LastSuccessfulSignInDateTime,\n    $u.SignInActivity.LastSignInDateTime,\n    $u.SignInActivity.LastNonInteractiveSignInDateTime\n  ) | Where-Object { $_ } | Sort-Object -Descending | Select-Object -First 1\n\n  $status = if ($newest) { if ($newest -lt $cutoff) { 'Inactive' } else { 'Active' } }\n            elseif ($u.CreatedDateTime -lt $cutoff) { 'NoSignInRecorded' }\n            else { 'NewAccount' }\n\n  if ($status -in 'Inactive','NoSignInRecorded') {\n    [pscustomobject]@{\n      UserPrincipalName = $u.UserPrincipalName\n      DisplayName       = $u.DisplayName\n      UserType          = $u.UserType\n      AccountEnabled    = $u.AccountEnabled\n      Status            = $status\n      LastSignIn        = $newest\n      DaysSinceSignIn   = if ($newest) { [int]((Get-Date).ToUniversalTime() - $newest).TotalDays }\n      Licenses          = ($u.AssignedLicenses | ForEach-Object { $skuNames[$_.SkuId] }) -join '; '\n    }\n  }\n}\n\n$report | Sort-Object Status, DaysSinceSignIn -Descending |\n  Export-Csv .\\inactive-licensed-users.csv -NoTypeInformation\n\"$(@($report).Count) of $licensedCount licensed users flagged. Cutoff: $($cutoff.ToString('yyyy-MM-dd')) UTC\"",
      },
      {
        type: "p",
        text: [
          "The script uses the newest of ",
          {
            strong: "lastSuccessfulSignInDateTime",
          },
          ", ",
          {
            strong: "lastSignInDateTime",
          },
          " and ",
          {
            strong: "lastNonInteractiveSignInDateTime",
          },
          ". Microsoft says ",
          {
            strong: "lastSignInDateTime",
          },
          " records attempts, failed ones included, and that only ",
          {
            strong: "lastSuccessfulSignInDateTime",
          },
          " shows when the account was truly accessed. It also says ",
          {
            strong: "lastSuccessfulSignInDateTime",
          },
          " is not backfilled before December 1, 2023. Taking the newest of the three avoids flagging accounts that only have an older-style value.",
        ],
      },
      {
        type: "h2",
        id: "what-the-script-catches",
        text: "What the script catches and what it misses",
      },
      {
        type: "table",
        caption: "Coverage of the sign-in script",
        head: ["Case", "What the script does", "What to do"],
        rows: [
          [
            ["Licensed member or guest with no sign-in since the cutoff"],
            ["Flags it as Inactive"],
            ["Review the person and the role before any change."],
          ],
          [
            ["Licensed account with no sign-in value at all"],
            [
              "Flags it as NoSignInRecorded when the account is older than the cutoff",
            ],
            [
              "Check the account's purpose. Service accounts and shared mailboxes often have no interactive sign-in.",
            ],
          ],
          [
            ["Account created inside the cutoff window"],
            ["Skips it as NewAccount"],
            ["Run the script again after the window passes."],
          ],
          [
            ["Sign-in data lags"],
            ["Microsoft says the value can take up to 24 hours to update"],
            ["Leave a margin of a few days around the cutoff."],
          ],
          [
            ["Work done without a new sign-in"],
            [
              "Not caught. A mailbox that only receives mail or is used through delegates can look inactive",
            ],
            [
              "Compare with the workload last active dates in the Active users report.",
            ],
          ],
          [
            ["Tenant without Entra ID P1 or P2"],
            ["The request fails with a premium license error"],
            [
              "Use the admin center usage report, or a tool that reads usage reports.",
            ],
          ],
          [
            ["Group-based licenses"],
            ["Lists the products but not where each came from"],
            ["Use licenseAssignmentStates to see direct or group assignments."],
          ],
          [
            ["Several tenants (MSP)"],
            ["Reads one tenant per run"],
            [
              "Run it once per tenant with Connect-MgGraph -TenantId, or use a portfolio view.",
            ],
          ],
        ],
      },
      {
        type: "h2",
        id: "empty-last-sign-in",
        text: "Why the last sign-in date from Get-MgUser is empty",
      },
      {
        type: "p",
        text: [
          "A blank value from Get-MgUser almost always has one of these causes:",
        ],
      },
      {
        type: "list",
        items: [
          [
            {
              strong: "The property was not requested.",
            },
            " Get-MgUser does not return ",
            {
              strong: "SignInActivity",
            },
            " by default. Add it to ",
            {
              strong: "-Property",
            },
            ", or select it in the query. Microsoft lowers the page size limit to 500 when you do.",
          ],
          [
            {
              strong: "The tenant has no premium license.",
            },
            " Microsoft states that ",
            {
              strong: "signInActivity",
            },
            " needs Entra ID P1 or P2 and the ",
            {
              strong: "AuditLog.Read.All",
            },
            " permission.",
          ],
          [
            {
              strong: "The account never attempted a sign-in.",
            },
            " Per ",
            {
              text: "Microsoft's guidance on inactive accounts",
              href: "https://learn.microsoft.com/en-us/entra/identity/monitoring-health/howto-manage-inactive-user-accounts",
            },
            ", the value can also be blank when the last attempt was before April 2020.",
          ],
          [
            {
              strong: "You read the newer property on an old account.",
            },
            " ",
            {
              strong: "lastSuccessfulSignInDateTime",
            },
            " exists only from December 1, 2023 and is not backfilled.",
          ],
        ],
      },
      {
        type: "h2",
        id: "admin-center-and-entra-reports",
        text: "No script: use the admin center and Entra reports",
      },
      {
        type: "p",
        text: [
          "The same review works without PowerShell, in the Microsoft 365 admin center and the Microsoft Entra admin center. The steps below use the workload last active dates and the last interactive sign-in column.",
        ],
      },
      {
        type: "h2",
        id: "choose-an-inactivity-threshold",
        text: "Choose a cutoff date",
      },
      {
        type: "p",
        text: [
          "Start with your organization's inactivity policy. Microsoft suggests 90 to 180 days as a reasonable window for many organizations. Allow for planned leave and other legitimate absences, then use the same cutoff date for workload activity and sign-in review. See ",
          {
            text: "Microsoft's guidance on inactive accounts",
            href: "https://learn.microsoft.com/en-us/entra/identity/monitoring-health/howto-manage-inactive-user-accounts",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "MSPs in the CSP program can also see a six-month inactive users list in Microsoft 365 Lighthouse. For what that view covers and what it leaves out, see ",
          {
            text: "Lighthouse inactive users compared with a license waste tool",
            href: "/blog/lighthouse-inactive-users-license-cleanup",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "export-the-active-users-report",
        text: "Open and export the Active users report",
      },
      {
        type: "steps",
        items: [
          {
            title: "Find the report",
            body: [
              "In the Microsoft 365 admin center, open ",
              { strong: "Reports > Usage" },
              ". Use ",
              { strong: "Show all" },
              " if Reports is hidden. Under Reports on the Usage page, select ",
              { strong: "Microsoft 365 apps > Active users" },
              ".",
            ],
          },
          {
            title: "Read the last active dates",
            body: [
              "Use ",
              { strong: "Choose columns" },
              " to show the last active dates for Exchange, OneDrive, SharePoint, Viva Engage, and Microsoft Teams. Each date reflects the most recent intentional activity in that workload, regardless of the trend period you select. The trend options are 7, 30, 90, or 180 days. The data usually covers activity up to the last 24 to 48 hours.",
            ],
          },
          {
            title: "Export to CSV",
            body: [
              "Select ",
              { strong: "Export" },
              " to download usage data for all users. Sort and filter the workload dates in your spreadsheet.",
            ],
          },
        ],
      },
      {
        type: "p",
        text: [
          "See ",
          {
            text: "Microsoft's Active users report column definitions",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/activity-reports/active-users-ww?view=o365-worldwide",
          },
          " and ",
          {
            text: "the usage reports overview",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/activity-reports/activity-reports?view=o365-worldwide",
          },
          " for how Microsoft defines the last activity date.",
        ],
      },
      {
        type: "h2",
        id: "concealed-user-names",
        text: "Check report privacy if names are concealed",
      },
      {
        type: "p",
        text: [
          "Microsoft has hidden user identities in usage reports by default since September 1, 2021. Get internal approval before showing names. The setting applies across the tenant, and showing identifiable user information is a logged event in the Microsoft Purview audit log. See ",
          {
            text: "Microsoft's explanation of anonymous user names",
            href: "https://learn.microsoft.com/en-us/troubleshoot/microsoft-365/admin/miscellaneous/reports-show-anonymous-user-name",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "After approval, a Global Administrator can open ",
          { strong: "Settings > Org Settings > Services > Reports" },
          " in the Microsoft 365 admin center, clear ",
          { strong: "Conceal user, group, and site names in all reports" },
          ", and select ",
          { strong: "Save" },
          ". Allow a few minutes for the change to take effect before exporting again. See ",
          {
            text: "how report privacy affects LicenseMeter's detection coverage",
            href: "https://docs.licensemeter.com/troubleshooting/report-privacy/",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "check-last-interactive-sign-in",
        text: "Check the last interactive sign-in in Entra",
      },
      {
        type: "steps",
        items: [
          {
            title: "Add the sign-in column",
            body: [
              "In the Microsoft Entra admin center, sign in as at least a Reports Reader and open ",
              { strong: "Entra ID > Users" },
              ". Choose ",
              { strong: "Manage view > Edit columns" },
              ", select ",
              { strong: "+ Add column" },
              ", add ",
              { strong: "Last interactive sign-in time" },
              ", and save.",
            ],
          },
          {
            title: "Filter by the cutoff",
            body: [
              "Select ",
              { strong: "Add filter" },
              ", set a time frame with the filter options, choose ",
              { strong: "<=" },
              " as the operator, and select your cutoff date.",
            ],
          },
        ],
      },
      {
        type: "p",
        text: [
          "Microsoft notes that the last sign-in date and time in the Entra admin center can take up to 24 hours to update, so treat dates close to your cutoff with care. Users with no value in the column need a separate look before you draw any conclusion.",
        ],
      },
      {
        type: "h2",
        id: "compare-dates",
        text: "Compare the dates for each user",
      },
      {
        type: "p",
        text: [
          "Match the users in Entra to their rows in the usage export. Take the most recent date across the available workload and sign-in dates, then flag users whose newest recorded date is on or before your cutoff. The two sources can disagree because they track different events. If a workload shows recent activity, keep that user off the inactivity list even if their last interactive sign-in is old.",
        ],
      },
      {
        type: "p",
        text: [
          "Look up users with blank dates separately in the unfiltered list. Where both sources lack a usable date, check the age of the account and the available report coverage before treating it as inactive.",
        ],
      },
      {
        type: "p",
        text: [
          "Inactivity is one of three signals for unused licenses. For seats nobody holds and licenses on disabled accounts, see ",
          {
            text: "how to find unused Microsoft 365 licenses",
            href: "/blog/find-unused-microsoft-365-licenses",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "review-before-acting",
        text: "Review each account before changing access",
      },
      {
        type: "p",
        text: [
          "Microsoft suggests starting with three questions after you identify inactive users.",
        ],
      },
      {
        type: "list",
        items: [
          ["Does the person still work for the organization?"],
          [
            "Does the person still need access to the resources they have access to?",
          ],
          ["Does the organization still need this account for another reason?"],
        ],
      },
      {
        type: "p",
        text: [
          "If an account is already disabled and you've approved removing its license, follow the ",
          {
            text: "license removal guide for disabled Microsoft 365 users",
            href: "/blog/remove-license-from-disabled-user",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "If your licenses come through groups, a Microsoft Entra access review can limit a group review to members who have not signed in to the tenant for a set number of days. That option needs a Microsoft Entra ID Governance license and looks at sign-in, not product usage. See ",
          {
            text: "whether Entra access reviews fit Microsoft 365 license cleanup",
            href: "/blog/entra-access-reviews-license-cleanup",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "review-inactive-seats-in-licensemeter",
        text: "Review inactive seats in LicenseMeter",
      },
      {
        type: "p",
        text: [
          "LicenseMeter's read-only Microsoft 365 connector reads available sign-in activity, usage reports, and the tenant's report-privacy setting. The ",
          { strong: "Inactive seat" },
          " finding flags activity outside your workspace's configured inactivity window. Set the threshold to match your review policy and treat the results as candidates for review.",
        ],
      },
      {
        type: "p",
        text: [
          "Open ",
          { strong: "Settings > Detection capabilities" },
          " to see which signals are available, including identifiable usage reports and sign-in activity. License removal and tenant changes are separate administrative actions.",
        ],
      },
      {
        type: "p",
        text: [
          "For the read permissions behind a license review, see ",
          {
            text: "what LicenseAssignment.Read.All allows",
            href: "/blog/microsoft-graph-licenseassignment-read-all",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "Once you have a list of candidates, review ",
          {
            text: "how inactive licensed seats are detected and priced",
            href: "/waste/inactive-licensed-users",
          },
          ". If you manage several tenants, see ",
          {
            text: "how CIPP's inactive users report compares",
            href: "/compare/cipp",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "Sign-in activity does not show whether someone uses a Windows 365 Cloud PC. For those, see ",
          {
            text: "how to find and reclaim underused Windows 365 Cloud PCs",
            href: "/blog/find-underused-windows-365-cloud-pcs",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "faq",
        text: "Frequently asked questions",
      },
      {
        type: "list",
        items: [
          [
            {
              strong:
                "How do I find Microsoft 365 users with assigned licenses who have been inactive for 90 days?",
            },
            " ",
            "Read signInActivity for every licensed user with Microsoft Graph PowerShell and keep the accounts whose newest sign-in is older than 90 days. The script at the top of this guide does that, with Get-MgUser, the User.Read.All, AuditLog.Read.All and Directory.Read.All scopes, and a tenant with Entra ID P1 or P2. Add the workload last active dates from the Active users report before you decide, because a sign-in is not the only sign of use.",
          ],
          [
            {
              strong:
                "Get-MgUser last sign-in date for all licensed users, which property do I use and why is it empty?",
            },
            " ",
            "Use the signInActivity property and request it with -Property SignInActivity. For a reliable date, take the newest of lastSuccessfulSignInDateTime, lastSignInDateTime and lastNonInteractiveSignInDateTime, as the script does. It is empty when the property was not requested, the tenant has no Entra ID P1 or P2 license, the account never attempted a sign-in, or the last attempt was before April 2020. lastSuccessfulSignInDateTime is not backfilled before December 1, 2023.",
          ],
          [
            {
              strong:
                "How do I check if a user has a Microsoft 365 license but has never used it?",
            },
            " ",
            "Flag licensed accounts with no sign-in value that are older than your cutoff, which the script reports as NoSignInRecorded, then compare them with the last active dates per workload in the Microsoft 365 apps Active users report. An account with no sign-in and no workload activity is a strong candidate. A service account or a shared mailbox can look the same and still be in use, so confirm with the owner.",
          ],
          [
            {
              strong:
                "Why does the Microsoft 365 admin center show a user as active when they have not signed in for months?",
            },
            " ",
            "The Users > Active users page lists accounts. Microsoft describes it as the place to see who is licensed, unlicensed or a guest, so it does not measure activity. Activity comes from the usage reports and from sign-in data in Microsoft Entra. Sign-in data can lag by up to 24 hours, and the usage reports cover up to the last two days.",
          ],
          [
            {
              strong: "Does the script change anything in my tenant?",
            },
            " ",
            "No. It only reads users, sign-in activity and subscribed SKUs, and writes a CSV on your machine. Removing a license is a separate step with a write permission, covered in the guide to removing licenses from disabled users.",
          ],
        ],
      },
      {
        type: "h2",
        id: "no-script-licensemeter-free",
        text: "No script: the same check with the LicenseMeter Free plan",
      },
      {
        type: "p",
        text: [
          "If you would rather not write, schedule and maintain this script, the LicenseMeter Free plan runs the same check without one. Connect a Microsoft 365 tenant read-only with admin consent, and the nightly sync produces the ",
          {
            text: "Inactive seat",
            href: "/waste/inactive-licensed-users",
          },
          " finding, priced per seat per month, with PDF and CSV exports. It uses sign-in activity where your tenant has Entra ID P1 or P2 and the identifiable usage reports, and Settings > Detection capabilities shows which signals your tenant provides. You set the inactivity window in the workspace. For the wider question of where a script audit stops, see ",
          {
            text: "the guide to PowerShell license audits",
            href: "/blog/powershell-license-audit-enough",
          },
          ".",
          " Accounts with no usable activity at all appear under ",
          {
            text: "licensed but never active",
            href: "/waste/licensed-but-never-active",
          },
          ".",
        ],
      },
      {
        type: "p",
        text: [
          "Free has no time limit, needs no card and has no seat or tenant limit. You can connect as many tenants as you like, and the portfolio view across client tenants is included, so an MSP can compare client tenants side by side without a paid plan. Free comes without support. Pro and MSP add email support, a signed DPA and optional one-click ",
          {
            text: "Reclaim",
            href: "https://docs.licensemeter.com/findings/reclaim/",
          },
          ". See ",
          {
            text: "the plans",
            href: "/pricing",
          },
          " and ",
          {
            text: "how MSPs use the portfolio",
            href: "/msp",
          },
          ". To weigh LicenseMeter against other tools that find inactive licensed users, see ",
          {
            text: "Microsoft 365 license management tools, compared with prices",
            href: "/compare/best-microsoft-365-license-management-tools",
          },
          ".",
        ],
      },
    ],
  },
  {
    slug: "remove-license-from-disabled-user",
    title: "How to remove licenses from disabled Microsoft 365 users",
    description:
      "Find disabled Microsoft 365 accounts that still hold licenses with a read-only Graph PowerShell script, then remove direct and group-based licenses after a retention check.",
    seoTitle: "Remove licenses from disabled Microsoft 365 users",
    seoDescription:
      "Step by step: remove direct and group-based licenses from a disabled Microsoft 365 user in the admin center or PowerShell, after checking mailbox retention.",
    excerpt:
      "To find disabled Microsoft 365 accounts that still hold a license, filter users on accountEnabled eq false and assignedLicenses, as the read-only script below does. Then remove a direct license in Users > Active users or with Set-MgUserLicense. For a group-based license, change the group. Check holds and retention first.",
    publishedOn: "2026-11-25",
    updatedOn: "2026-12-22",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "Review disabled accounts that still hold licenses",
      body: "Find the accounts that still have paid assignments and track each one through your offboarding review.",
      primary: {
        label: "Review the finding",
        href: "/waste/disabled-accounts-still-licensed",
      },
      secondary: {
        label: "Read the remediation workflow",
        href: "https://docs.licensemeter.com/findings/workflow/",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "To find disabled Microsoft 365 accounts that still use a paid license, list the users whose ",
          {
            strong: "accountEnabled",
          },
          " is false and who have assigned licenses. The read-only script below does that with Microsoft Graph PowerShell and shows, for each license, whether it is assigned directly or through a group. A blocked account keeps consuming a seat until the license is removed, so each row is a candidate for the removal steps later in this guide.",
        ],
      },
      {
        type: "h2",
        id: "find-disabled-licensed-script",
        text: "Script: find disabled accounts that still hold licenses",
      },
      {
        type: "p",
        text: [
          "Connect with ",
          {
            strong: "User.Read.All",
          },
          " and ",
          {
            strong: "LicenseAssignment.Read.All",
          },
          ". Microsoft lists ",
          {
            strong: "LicenseAssignment.Read.All",
          },
          " as the least privileged permission to ",
          {
            text: "list subscribed SKUs",
            href: "https://learn.microsoft.com/en-us/graph/api/subscribedsku-list?view=graph-rest-1.0",
          },
          ". The script reads ",
          {
            strong: "licenseAssignmentStates",
          },
          ", which Microsoft documents as the property that shows ",
          {
            text: "whether a license is assigned directly or inherited from a group",
            href: "https://learn.microsoft.com/en-us/graph/api/resources/licenseassignmentstate?view=graph-rest-1.0",
          },
          ". If a user holds the same product directly and through a group, the output has one row for each.",
        ],
      },
      {
        type: "code",
        label:
          "Microsoft Graph PowerShell: disabled users that still hold a license",
        code: '# Read-only. Lists accounts with sign-in blocked that still hold a license.\nConnect-MgGraph -Scopes "User.Read.All","LicenseAssignment.Read.All" -NoWelcome\n\n$skuNames = @{}\nGet-MgSubscribedSku -All | ForEach-Object { $skuNames[$_.SkuId] = $_.SkuPartNumber }\n\n$disabled = Get-MgUser -All -PageSize 999 `\n  -Filter \'accountEnabled eq false and assignedLicenses/$count ne 0\' `\n  -ConsistencyLevel eventual -CountVariable disabledCount `\n  -Property Id,DisplayName,UserPrincipalName,UserType,OnPremisesSyncEnabled,LicenseAssignmentStates\n\n$rows = foreach ($u in $disabled) {\n  foreach ($s in $u.LicenseAssignmentStates) {\n    [pscustomobject]@{\n      UserPrincipalName = $u.UserPrincipalName\n      UserType          = $u.UserType\n      SyncedFromAD      = [bool]$u.OnPremisesSyncEnabled\n      License           = $skuNames[$s.SkuId]\n      Source            = if ($s.AssignedByGroup) { "Group $($s.AssignedByGroup)" } else { \'Direct\' }\n      State             = $s.State\n    }\n  }\n}\n\n$rows | Export-Csv .\\disabled-but-licensed.csv -NoTypeInformation\n"$disabledCount disabled accounts still hold at least one license."\n$rows | Group-Object License | Sort-Object Count -Descending | Select-Object Count, Name',
      },
      {
        type: "h2",
        id: "what-the-disabled-script-catches",
        text: "What the script catches and what it misses",
      },
      {
        type: "table",
        caption: "Coverage of the disabled-account script",
        head: ["Case", "What the script does", "What to do"],
        rows: [
          [
            ["Cloud account with sign-in blocked and a direct license"],
            ["Lists it with Source = Direct"],
            ["Remove it with Set-MgUserLicense after the retention check."],
          ],
          [
            ["License inherited from a group"],
            ["Lists it with the group id in Source"],
            [
              "Change the group assignment or the membership. Removing it from the user does not work.",
            ],
          ],
          [
            ["Same product assigned directly and through a group"],
            ["Two rows for the one product"],
            [
              "Clear the direct assignment. The group assignment stays until membership changes.",
            ],
          ],
          [
            ["Shared mailbox with a license"],
            [
              "Listed when its sign-in is blocked, which is the default for a new shared mailbox",
            ],
            [
              "A license can be legitimate for a large mailbox or one on hold. Check it in Exchange before removing anything.",
            ],
          ],
          [
            ["Account disabled on premises but not yet synced"],
            [
              "Not caught until the next directory sync. SyncedFromAD shows which rows are synced",
            ],
            [
              "Check sync status before you conclude that an account is enabled.",
            ],
          ],
          [
            ["Deleted users in the recycle bin"],
            ["Not returned. The users endpoint lists only existing users"],
            [
              "Check Deleted users in the Entra admin center. See ",
              {
                text: "how to reclaim licenses from deleted users",
                href: "/blog/reclaim-licenses-from-deleted-users",
              },
              ".",
            ],
          ],
          [
            ["Enabled accounts nobody uses"],
            ["Not covered"],
            ["Use the guide to finding inactive users."],
          ],
          [
            ["Mailbox holds and retention"],
            ["Not visible to this script"],
            ["Check holds in Microsoft Purview before you free a seat."],
          ],
          [
            ["Several tenants (MSP)"],
            ["Reads one tenant per run"],
            ["Run it per tenant with Connect-MgGraph -TenantId."],
          ],
        ],
      },
      {
        type: "p",
        text: [
          "For how a license on a shared mailbox is treated, see ",
          {
            text: "whether a shared mailbox needs a license",
            href: "/blog/shared-mailbox-license",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "remove-license-steps-overview",
        text: "Removing the license: admin center and PowerShell",
      },
      {
        type: "p",
        text: [
          "To remove a license from a disabled Microsoft 365 user, open Users > Active users, select the account, open Licenses and Apps, clear the product and select Save changes. For an inherited license, change the user's membership in the group that grants it. Check holds and retention before making either change.",
        ],
      },
      {
        type: "p",
        text: [
          "This guide starts after you have decided to remove a license. To find the accounts that hold licenses they no longer use, see ",
          {
            text: "how to find unused Microsoft 365 licenses",
            href: "/blog/find-unused-microsoft-365-licenses",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "check-before-removal",
        text: "Check holds and data before removing a license",
      },
      {
        type: "p",
        text: [
          "Confirm that sign-in was blocked intentionally. Record the user's current licenses and identify any services or downstream access that still depend on them.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "Holds and legal access." },
            " Check with the compliance owner before changing any hold. Microsoft's standard offboarding procedure calls for clearing holds before license removal. If the mailbox still needs to be preserved for eDiscovery, keep the required license while you arrange preservation. Microsoft's offboarding guide lists Exchange Online Plan 2 or Plan 1 with Exchange Online Archiving for applying the hold before deletion. See ",
            {
              text: "Microsoft's offboarding guidance on holds",
              href: "https://learn.microsoft.com/en-us/microsoft-365/admin/add-users/remove-former-employee-step-6?view=o365-worldwide",
            },
            ".",
          ],
          [
            { strong: "Exchange data and search." },
            " Removing the Exchange Online license from a regular mailbox without a hold disconnects it immediately. Reassign an Exchange Online license within 30 days to reconnect it. After 30 days, Exchange permanently deletes the disconnected mailbox. Microsoft documents separate discovery retention for content covered by retention labels. If you need to preserve mailbox data before deleting the user, review ",
            {
              text: "Microsoft's inactive mailbox guidance",
              href: "https://learn.microsoft.com/en-us/purview/create-and-manage-inactive-mailboxes",
            },
            " while the mailbox is still licensed.",
          ],
          [
            { strong: "OneDrive files." },
            " Before removing the license, identify and preserve the OneDrive files your organization still needs, even if you plan to keep the user account. Check retention requirements and who needs continued access. See ",
            {
              text: "Microsoft's guidance on unlicensed OneDrive accounts",
              href: "https://learn.microsoft.com/en-us/sharepoint/unlicensed-onedrive-accounts",
            },
            ".",
          ],
          [
            { strong: "Shared mailbox conversion." },
            " If a leaver's mailbox should become shared, review ",
            {
              text: "the licensing checks for converting to a shared mailbox",
              href: "/blog/shared-mailbox-license#convert-a-user-mailbox",
            },
            " before removing its license.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          {
            text: "Microsoft's license unassignment guide covers the effects on user data",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/assign-licenses-to-users?view=o365-worldwide",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "check-assignment-source",
        text: "Check whether the license is direct or group-based",
      },
      {
        type: "p",
        text: [
          "For a group assignment, the product's license list shows the group name. In the Microsoft 365 admin center, open ",
          { strong: "Teams & groups > Active teams & groups" },
          " to check the group's members.",
        ],
      },
      {
        type: "p",
        text: [
          "In Microsoft Graph, select the user's ",
          { strong: "licenseAssignmentStates" },
          " and check ",
          { strong: "assignedByGroup" },
          " for each assignment of the product. A null value means the license is assigned directly. A group ID identifies the group that grants it. The assignedLicenses field lists both kinds of assignment together. See ",
          {
            text: "Microsoft's group licensing PowerShell examples",
            href: "https://learn.microsoft.com/en-us/entra/identity/users/licensing-powershell-graph-examples",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "remove-in-admin-center",
        text: "Remove direct licenses in the Microsoft 365 admin center",
      },
      {
        type: "p",
        text: [
          "Open ",
          { strong: "Users > Active users" },
          " with an appropriate role, such as License Administrator or User Administrator.",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "One user." },
            " Select the user's row and open ",
            { strong: "Licenses and Apps" },
            ". Expand ",
            { strong: "Licenses" },
            ", clear the products you intend to remove, and select ",
            { strong: "Save changes" },
            ".",
          ],
          [
            { strong: "Multiple users." },
            " Select the circles beside the reviewed accounts and choose ",
            { strong: "Manage product licenses" },
            ". Use ",
            { strong: "Unassign all" },
            " only when you intend to remove every license from those accounts. Follow the group steps below for inherited assignments. Select ",
            { strong: "Save changes" },
            ", then ",
            { strong: "Done" },
            ".",
          ],
        ],
      },
      {
        type: "h2",
        id: "remove-with-powershell",
        text: "Remove a direct license with PowerShell",
      },
      {
        type: "p",
        text: [
          "Connect to your tenant with Microsoft Graph PowerShell using the ",
          {
            strong: "LicenseAssignment.ReadWrite.All",
          },
          " delegated scope and a role that can assign licenses, such as License Administrator. Microsoft's ",
          {
            text: "assignLicense reference",
            href: "https://learn.microsoft.com/en-us/graph/api/user-assignlicense?view=graph-rest-1.0",
          },
          " lists that scope as the least privileged one for the v1.0 API. ",
          {
            text: "Set-MgUserLicense",
            href: "https://learn.microsoft.com/en-us/powershell/module/microsoft.graph.users.actions/set-mguserlicense?view=graph-powershell-1.0",
          },
          " in the Microsoft.Graph.Users.Actions module calls it. Pass the reviewed account and the SKU ID of the license you intend to remove, and an empty ",
          {
            strong: "-AddLicenses",
          },
          " value.",
        ],
      },
      {
        type: "note",
        title: "Destructive command. Test on one account first.",
        text: [
          "Replace the placeholders with a single approved account and its target SKU ID, then verify the result before repeating the operation. The command removes direct assignments only.",
        ],
      },
      {
        type: "code",
        label: "Microsoft Graph PowerShell: remove one direct license (v1.0)",
        code: 'Connect-MgGraph -Scopes "LicenseAssignment.ReadWrite.All" -NoWelcome\nSet-MgUserLicense -UserId "<UserPrincipalName>" -RemoveLicenses @("<SkuId>") -AddLicenses @{}',
      },
      {
        type: "h2",
        id: "remove-group-based-license",
        text: "Remove a group-based license at its source",
      },
      {
        type: "list",
        items: [
          [
            { strong: "Remove the assignment for one user." },
            " Review the group's other products and access first. For an assigned-membership group, remove the user from the group. For a dynamic group, review the ",
            {
              text: "membership rule and the attributes it evaluates",
              href: "https://learn.microsoft.com/en-us/entra/identity/users/groups-dynamic-membership",
            },
            " before making a change. Dynamic members are managed by the rule.",
          ],
          [
            { strong: "Remove the assignment for the whole group." },
            " Go to ",
            { strong: "Billing > Licenses" },
            ", select the product, and find the group's row. Open the three-dot menu and select ",
            { strong: "Unassign" },
            ". Confirm the unassignment. Use this option only if the group should stop granting that product to its members. See ",
            {
              text: "Microsoft's group license instructions",
              href: "https://learn.microsoft.com/en-us/microsoft-365/admin/manage/manage-group-licenses?view=o365-worldwide",
            },
            ".",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "If the removal fails with a DependencyViolation error, another assigned product still depends on the license. See ",
          {
            text: "how to fix a DependencyViolation error when removing a license",
            href: "/blog/fix-dependencyviolation-license-removal",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "reduce-subscription-quantity",
        text: "Reduce the subscription quantity if you no longer need the seat",
      },
      {
        type: "p",
        text: [
          "Removing the user's last assignment of the product frees a seat for reassignment. Reducing what you pay requires a separate subscription quantity change. For subscriptions you manage directly in the admin center, go to ",
          { strong: "Billing > Your products" },
          ", select the subscription and choose ",
          { strong: "Remove licenses" },
          ". Specify when the change can take effect and the new total quantity, then select ",
          { strong: "Save" },
          ". Check ",
          {
            text: "Microsoft's billing guidance",
            href: "https://learn.microsoft.com/en-us/microsoft-365/commerce/licenses/buy-licenses?view=o365-worldwide",
          },
          " for restrictions and when the change will appear on your invoice. For a subscription bought through a Cloud Solution Provider, work with that provider.",
        ],
      },
      {
        type: "h2",
        id: "verify-removal",
        text: "Confirm the license is gone",
      },
      {
        type: "p",
        text: [
          "After the change has processed, reopen the user's ",
          { strong: "Licenses and Apps" },
          " pane and confirm the target product is gone. If it still appears, check for another group assignment or a remaining direct assignment. If you reduced the subscription quantity, verify the new total in ",
          { strong: "Billing > Your products" },
          " when the change takes effect.",
        ],
      },
      {
        type: "h2",
        id: "track-remediation",
        text: "Track and verify the change in LicenseMeter",
      },
      {
        type: "p",
        text: [
          "The ",
          { strong: "Disabled account still licensed" },
          " finding flags a disabled directory account with a paid assignment. An Admin can set the remediation status, assignee, due date, external ticket URL, and notes. The status options are Not planned, Planned, Remediation requested, and In progress.",
        ],
      },
      {
        type: "p",
        text: [
          "LicenseMeter's Microsoft 365 connector is read-only and does not remove licenses. After you make the change in Microsoft 365, run another sync. LicenseMeter resolves the finding when the condition is gone. See ",
          {
            text: "the detection rules",
            href: "https://docs.licensemeter.com/findings/rules/",
          },
          " for what the finding checks.",
        ],
      },
      {
        type: "h2",
        id: "faq",
        text: "Frequently asked questions",
      },
      {
        type: "list",
        items: [
          [
            {
              strong:
                "How can I find disabled Microsoft 365 accounts that are still consuming paid licenses?",
            },
            " ",
            "Run Get-MgUser with the filter accountEnabled eq false and assignedLicenses/$count ne 0, using ConsistencyLevel eventual. The script at the top of this guide lists each license on every blocked account and whether it is direct or group-based. A new shared mailbox has sign-in blocked by default, so a licensed one can appear in the list too.",
          ],
          [
            {
              strong:
                "How do I remove a license from a disabled or offboarded user in Microsoft 365 with PowerShell?",
            },
            " ",
            "Connect with the LicenseAssignment.ReadWrite.All scope and run Set-MgUserLicense -UserId UPN -RemoveLicenses @('SKU-ID') -AddLicenses @{}, with the account's user principal name and the SKU ID of the license. The cmdlet comes from the Microsoft.Graph.Users.Actions module and calls the v1.0 assignLicense API. It removes only direct assignments, so a license inherited from a group has to be removed at the group. Test on one account first and check mailbox retention before you run it.",
          ],
          [
            {
              strong:
                "Do I have to delete the account to stop paying for the license?",
            },
            " You can keep the disabled account. Unassign the license, then reduce the subscription quantity if you want to stop paying for the seat. See ",
            {
              text: "how to reduce the subscription quantity",
              href: "/blog/remove-license-from-disabled-user#reduce-subscription-quantity",
            },
            ".",
          ],
          [
            {
              strong: "How long is data kept after I remove the license?",
            },
            " For a regular Exchange Online mailbox without a hold, you have 30 days to reassign the license and reconnect the mailbox. OneDrive has its own lifecycle. Under Microsoft's standard commercial policy, an unlicensed OneDrive goes into read-only mode on day 60 and is archived on day 93 when the user account is kept. Unpaid storage can be subject to deletion after 365 cumulative unpaid days. SharePoint site documents follow their ",
            {
              text: "applicable SharePoint retention settings",
              href: "https://learn.microsoft.com/en-us/purview/retention-policies-sharepoint",
            },
            ".",
          ],
          [
            { strong: "What if the license comes from a group?" },
            " Review the user's membership in every group that grants the product. If the user also has a direct assignment, clear that assignment as well to free the seat. See ",
            {
              text: "how to remove a group-based license at its source",
              href: "/blog/remove-license-from-disabled-user#remove-group-based-license",
            },
            ".",
          ],
          [
            { strong: "Does LicenseMeter remove licenses?" },
            " The Microsoft 365 connector is read-only. On Pro and MSP, a workspace Owner can connect ",
            {
              text: "Reclaim",
              href: "https://docs.licensemeter.com/findings/reclaim/",
            },
            ", a separate opt-in app. It removes eligible direct assignments after approval. Undo is available for 14 days while Reclaim stays connected and requires a free seat. Group-based licenses are shown as not reclaimable, including products that the user also has directly.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "To extend your offboarding review, ",
          {
            text: "find every disabled account that still holds a license",
            href: "/waste/disabled-accounts-still-licensed",
          },
          ". For recurring checks, compare ",
          {
            text: "Microsoft 365 license management tools",
            href: "/compare/best-microsoft-365-license-management-tools",
          },
          ".",
        ],
      },
      {
        type: "h2",
        id: "no-script-licensemeter-free",
        text: "No script: the same check with the LicenseMeter Free plan",
      },
      {
        type: "p",
        text: [
          "If you would rather not write, schedule and maintain this script, the LicenseMeter Free plan runs the same check without one. Connect a Microsoft 365 tenant read-only with admin consent, and the nightly sync produces the ",
          {
            text: "Disabled account still licensed",
            href: "/waste/disabled-accounts-still-licensed",
          },
          " finding, priced per seat per month, with PDF and CSV exports. You review the accounts in the finding and remove the licenses with the steps above. On Pro and MSP, Reclaim can do it after approval, for direct assignments only.",
        ],
      },
      {
        type: "p",
        text: [
          "Free has no time limit, needs no card and has no seat or tenant limit. You can connect as many tenants as you like, and the portfolio view across client tenants is included, so an MSP can compare client tenants side by side without a paid plan. Free comes without support. Pro and MSP add email support, a signed DPA and optional one-click ",
          {
            text: "Reclaim",
            href: "https://docs.licensemeter.com/findings/reclaim/",
          },
          ". See ",
          {
            text: "the plans",
            href: "/pricing",
          },
          " and ",
          {
            text: "how MSPs use the portfolio",
            href: "/msp",
          },
          ".",
        ],
      },
    ],
  },
  {
    slug: "shared-mailbox-license",
    title: "Does a Microsoft 365 shared mailbox need a license?",
    seoTitle:
      "Shared mailbox license: find licensed shared mailboxes (PowerShell)",
    seoDescription:
      "A shared mailbox needs no license up to 50 GB. A read-only Graph and Exchange Online PowerShell script lists the ones that hold a paid license anyway.",
    description:
      "A shared mailbox needs no license up to 50 GB. Find the ones holding a paid license with a read-only Graph and Exchange Online PowerShell script, and check holds and archive first.",
    excerpt:
      "A Microsoft 365 shared mailbox can store up to 50 GB without a license. It needs a license for storage over 50 GB, archive expansion, litigation hold or in-place hold, and some advanced features might also require one. The script below lists the shared mailboxes that hold a paid license anyway.",
    publishedOn: "2026-11-24",
    updatedOn: "2026-12-22",
    author: {
      name: "Ugur Koc",
      role: "Maintainer, Microsoft MVP for Intune",
      url: "https://ugurkoc.de",
    },
    tag: "Guide",
    cta: {
      title: "Review disabled accounts that still hold licenses",
      body: "Use the finding to identify accounts for review, then check in Exchange whether the mailbox still needs its license.",
      primary: {
        label: "Review the finding",
        href: "/waste/disabled-accounts-still-licensed",
      },
      secondary: {
        label: "Read the detection rules",
        href: "https://docs.licensemeter.com/findings/rules/",
      },
    },
    body: [
      {
        type: "p",
        text: [
          "No. A Microsoft 365 shared mailbox can store up to 50 GB without a license, and the people who use it need only their own licensed Exchange Online mailbox. To find shared mailboxes that hold a paid license anyway, list the shared mailboxes in Exchange Online, match them to licensed accounts in Microsoft Graph, and check size, holds and archive before you remove anything. The script below does that read-only and writes a CSV.",
        ],
      },
      {
        type: "h2",
        id: "graph-powershell-script",
        text: "Script: find licensed shared mailboxes with Graph and Exchange Online PowerShell",
      },
      {
        type: "p",
        text: [
          "The licenses come from Microsoft Graph and the mailbox type comes from Exchange Online, so the script combines two modules. Install them once with ",
          { strong: "Install-Module Microsoft.Graph -Scope CurrentUser" },
          " and ",
          {
            strong:
              "Install-Module ExchangeOnlineManagement -Scope CurrentUser",
          },
          ". The Graph scopes are ",
          { strong: "User.Read.All" },
          " for the licensed accounts and ",
          { strong: "LicenseAssignment.Read.All" },
          " for the SKU names. The shared mailbox list comes from ",
          {
            text: "Get-EXOMailbox",
            href: "https://learn.microsoft.com/en-us/powershell/module/exchangepowershell/get-exomailbox",
          },
          " with ",
          { strong: "-RecipientTypeDetails SharedMailbox" },
          ", and the size from ",
          {
            text: "Get-EXOMailboxStatistics",
            href: "https://learn.microsoft.com/en-us/powershell/module/exchangepowershell/get-exomailboxstatistics",
          },
          ". Sign in with an account that can read both halves. Microsoft maps the Global Reader role to the View-Only Organization Management role group in Exchange Online, and lists Global Reader and Directory Readers as supported roles for the SKU call, so Global Reader covers both. An Exchange Administrator maps to Organization Management but also needs Directory Readers for the Graph calls.",
        ],
      },
      {
        type: "code",
        label:
          "Microsoft Graph and Exchange Online PowerShell: licensed shared mailboxes",
        code: "# Read-only. Graph reads the users and SKUs, Exchange Online reads the shared mailboxes.\n# Needs Global Reader, or Exchange and license read roles, on the account you sign in with.\nConnect-MgGraph -Scopes \"User.Read.All\",\"LicenseAssignment.Read.All\" -NoWelcome\nConnect-ExchangeOnline -ShowBanner:$false\n\n$skuNames = @{}\nGet-MgSubscribedSku -All | ForEach-Object { $skuNames[\"$($_.SkuId)\"] = $_.SkuPartNumber }\n\n# Every licensed account, keyed by object id (the Exchange ExternalDirectoryObjectId)\n$licensed = @{}\nGet-MgUser -All -PageSize 999 -Filter 'assignedLicenses/$count ne 0' -ConsistencyLevel eventual -CountVariable licensedCount `\n  -Property Id,AccountEnabled,AssignedLicenses,LicenseAssignmentStates |\n  ForEach-Object { $licensed[$_.Id] = $_ }\n\nfunction Get-Bytes($size) { if (\"$size\" -match '\\(([\\d,]+) bytes\\)') { [int64]($Matches[1] -replace ',', '') } }\n\n$shared = @(Get-EXOMailbox -RecipientTypeDetails SharedMailbox -ResultSize Unlimited -PropertySets Minimum,Hold,Archive)\n\n$report = foreach ($m in $shared) {\n  $user = $licensed[[string]$m.ExternalDirectoryObjectId]\n  if ($user) {\n    $stats = Get-EXOMailboxStatistics -UserPrincipalName $m.UserPrincipalName -ErrorAction SilentlyContinue\n    $items = Get-Bytes $stats.TotalItemSize\n    $deleted = Get-Bytes $stats.TotalDeletedItemSize\n    $sizeGb = if ($null -ne $items -and $null -ne $deleted) { [math]::Round(($items + $deleted) / 1GB, 1) }\n\n    $keep = @()\n    if ($null -eq $sizeGb)                         { $keep += 'size unknown' }\n    elseif ($sizeGb -ge 45)                        { $keep += 'near the 50 GB limit' }\n    if ($m.LitigationHoldEnabled)                  { $keep += 'litigation hold' }\n    # A value that starts with -mbx means the mailbox is excluded from a policy, not held by it\n    if (@($m.InPlaceHolds | Where-Object { $_ -and $_ -notlike '-mbx*' }).Count -gt 0) { $keep += 'in-place, eDiscovery or retention hold' }\n    if ($m.ComplianceTagHoldApplied)               { $keep += 'retention label hold' }\n    if ($m.DelayHoldApplied)                       { $keep += 'delay hold' }\n    if ($m.ArchiveStatus -eq 'Active' -or $m.AutoExpandingArchiveEnabled) { $keep += 'archive' }\n\n    [pscustomobject]@{\n      Mailbox       = $m.PrimarySmtpAddress\n      Licenses      = ($user.AssignedLicenses | ForEach-Object { $skuNames[\"$($_.SkuId)\"] }) -join '; '\n      ViaGroup      = [bool]($user.LicenseAssignmentStates | Where-Object { $_.AssignedByGroup })\n      SizeGB        = $sizeGb\n      SignInBlocked = -not $user.AccountEnabled\n      Verdict       = if ($keep) { 'Keep for now: ' + ($keep -join ', ') } else { 'Review: no mailbox-level hold, no archive, under 45 GB' }\n    }\n  }\n}\n\nif ($report) { $report | Sort-Object Verdict, Mailbox | Export-Csv .\\licensed-shared-mailboxes.csv -NoTypeInformation }\n\"$(@($report).Count) of $($shared.Count) shared mailboxes hold a license.\"",
      },
      {
        type: "p",
        text: [
          "The script matches each shared mailbox to a licensed account by object id, which Exchange returns as ",
          { strong: "ExternalDirectoryObjectId" },
          ". Unlicensed shared mailboxes are skipped, because they are the intended setup. For a licensed one it reads the size, adds deleted items to stay on the safe side, and checks the archive state and the hold properties that point to the reasons Microsoft names to keep a license: ",
          { strong: "LitigationHoldEnabled" },
          ", ",
          { strong: "InPlaceHolds" },
          ", ",
          { strong: "ComplianceTagHoldApplied" },
          " and ",
          { strong: "DelayHoldApplied" },
          ". InPlaceHolds values that start with -mbx mean the mailbox is excluded from a policy, so the script ignores them. If the size cannot be read, it says so instead of guessing. It marks a mailbox ",
          { strong: "Review" },
          " only when none of these applies and the size is under 45 GB, which leaves a margin below the 50 GB limit. ",
          { strong: "ViaGroup" },
          " is true when at least one license comes from a group, which you must change at the group. ",
          { strong: "SignInBlocked" },
          " is false when the account can still sign in, which Microsoft says it should not.",
        ],
      },
      {
        type: "h2",
        id: "what-the-script-catches",
        text: "What the script catches and what it misses",
      },
      {
        type: "table",
        caption: "Coverage of the shared mailbox script",
        head: ["Case", "What the script does", "What to do"],
        rows: [
          [
            [
              "Licensed shared mailbox with no hold, no archive and under 45 GB",
            ],
            ["Marks it Review"],
            [
              "Confirm that no advanced feature or organization-wide policy needs the license, then remove it and keep the account.",
            ],
          ],
          [
            ["Mailbox at 45 GB or more"],
            ["Marks it Keep for now: near the 50 GB limit"],
            [
              "Above 50 GB the mailbox needs Exchange Online Plan 2, which raises the limit to 100 GB. Otherwise reduce the data first.",
            ],
          ],
          [
            ["Litigation hold or in-place hold"],
            ["Marks it Keep for now"],
            [
              "Microsoft says a hold needs Exchange Online Plan 2, or Plan 1 with the Exchange Online Archiving add-on.",
            ],
          ],
          [
            ["Archive mailbox or auto-expanding archive"],
            ["Marks it Keep for now: archive"],
            [
              "Microsoft says archive growth needs the same two license options.",
            ],
          ],
          [
            [
              "Advanced features (Defender for Office 365, eDiscovery (Premium), retention policies)",
            ],
            ["Not caught beyond the hold flags"],
            [
              "Microsoft says these might require licenses. Check Purview and Defender before you remove one.",
            ],
          ],
          [
            ["Organization-wide retention policies"],
            ["Not caught. InPlaceHolds can be empty while one still applies"],
            [
              "Run Get-OrganizationConfig | FL InPlaceHolds and check the retention policies in Microsoft Purview, as Microsoft advises.",
            ],
          ],
          [
            ["Mailbox statistics that cannot be read"],
            ["Marks it Keep for now: size unknown"],
            ["Check the size in the Exchange admin center."],
          ],
          [
            ["License assigned through a group"],
            [
              "Shows ViaGroup as True when at least one license comes from a group",
            ],
            [
              "Change the group membership or the group license. You cannot remove an inherited license on the user.",
            ],
          ],
          [
            ["Shared mailbox account that can still sign in"],
            ["Shows SignInBlocked as False"],
            [
              "Block sign-in and keep it blocked. Microsoft says a shared mailbox is not meant for direct sign-in.",
            ],
          ],
          [
            [
              "Room and equipment mailboxes, user mailboxes used as a shared inbox",
            ],
            ["Not listed. The script reads only SharedMailbox"],
            [
              "Review them separately, or convert a user mailbox to a shared mailbox first.",
            ],
          ],
          [
            ["Licensed disabled account that is not in the list"],
            ["Not caught if Exchange does not return it as a shared mailbox"],
            ["Use the guide on disabled accounts that still hold licenses."],
          ],
          [
            ["Several tenants (MSP)"],
            ["Reads one tenant per run"],
            ["Run it once per tenant, or use a portfolio view."],
          ],
        ],
      },
      {
        type: "h2",
        id: "when-a-license-is-required",
        text: "When does a shared mailbox need a license?",
      },
      {
        type: "list",
        items: [
          [
            { strong: "More than 50 GB." },
            " Exchange Online Plan 2 raises the mailbox limit to 100 GB.",
          ],
          [
            { strong: "Archive growth or auto-expanding archiving." },
            " Use Exchange Online Plan 2 or Exchange Online Plan 1 with the Exchange Online Archiving add-on.",
          ],
          [
            { strong: "Litigation Hold or In-Place Hold." },
            " Use Exchange Online Plan 2 or Exchange Online Plan 1 with the Exchange Online Archiving add-on.",
          ],
          [
            { strong: "Advanced features." },
            " Microsoft Defender for Office 365, Microsoft Purview eDiscovery (Premium), and retention policies might require licenses.",
          ],
        ],
      },
      {
        type: "p",
        text: [
          "See ",
          {
            text: "Microsoft’s shared mailbox licensing guidance",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/email/about-shared-mailboxes?view=o365-worldwide#licensing-and-mailbox-storage-limits",
          },
          " for details.",
        ],
      },
      {
        type: "h2",
        id: "before-removing-a-license",
        text: "What to check before removing a license",
      },
      {
        type: "list",
        items: [
          [
            { strong: "Mailbox size." },
            " Check the size in Exchange and confirm the mailbox is below 50 GB. At the storage limit, the mailbox stops sending. It eventually stops receiving too, and senders get a non-delivery report.",
          ],
          [
            { strong: "Holds and archive." },
            " Check for Litigation Hold, In-Place Hold, and archive settings in Exchange. Confirm whether archive expansion or any retention or other advanced feature still requires the license.",
          ],
          [
            { strong: "Account sign-in." },
            " Verify that sign-in is blocked for the shared mailbox account and keep it blocked.",
          ],
          [
            { strong: "The associated account." },
            " Keep the user account when you remove its license. The shared mailbox depends on that account as its anchor.",
          ],
        ],
      },
      {
        type: "h2",
        id: "convert-a-user-mailbox",
        text: "Convert a user mailbox before removing its license",
      },
      {
        type: "p",
        text: [
          "The user mailbox must have a license assigned when you convert it to a shared mailbox. If you already removed the license, reassign it before converting. After conversion, you can remove the license if the mailbox is below 50 GB and none of the licensing requirements above apply. Follow ",
          {
            text: "Microsoft’s mailbox conversion steps",
            href: "https://learn.microsoft.com/en-us/microsoft-365/admin/email/convert-user-mailbox-to-shared-mailbox?view=o365-worldwide",
          },
          " to make the change.",
        ],
      },
      {
        type: "h2",
        id: "member-licenses",
        text: "Do people who use the shared mailbox need their own licenses?",
      },
      {
        type: "p",
        text: [
          "Yes. Each member needs their own licensed Exchange Online mailbox. Member access does not require an additional license for the shared mailbox itself.",
        ],
      },
      { type: "h2", id: "faq", text: "Frequently asked questions" },
      {
        type: "list",
        items: [
          [
            {
              strong:
                "Do shared mailboxes need a Microsoft 365 license, and how do I find ones that are paying for one?",
            },
            " A shared mailbox needs no license while it stays under 50 GB and has no litigation hold, in-place hold or expanded archive. To find the ones that hold a license anyway, run the script at the top of this guide: it lists the shared mailboxes with Get-EXOMailbox, matches them to licensed accounts with Get-MgUser, and marks each as Review or Keep for now.",
          ],
          [
            { strong: "How much can a shared mailbox hold without a license?" },
            " Up to 50 GB, except that unlicensed shared mailboxes created before July 2018 have 100 GB. Exchange Online Plan 2 raises the limit to 100 GB. When the limit is reached, the mailbox can still receive mail for some time but cannot send, and later senders get a non-delivery receipt.",
          ],
          [
            {
              strong: "Do the people who use a shared mailbox need a license?",
            },
            " Yes, each user needs their own licensed Exchange Online mailbox. The shared mailbox does not need a separate license for member access.",
          ],
          [
            { strong: "Can I remove the license from a shared mailbox?" },
            " Yes, when the mailbox is below 50 GB and nothing requires the license: no hold, no archive expansion and no advanced feature. Keep the user account and keep its sign-in blocked, because the shared mailbox depends on that account.",
          ],
          [
            { strong: "Why is a shared mailbox licensed in my tenant?" },
            " A common reason is that it started as a user mailbox. Converting a user mailbox to a shared mailbox leaves the license in place, and the license has to be removed in a separate step. Some are licensed on purpose for a hold or a larger size.",
          ],
          [
            { strong: "Does the script change anything in my tenant?" },
            " No. It reads users, SKUs, shared mailboxes and mailbox statistics, and writes a CSV on your machine. Removing a license is a separate step with a write permission.",
          ],
        ],
      },
      {
        type: "h2",
        id: "no-script-licensemeter-free",
        text: "No script: the same check with the LicenseMeter Free plan",
      },
      {
        type: "p",
        text: [
          "If you would rather not write, schedule and maintain this script, the LicenseMeter Free plan covers the licensing half of it. Connect a Microsoft 365 tenant read-only with admin consent. LicenseMeter's ",
          { strong: "Disabled account still licensed" },
          " finding lists disabled directory accounts that keep a paid license, and a shared mailbox account with blocked sign-in appears there when it still holds one. Accounts you have confirmed as intentional, such as a shared mailbox you license on purpose, can be kept out of per-user findings with ",
          { strong: "Excluded accounts" },
          " in Settings.",
          " LicenseMeter reads directory and license data, not mailbox content or mailbox type, so size, holds and archive stay a check in Exchange, which the script above automates.",
        ],
      },
      {
        type: "p",
        text: [
          "Free has no time limit, needs no card and has no seat or tenant limit. You can connect as many tenants as you like, and the portfolio view across client tenants is included, so an MSP can compare client tenants side by side without a paid plan. Free comes without support. Pro and MSP add email support, a signed DPA and optional one-click ",
          {
            text: "Reclaim",
            href: "https://docs.licensemeter.com/findings/reclaim/",
          },
          ". See ",
          { text: "the plans", href: "/pricing" },
          " and ",
          { text: "how MSPs use the portfolio", href: "/msp" },
          ".",
        ],
      },
      { type: "h2", id: "sources", text: "Sources" },
      {
        type: "p",
        text: [
          "All Microsoft pages were read on 2026-12-22. Microsoft can change them, so check the current version before you rely on a detail.",
        ],
      },
      {
        type: "list",
        items: [
          [
            {
              text: "About shared mailboxes in Microsoft 365",
              href: "https://learn.microsoft.com/en-us/microsoft-365/admin/email/about-shared-mailboxes?view=o365-worldwide",
            },
            ": the 50 GB limit, the license scenarios, member licensing and blocked sign-in.",
          ],
          [
            {
              text: "Get-EXOMailbox",
              href: "https://learn.microsoft.com/en-us/powershell/module/exchangepowershell/get-exomailbox",
            },
            " and ",
            {
              text: "Get-EXOMailboxStatistics",
              href: "https://learn.microsoft.com/en-us/powershell/module/exchangepowershell/get-exomailboxstatistics",
            },
            ": the parameters, RecipientTypeDetails values and the output used by the script.",
          ],
          [
            {
              text: "Property sets in Exchange Online PowerShell module cmdlets",
              href: "https://learn.microsoft.com/en-us/powershell/exchange/cmdlet-property-sets",
            },
            ": the Minimum, Hold and Archive property sets, including ExternalDirectoryObjectId, LitigationHoldEnabled, InPlaceHolds and ArchiveStatus.",
          ],
          [
            {
              text: "Permissions in Exchange Online",
              href: "https://learn.microsoft.com/en-us/exchange/permissions-exo/permissions-exo",
            },
            ": how the Global Reader and Exchange Administrator roles map to Exchange role groups.",
          ],
          [
            {
              text: "List users",
              href: "https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-1.0",
            },
            " and ",
            {
              text: "user resource type",
              href: "https://learn.microsoft.com/en-us/graph/api/resources/user?view=graph-rest-1.0",
            },
            ": User.Read.All, the assignedLicenses filter and licenseAssignmentStates.",
          ],
          [
            {
              text: "LicenseMeter detection rules",
              href: "https://docs.licensemeter.com/findings/rules/",
            },
            " and ",
            { text: "pricing", href: "/pricing" },
            ": product behavior and plan availability, read on 2026-12-22.",
          ],
        ],
      },
    ],
  },
  {
    slug: "software-metering",
    title: "Introducing Software Metering: see which Windows apps get started",
    description:
      "LicenseMeter Software Metering shows how many devices have each Intune-deployed Windows app installed and how many started it. Included in Pro and MSP.",
    excerpt:
      "Microsoft 365 tells you who signs in. It does not tell you whether the Visio, Acrobat Pro or AutoCAD on a laptop actually gets opened. Software Metering does, from the day you roll it out.",
    publishedOn: "2026-10-27",
    author: UGUR,
    tag: "Product",
    cta: {
      title: "Try Software Metering on your own devices.",
      body: `Software Metering is included in Pro and MSP. Both plans start with a ${TRIAL_DAYS}-day trial.`,
      primary: { label: "See Pro and MSP", href: "/pricing#software-metering" },
      secondary: { label: "Read the setup guide", href: METERING_DOCS },
    },
    body: [
      {
        type: "p",
        text: [
          "LicenseMeter started with Microsoft 365: disabled accounts that still hold licenses, seats nobody signs in to, Copilot licenses that sit idle. Those signals come from Entra ID and the Microsoft 365 usage reports. Desktop software is different. A Visio or AutoCAD license is assigned to a device or a person, the app is installed by Intune, and from then on nothing in the admin center tells you whether anyone ever opens it.",
        ],
      },
      {
        type: "p",
        text: [
          "Those are often the most expensive seats in the estate, and the renewal question is always the same: who actually uses it? Today we are announcing Software Metering, our answer for Windows apps you deploy through Intune. It is included in the ",
          { text: "Pro and MSP plans", href: "/pricing#software-metering" },
          ".",
        ],
      },
      { type: "h2", id: "what-it-shows", text: "What it shows" },
      {
        type: "p",
        text: [
          "For every Windows app assigned in your Intune (Win32, Microsoft Store, WinGet and line-of-business apps, and Microsoft 365 Apps, with Visio and Project listed on their own), Software Metering shows how many devices have it installed, how many of those started it in the observation period, and how many starts happened in the last 24 hours. The observation period is 30, 60 or 90 days, with 60 as the default.",
        ],
      },
      { type: "meteringSample" },
      {
        type: "p",
        text: [
          "The feature has three pages in the workspace sidebar. The Dashboard holds the charts. Apps lets you search every app, open it to see its devices, and change its settings in the same place. Setup walks you through the connection in three steps. The report exports to CSV.",
        ],
      },
      { type: "h2", id: "how-it-works", text: "How it works" },
      {
        type: "p",
        text: [
          "Install status comes from Intune. Starts come from a small detection script that LicenseMeter generates for your workspace and that runs as an Intune Remediation. Setup takes you through it:",
        ],
      },
      {
        type: "steps",
        items: [
          {
            title: "Connect Software Metering",
            body: [
              "Software Metering uses its own Microsoft Entra application with its own consent. Your existing Microsoft 365 connection keeps its read-only permissions, and people who never enable metering are never asked for Intune access.",
            ],
          },
          {
            title: "Turn on process auditing",
            body: [
              "Enable Audit Process Creation (Success) through the Intune settings catalog or Group Policy. The collector reads process start events from the local Security log. Command-line auditing is not needed.",
            ],
          },
          {
            title: "Create the collector in Intune",
            body: [
              "Select Create in Intune and LicenseMeter creates the Remediations package with the right settings: detection script only, running as SYSTEM in 64-bit PowerShell. Assign it to a pilot group first, or to all devices hourly. If you prefer to review and deploy it yourself, download the script instead.",
            ],
          },
          {
            title: "Read the report",
            body: [
              "LicenseMeter finds the package that runs the collector on its own and reads the results from Intune whenever you open the report. The Dashboard shows its charts from the first report and fills them in as devices report, with the most recent app starts listed alongside.",
            ],
          },
        ],
      },
      {
        type: "p",
        text: [
          "The collector watches program file names, such as acad.exe for AutoCAD. Intune rarely records which program an app starts, so LicenseMeter takes it from a program file an Admin entered, then from the app's Intune detection rule, then from a built-in list of common licensed software. Apps it cannot resolve show Needs a program file, and adding one takes a few seconds on the Apps page. When LicenseMeter can write to Intune, saving updates the collector right away.",
        ],
      },
      {
        type: "h2",
        id: "data-protection",
        text: "Built for European data protection",
      },
      {
        type: "p",
        text: [
          "Measuring software use on employee devices is a sensitive thing to do, especially in Germany and the rest of the EU. We designed Software Metering around that from the first line:",
        ],
      },
      {
        type: "list",
        items: [
          [
            { strong: "No user names." },
            " The collector reports program file names, last starts, start counts, coverage and health per device. It never reports user names, command lines or file paths, and LicenseMeter never requests user columns from Intune.",
          ],
          [
            { strong: "Nothing stored." },
            " Results stay in Intune, under your control. LicenseMeter reads them live when someone opens or exports the report and keeps them in memory for at most five minutes. Only the metering settings are stored.",
          ],
          [
            { strong: "Separate and optional." },
            " Metering has its own application and consent, which you can revoke on its own. Disabling metering deletes its settings immediately.",
          ],
          [
            { strong: "Writes only its own package." },
            " The single write permission is on Intune scripts, used only to create and update LicenseMeter's collector package after an Admin confirms. Every write appears in the activity log.",
          ],
        ],
      },
      {
        type: "note",
        title: "Not for evaluating people",
        text: [
          "Timestamps linked to a device can still relate to the person who uses it. Review your organization's privacy requirements before you deploy the collector, and do not use the report to evaluate individual employee performance.",
        ],
      },
      {
        type: "h2",
        id: "what-a-start-means",
        text: "What a start means, and what it does not",
      },
      {
        type: "p",
        text: [
          "A start is evidence that a program file was launched on a device. It does not measure time in the foreground, productive work or who owns the license. An app counts as not started only when the collector covered the whole observation period on that device without a single start. Missing results, coverage gaps and disabled auditing show as no data and are never read as unused.",
        ],
      },
      {
        type: "p",
        text: [
          "Coverage begins with the collector's first run. It does not reconstruct the past from a short event log, so the first full 60-day picture arrives 60 days after rollout. And as with everything else in LicenseMeter, nothing is removed for you: the report tells you where to look, and you decide what to reclaim.",
        ],
      },
      { type: "h2", id: "requirements", text: "What you need" },
      {
        type: "list",
        items: [
          [
            `A Pro or MSP plan for the workspace on licensemeter.com. Both come with a ${TRIAL_DAYS}-day trial, and self-hosted installations include Software Metering without a plan.`,
          ],
          [
            "Windows devices managed by Intune or co-managed with Configuration Manager, joined to Microsoft Entra or hybrid joined.",
          ],
          [
            "Licensing that includes Intune Remediations. Microsoft lists Windows Enterprise E3 or E5, Windows Education A3 or A5, and Windows VDA per user.",
          ],
          [
            "An administrator who can grant Microsoft Graph application permissions, usually a Global Administrator or Privileged Role Administrator.",
          ],
        ],
      },
      { type: "h2", id: "get-started", text: "Get started" },
      {
        type: "p",
        text: [
          "Open Software Metering, then Setup, in your workspace and follow the three steps. Start with a small pilot group, check a known app start on a test device, then widen the assignment. The ",
          { text: "setup guide", href: METERING_DOCS },
          " covers every step in detail, including log sizing for busy devices and troubleshooting.",
        ],
      },
      {
        type: "p",
        text: [
          "Software Metering is new, and we want to hear how it works in your estate. Tell us what you find and what you would like it to do next through ",
          { text: "support", href: "/support" },
          ".",
        ],
      },
    ],
  },
];

/** The script-first Microsoft Graph PowerShell guides, featured on the blog index. */
export const SCRIPT_GUIDE_SLUGS = [
  "find-inactive-users-microsoft-365",
  "remove-license-from-disabled-user",
  "check-microsoft-365-copilot-usage",
  "check-microsoft-365-e5-assignments",
  "find-unassigned-microsoft-365-licenses",
  "shared-mailbox-license",
  "find-licensed-guest-users-microsoft-365",
] as const;

export const blogPost = (slug: string): BlogPost | undefined =>
  BLOG_POSTS.find((post) => post.slug === slug);

/** The launch post the announcement banner points to. */
export const ANNOUNCED_POST = "software-metering";

/** "October 27, 2026". Parsed as UTC so the day never shifts. */
export const formatPostDate = (isoDate: string): string =>
  new Date(`${isoDate}T00:00:00Z`).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });

/** Whole minutes at 220 words per minute, never less than one. */
export const readingMinutes = (post: BlogPost): number => {
  const inline = (parts: Inline[]) =>
    parts.map((part) =>
      typeof part === "string"
        ? part
        : "strong" in part
          ? part.strong
          : part.text,
    );
  const words = post.body
    .flatMap((block) => {
      switch (block.type) {
        case "p":
          return inline(block.text);
        case "h2":
          return [block.text];
        case "list":
          return block.items.flatMap(inline);
        case "steps":
          return block.items.flatMap((s) => [s.title, ...inline(s.body)]);
        case "note":
          return [block.title, ...inline(block.text)];
        case "table":
          return [
            block.caption,
            ...block.head,
            ...block.rows.flatMap((row) => row.flatMap(inline)),
          ];
        case "code":
          return [block.label];
        case "meteringSample":
          return [];
      }
    })
    .join(" ")
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.round(words / 220));
};
