---
title: "Detection rules"
description: "Understand what each finding category signals and where evidence may be incomplete."
---

LicenseMeter evaluates the data available to the workspace. A provider that supplies only entitlements cannot support the same inactivity checks as one that supplies activity dates.

| Finding | What to investigate |
| --- | --- |
| Disabled account still licensed | A disabled directory account retains a paid assignment. Check offboarding and retention requirements. |
| Licensed but never active | No usable activity is recorded for the licensed user. Check report coverage and account age. |
| Inactive seat | Activity falls outside the workspace's configured inactivity window. Verify the user's current need. |
| Unassigned paid seats | Purchased capacity exceeds assignments. Check planned onboarding and contract reduction dates. |
| Copilot seat unused | Available Copilot reports do not show expected recent use. Confirm report availability and adoption context. |
| Licensed guest account | A guest has a paid assignment. Confirm whether the workload and collaboration scenario require it. |
| Adobe seat, user disabled in Entra | Adobe entitlement remains while the matched directory account is disabled. |
| Adobe seat without Entra account | No matching directory identity was found for the Adobe seat. Check aliases and external collaborators. |
| Connected app seat, user disabled in Entra | Another provider still lists a seat for a matched disabled directory user. |
| Connected app seat without Entra account | A provider member does not match the directory. Validate email differences and legitimate external access. |
| Connected app seat inactive | The provider supplied an activity date outside the selected window. |
| Suite + standalone double-pay | A suite and a separate product may cover overlapping capabilities. Check the exact entitlement before changing either. |
| Service plans disabled on paid suite | Paid suite services are disabled. Check intentional service-plan policy and the remaining benefits of the suite. |

## Coverage affects conclusions

Concealed report identities prevent reliable joins for some usage-based findings. Sign-in data depends on provider capability and permissions. CSV data is limited to its included columns and export date. A zero finding count is not proof that every possible source of waste was assessed.

**Licensed but never active** and **Inactive seat** use the most recent date from Entra sign-ins, Exchange, OneDrive, SharePoint, Teams, Copilot and Microsoft 365 apps usage, where each source is available.

LicenseMeter cannot see sign-ins that only reach an on-premises domain controller. [Users who only sign in to Active Directory](/troubleshooting/ad-only-sign-ins/) explains the full review. Findings for accounts synced from Active Directory carry an **AD-synced** label. It does not mean that the person is active on-premises, only that LicenseMeter cannot rule it out. [Import the sign-in dates](/workspace/settings/#on-premises-sign-in-dates) or check `lastLogonTimestamp` in Active Directory, and check any on-premises use rights before you remove the license. Reclaim policies can [skip these accounts](/findings/reclaim/#reclaim-policies).

Recent Copilot usage that Microsoft identifies by user counts as activity even if the user has since lost their Copilot license. This also applies to education licenses and suites that include Copilot. Only supported standalone Copilot licenses contribute to the estimated savings for unused Copilot seats.

When the Copilot report is unavailable, LicenseMeter pauses new **Inactive seat** and **Licensed but never active** findings for Copilot license holders. Existing findings keep their last observation date. A recent sign-in or other activity can still clear a finding. If Copilot reporting recovers first, recent Copilot use can clear a finding while Microsoft 365 usage reporting is still unavailable.

If Microsoft conceals identities, the workspace has one combined Copilot usage finding. A change in the most common Copilot license updates the product shown after a successful report. The finding keeps its acknowledgement and workflow history.

Use the finding details and **Settings > Detection capabilities** together. See [report privacy](/troubleshooting/report-privacy/) for how concealed names affect analysis.
