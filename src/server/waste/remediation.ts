import { skuDisplayName } from "~/server/graph/skuCatalog";
import type { findings } from "~/server/db/schema";

type FindingRow = typeof findings.$inferSelect;

/** Allow-list for sku ids before they are interpolated into PowerShell. */
const SKU_ID_PATTERN = /^[0-9a-f-]+$/i;

type LicenseDetail = {
  skuId: string;
  name?: string;
  assignedByGroup?: string | null;
  assignedVia?: (string | null)[];
};

type RemediationDetail = {
  upn?: string;
  licenses?: LicenseDetail[];
  aggregate?: boolean;
  onPremisesSynced?: boolean;
  onPremisesLastLogon?: string;
  unassigned?: number;
  skuPartNumber?: string;
  redundantSkuIds?: string[];
  provider?: string;
  fromSkuId?: string;
  toSkuId?: string;
  fromName?: string;
  toName?: string;
  assignedByGroup?: string | null;
  assignedVia?: (string | null)[];
  caution?: string;
};

const RULE_HEADERS: Record<string, string> = {
  disabled_account_with_license: "Disabled accounts still holding licenses",
  never_active: "Licensed users who never became active",
  inactive_90d: "Licensed users inactive for 90+ days",
  copilot_unused: "Unused Copilot seats",
  copilot_chat_only: "Copilot seats used only for Chat",
  licensed_guest: "Licensed guest accounts",
  shelfware: "Unassigned paid seats",
  adobe_disabled_in_entra: "Adobe seats held by Entra-disabled users",
  adobe_orphaned: "Adobe seats without an Entra account",
  saas_disabled_in_entra: "Connected app seats held by Entra-disabled users",
  saas_orphaned: "Connected app seats without an Entra account",
  saas_inactive: "Connected app seats inactive past the threshold",
  overlapping_licenses: "Suite + standalone double-pay",
  service_plans_disabled: "Paid suites with disabled service plans",
  right_size: "Smaller Microsoft 365 license fits",
};

/**
 * Tenant-supplied text on comment lines (titles carry display names, SKU and
 * group names come from vendor data) must never break out of its line: a
 * CR/LF in a crafted name could inject an executable line into a script
 * admins run. Same stripping the UPNs get.
 */
const oneLine = (s: string): string => s.replace(/[\r\n]+/g, " ");

/**
 * Generates a reviewable PowerShell script (Microsoft Graph PowerShell SDK)
 * instead of writing to the tenant: LicenseMeter itself stays read-only.
 */
/** Microsoft SKUs a finding takes back, read from its stored detail. */
export const findingSkuIds = (
  f: Pick<FindingRow, "rule" | "skuId" | "detail">,
): string[] => {
  const detail = f.detail as RemediationDetail;
  const ids = new Set<string>();
  // Lowercased, so a scoped export matches however Graph cased the id.
  if (f.skuId) ids.add(f.skuId.toLowerCase());
  for (const l of detail.licenses ?? [])
    if (typeof l?.skuId === "string") ids.add(l.skuId.toLowerCase());
  if (f.rule === "overlapping_licenses")
    for (const id of detail.redundantSkuIds ?? [])
      if (typeof id === "string") ids.add(id.toLowerCase());
  return [...ids];
};

export const generateRemediationScript = (
  rows: FindingRow[],
  opts: { skuId?: string; skuName?: string } = {},
): string => {
  const only = opts.skuId?.toLowerCase();
  if (only) rows = rows.filter((f) => findingSkuIds(f).includes(only));
  const lines: string[] = [
    "# LicenseMeter remediation script (generated)",
    ...(only
      ? [
          `# Limited to one subscription: ${oneLine(opts.skuName ?? skuDisplayName(only))}. Other licenses stay assigned.`,
        ]
      : []),
    "# Review every line before running. Requires the Microsoft Graph PowerShell SDK",
    "# and a role allowed to manage licenses (e.g. License Administrator).",
    "#",
    "# Connect-MgGraph -Scopes 'User.ReadWrite.All', 'LicenseAssignment.Read.All'",
    "",
  ];

  const byRule = new Map<string, FindingRow[]>();
  for (const f of rows) {
    const list = byRule.get(f.rule) ?? [];
    list.push(f);
    byRule.set(f.rule, list);
  }

  for (const [rule, items] of byRule) {
    lines.push(`# ===== ${RULE_HEADERS[rule] ?? rule} =====`);
    for (const f of items) {
      const detail = f.detail as RemediationDetail;

      if (rule === "shelfware") {
        lines.push(
          `# ${oneLine(f.title)}`,
          `#   Reduce the seat count at the next renewal (Microsoft 365 admin center > Billing > Your products,`,
          `#   or through your CSP). SKU: ${f.skuId ? oneLine(skuDisplayName(f.skuId, detail.skuPartNumber)) : "unknown"}.`,
          "",
        );
        continue;
      }

      if (f.rule === "adobe_disabled_in_entra" || f.rule === "adobe_orphaned") {
        lines.push(
          `# ${oneLine(f.title)}`,
          `#   Remove the user in the Adobe Admin Console (adminconsole.adobe.com > Users)`,
          `#   or via your Adobe directory sync. PowerShell cannot manage Adobe seats.`,
          "",
        );
        continue;
      }

      if (f.rule.startsWith("saas_")) {
        const consoles: Record<string, string> = {
          zoom: "Zoom web portal (admin.zoom.us > User Management): downgrade to Basic or remove",
          slack:
            "Slack workspace admin (Manage members): deactivate the member",
          atlassian:
            "Atlassian admin (admin.atlassian.com > Directory): remove product access",
          salesforce:
            "Salesforce Setup > Users: deactivate or reassign the license",
        };
        const provider =
          typeof detail.provider === "string" ? oneLine(detail.provider) : "";
        lines.push(
          `# ${oneLine(f.title)}`,
          `#   ${consoles[provider] ?? "Remove the seat in the provider's admin console."}`,
          `#   PowerShell cannot manage ${provider || "third-party"} seats.`,
          "",
        );
        continue;
      }

      if (rule === "copilot_chat_only") {
        lines.push(
          `# ${oneLine(f.title)}`,
          "#   Verify the user can continue with Copilot Chat and review the assignment in the Microsoft 365 admin center.",
          "",
        );
        continue;
      }

      if (rule === "right_size") {
        if (!detail.upn) continue;
        const upn = oneLine(detail.upn).replaceAll("'", "''");
        const fromSkuId =
          typeof detail.fromSkuId === "string"
            ? detail.fromSkuId
            : (f.skuId ?? "");
        const toSkuId =
          typeof detail.toSkuId === "string" ? detail.toSkuId : "";
        const fromName = oneLine(
          detail.fromName ??
            (fromSkuId ? skuDisplayName(fromSkuId) : "source license"),
        );
        const toName = oneLine(
          detail.toName ??
            (toSkuId ? skuDisplayName(toSkuId) : "smaller license"),
        );
        lines.push(`# ${oneLine(f.title)}`);
        lines.push(
          `#   Admin center: Microsoft 365 admin center > Users > Active users > ${upn} > Licenses and apps: switch from ${fromName} to ${toName}.`,
        );
        if (detail.caution) {
          lines.push(`#   CAUTION: ${oneLine(detail.caution)}`);
        }
        const paths = detail.assignedVia ?? [detail.assignedByGroup ?? null];
        const groups = paths.filter((g): g is string => typeof g === "string");
        if (groups.length > 0) {
          for (const group of groups) {
            lines.push(
              `#   ${fromName} is assigned through group ${oneLine(group)}. After review, move ${upn} to a group that assigns ${toName} in Microsoft Entra.`,
              `#   Only change the group's license after checking every affected member.`,
            );
          }
        } else if (
          SKU_ID_PATTERN.test(fromSkuId) &&
          SKU_ID_PATTERN.test(toSkuId)
        ) {
          lines.push(
            `try {`,
            `  $targetPlans = (Get-MgSubscribedSku -ErrorAction Stop | Where-Object SkuId -eq '${toSkuId}').ServicePlans.ServicePlanId`,
            `  $prevDisabled = (Get-MgUserLicenseDetail -UserId '${upn}' -ErrorAction Stop | Where-Object SkuId -eq '${fromSkuId}').ServicePlans | Where-Object ProvisioningStatus -eq 'Disabled' | Select-Object -ExpandProperty ServicePlanId`,
            `  $keepDisabled = @($prevDisabled | Where-Object { $targetPlans -contains $_ })`,
            `  Set-MgUserLicense -UserId '${upn}' -AddLicenses @(@{ SkuId = '${toSkuId}'; DisabledPlans = $keepDisabled }) -RemoveLicenses @('${fromSkuId}') -ErrorAction Stop`,
            `} catch {`,
            `  Write-Warning ('Skipping ${upn}: ' + $_.Exception.Message)`,
            `}`,
          );
        }
        lines.push("");
        continue;
      }

      if (detail.aggregate) {
        lines.push(
          `# ${oneLine(f.title)}`,
          `#   Identities are concealed in usage reports. Enable identifiable names`,
          `#   (Org settings > Reports) and re-sync to get per-user commands.`,
          "",
        );
        continue;
      }

      if (!detail.upn) continue;
      lines.push(`# ${oneLine(f.title)}`);
      if (detail.onPremisesSynced && !detail.onPremisesLastLogon) {
        lines.push(
          "#   CAUTION: Synced from on-premises Active Directory. Check lastLogonTimestamp there before removing licenses.",
        );
      }

      // Escape once, use everywhere; strip line breaks so nothing can leave a
      // comment line or split a statement.
      const upn = oneLine(detail.upn).replaceAll("'", "''");

      const held: LicenseDetail[] =
        detail.licenses ??
        (f.rule === "overlapping_licenses"
          ? (detail.redundantSkuIds ?? []).map((skuId) => ({ skuId }))
          : f.skuId
            ? [{ skuId: f.skuId }]
            : []);
      // Overlap findings list the redundant licenses only, so they never
      // remove the suite even when the script is limited to one SKU.
      const licenses = only
        ? held.filter((l) => l.skuId.toLowerCase() === only)
        : held;
      // Sku ids come from stored finding detail; only GUID-shaped values may
      // be interpolated into the generated PowerShell.
      const assignments = licenses.flatMap((l) =>
        (l.assignedVia ?? [l.assignedByGroup ?? null]).map((group) => ({
          ...l,
          group,
        })),
      );
      const direct = new Set(
        assignments
          .filter((l) => l.group === null && SKU_ID_PATTERN.test(l.skuId))
          .map((l) => l.skuId),
      );
      const viaGroup = assignments.filter((l) => l.group !== null);

      if (direct.size > 0) {
        const skuList = [...direct].map((skuId) => `'${skuId}'`).join(", ");
        lines.push(
          `Set-MgUserLicense -UserId '${upn}' -RemoveLicenses @(${skuList}) -AddLicenses @()`,
        );
      }
      for (const l of viaGroup) {
        lines.push(
          `# ${oneLine(skuDisplayName(l.skuId, l.name))} is inherited from group ${oneLine(l.group ?? "")} -`,
          `#   remove '${upn}' from that group to remove this inherited assignment.`,
        );
      }
      lines.push("");
    }
  }

  return lines.join("\n");
};
