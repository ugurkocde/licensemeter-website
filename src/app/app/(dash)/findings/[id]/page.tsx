import { and, eq } from "drizzle-orm";
import { isRightSizingRule } from "~/lib/rules";
import {
  AlertTriangle,
  ArrowDownRight,
  CalendarClock,
  Layers,
  Lightbulb,
  Tag,
  Users,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Pill } from "~/components/ui";
import { FindingChip } from "~/components/workspace/FindingChip";
import { FindingStatusControl } from "~/components/workspace/FindingStatusControl";
import { FindingWorkflowForm } from "~/components/workspace/FindingWorkflowForm";
import { RightSizeTeaser } from "~/components/workspace/RightSizeTeaser";
import {
  RightSizeTier,
  rightSizeTierExplanation,
} from "~/components/workspace/RightSizeTier";
import { featureCopy } from "~/lib/featureCopy";
import { fmtDate, fmtMoney } from "~/lib/format";
import { hasRole, requireAccess } from "~/server/access";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { findings, memberships } from "~/server/db/schema";
import { hasFeature } from "~/server/entitlement";

export const metadata: Metadata = { title: "Finding workflow" };

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const DETAIL_LABELS: Record<string, string> = {
  carriedForward: "Report coverage",
  upn: "User",
  displayName: "Display name",
  lastActivity: "Last activity",
  lastActiveAt: "Last activity",
  onPremisesSynced: "Account source",
  onPremisesLastLogon: "Last on-premises sign-in",
  assignedAt: "Assigned on",
  noRecordedActivity: "No recorded activity",
  daysSinceAssignment: "Days since assignment",
  idleDays: "Days without activity",
  inactiveThreshold: "Inactivity threshold",
  copilotLastActivity: "Last Copilot activity",
  copilotInAppLastActivity: "Last in-app Copilot activity",
  copilotChatLastActivity: "Last Copilot Chat activity",
  inactiveDays: "Inactive for",
  inactiveThresholdDays: "Inactivity threshold",
  accountAgeDays: "Account age",
  purchased: "Paid seats",
  assigned: "Assigned seats",
  unassigned: "Unassigned seats",
  usersWithDisabledPlans: "Affected users",
  topDisabledPlans: "Most often disabled",
  trialSeats: "Trial seats (not counted)",
  inactiveCount: "Inactive seats",
  pricedInactiveCount: "Inactive seats included in this estimate",
  totalCount: "Total seats",
  hint: "Recommended next step",
  pairs: "Overlapping products",
  licenses: "Assigned products",
};

const DETAIL_ORDER = Object.keys(DETAIL_LABELS);
const detailRank = (key: string) => {
  const rank = DETAIL_ORDER.indexOf(key);
  return rank === -1 ? DETAIL_ORDER.length : rank;
};

/** Per-plan user counts, e.g. topDisabledPlans on service_plans_disabled. */
type PlanCount = { name: string; users: number };
const isPlanCounts = (value: unknown): value is PlanCount[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every(
    (item) =>
      item !== null &&
      typeof item === "object" &&
      typeof (item as PlanCount).name === "string" &&
      typeof (item as PlanCount).users === "number",
  );

const TECHNICAL_DETAIL_KEYS = new Set([
  "aggregate",
  "skuId",
  "skuPartNumber",
  "redundantSkuIds",
  // Set by the retention job once names and UPNs were removed.
  "pseudonymised",
  // Right-sizing fields rendered in the dedicated recommendation card above.
  "fromSkuId",
  "toSkuId",
  "fromName",
  "toName",
  "tier",
  "usageKind",
  "fromPriceCents",
  "toPriceCents",
  "fromPriceSource",
  "toPriceSource",
  "estimate",
  "priceMissing",
  "evidence",
  "lostCapabilities",
  "assignedByGroup",
  "assignedVia",
  "targetIdleSeats",
  "caution",
  "renewalDate",
]);

type RightSizeDetailView = {
  fromName: string;
  toName: string;
  fromPriceCents: number;
  toPriceCents: number;
  fromPriceSource: "custom" | "default";
  toPriceSource: "custom" | "default" | "catalog";
  estimate: boolean;
  priceMissing: boolean;
  evidence: { kind: string; text: string }[];
  lostCapabilities: string[];
  groups: string[];
  targetIdleSeats: number | null;
  caution: string | null;
  renewalDate: string | null;
};

const parseRightSizeDetail = (
  detail: Record<string, unknown>,
): RightSizeDetailView | null => {
  if (
    typeof detail.fromName !== "string" ||
    typeof detail.toName !== "string"
  ) {
    return null;
  }
  const rawEvidence = Array.isArray(detail.evidence) ? detail.evidence : [];
  const evidence = rawEvidence.filter(
    (e): e is { kind: string; text: string } =>
      Boolean(e) &&
      typeof e === "object" &&
      typeof (e as { text?: unknown }).text === "string" &&
      typeof (e as { kind?: unknown }).kind === "string",
  );
  const lostCapabilities = Array.isArray(detail.lostCapabilities)
    ? detail.lostCapabilities.filter(
        (item): item is string => typeof item === "string",
      )
    : [];
  const assignedVia = Array.isArray(detail.assignedVia)
    ? detail.assignedVia
    : [detail.assignedByGroup ?? null];
  const groups = assignedVia.filter(
    (g): g is string => typeof g === "string" && g.length > 0,
  );
  return {
    fromName: detail.fromName,
    toName: detail.toName,
    fromPriceCents:
      typeof detail.fromPriceCents === "number" ? detail.fromPriceCents : 0,
    toPriceCents:
      typeof detail.toPriceCents === "number" ? detail.toPriceCents : 0,
    fromPriceSource: detail.fromPriceSource === "custom" ? "custom" : "default",
    toPriceSource:
      detail.toPriceSource === "custom"
        ? "custom"
        : detail.toPriceSource === "catalog"
          ? "catalog"
          : "default",
    estimate: detail.estimate === true,
    priceMissing: detail.priceMissing === true,
    evidence,
    lostCapabilities,
    groups,
    targetIdleSeats:
      typeof detail.targetIdleSeats === "number"
        ? detail.targetIdleSeats
        : null,
    caution:
      typeof detail.caution === "string" && detail.caution.length > 0
        ? detail.caution
        : null,
    renewalDate:
      typeof detail.renewalDate === "string" && detail.renewalDate.length > 0
        ? detail.renewalDate
        : null,
  };
};

const priceSourceLabel = (source: "custom" | "default" | "catalog") =>
  source === "custom" ? "your price" : "list estimate";

const formatDetailValue = (key: string, value: unknown) => {
  if (key === "carriedForward" && value === true)
    return "Based on the last available report";
  if (key === "onPremisesSynced" && value === true)
    return "Synced from on-premises Active Directory";
  if (typeof value === "number") {
    return key.endsWith("Days") ||
      key === "inactiveThreshold" ||
      key === "daysSinceAssignment"
      ? `${value} days`
      : String(value);
  }
  if (typeof value === "string") {
    if (
      key === "assignedAt" ||
      key === "lastActiveAt" ||
      key === "onPremisesLastLogon" ||
      key.toLowerCase().includes("activity")
    )
      return fmtDate(value);
    return value;
  }
  if (key === "noRecordedActivity" && value === true) return "Yes";
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object") {
          const row = item as Record<string, unknown>;
          if (typeof row.name === "string") return row.name;
          if (
            typeof row.suite === "string" &&
            typeof row.redundant === "string"
          ) {
            return `${row.redundant} is already covered by ${row.suite}`;
          }
          return JSON.stringify(row);
        }
        return String(item);
      })
      .join(", ");
  }
  return JSON.stringify(value);
};

const workflowLabel: Record<string, string> = {
  unassigned: "Not planned",
  planned: "Planned",
  requested: "Remediation requested",
  in_progress: "In progress",
};

export default async function FindingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await requireAccess("viewer");
  const { id } = await params;
  if (!UUID_PATTERN.test(id)) notFound();
  const [finding, members] = await withTenant(db, ctx.tenant.id, (session) =>
    Promise.all([
      session.query.findings.findFirst({
        where: and(eq(findings.id, id), eq(findings.tenantId, ctx.tenant.id)),
      }),
      session.query.memberships.findMany({
        where: eq(memberships.tenantId, ctx.tenant.id),
        columns: { id: true, name: true, email: true },
      }),
    ]),
  );
  if (!finding) notFound();
  // Gate right-sizing details on Free before exposing any user name, title or evidence.
  if (
    isRightSizingRule(finding.rule) &&
    !hasFeature(ctx.entitlement, "rightSizing")
  ) {
    return (
      <div className="mx-auto flex max-w-4xl flex-col gap-6 pb-8">
        <nav aria-label="Breadcrumb" className="text-ink-soft text-xs">
          <Link href="/app/findings" className="hover:text-ink hover:underline">
            Findings
          </Link>{" "}
          / <span aria-current="page">Right-sizing</span>
        </nav>
        <RightSizeTeaser
          overQuantity={ctx.entitlement.state === "overQuantity"}
        >
          {featureCopy("rightSizing").description}
          {ctx.entitlement.state === "overQuantity" &&
            " Not covered by your MSP plan"}
        </RightSizeTeaser>
      </div>
    );
  }
  const rightSize =
    finding.rule === "right_size" ? parseRightSizeDetail(finding.detail) : null;
  const tierExplanation =
    finding.rule === "right_size"
      ? rightSizeTierExplanation(finding.detail)
      : null;
  const currency = ctx.tenant.currency;
  const assignee = members.find(
    (member) => member.id === finding.assigneeMembershipId,
  );
  const canEdit = hasRole(ctx, "admin") && !ctx.tenant.isDemo;
  const { idleDays, ...detail } = finding.detail;
  // Older assignment-based findings stored the assignment age as idleDays.
  const displayedDetail =
    detail.noRecordedActivity === true && typeof idleDays === "number"
      ? {
          ...detail,
          daysSinceAssignment: detail.daysSinceAssignment ?? idleDays,
        }
      : finding.detail;
  const allDetails = Object.entries(displayedDetail).filter(
    ([key, value]) =>
      key !== "personProductSeats" &&
      key !== "personSeatKeys" &&
      key !== "personSeatOwner" &&
      value !== null &&
      value !== undefined &&
      value !== "",
  );
  // Stored detail is jsonb, whose key order is not the engine's: show the
  // labelled facts in a fixed order and the recommendation as a callout.
  const details = allDetails
    .filter(([key]) => !TECHNICAL_DETAIL_KEYS.has(key) && key !== "hint")
    .sort(([a], [b]) => detailRank(a) - detailRank(b));
  const hint =
    typeof finding.detail.hint === "string" && finding.detail.hint !== ""
      ? finding.detail.hint
      : null;
  const technicalDetails = allDetails.filter(([key]) =>
    TECHNICAL_DETAIL_KEYS.has(key),
  );

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 pb-8">
      <header className="rise rise-1">
        <nav
          aria-label="Breadcrumb"
          className="text-ink-faint text-xs font-medium tracking-[0.18em] uppercase"
        >
          <Link href="/app/findings" className="hover:text-ink hover:underline">
            Findings
          </Link>{" "}
          / <span aria-current="page">Workflow</span>
        </nav>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <FindingChip rule={finding.rule} detail={finding.detail} />
              <Pill tone={finding.status === "resolved" ? "moss" : "brand"}>
                {finding.status}
              </Pill>
              <Pill tone="outline">
                {workflowLabel[finding.remediationStatus] ??
                  finding.remediationStatus}
              </Pill>
            </div>
            <h1 className="font-display mt-3 text-3xl leading-tight tracking-tight text-balance">
              {finding.title}
            </h1>
          </div>
          {!rightSize && (
            <div className="tnum text-waste-text font-display text-3xl tracking-tight">
              {finding.monthlyImpactCents > 0
                ? `${fmtMoney(finding.monthlyImpactCents, currency)}/mo`
                : "-"}
            </div>
          )}
        </div>
      </header>

      {rightSize && (
        <section
          aria-label="Right-sizing recommendation"
          className="rise rise-2 border-line bg-card shadow-card overflow-hidden rounded-2xl border"
        >
          <div className="grid lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <div className="flex flex-col justify-between gap-4 p-5">
              <div>
                <div className="text-ink-soft flex items-center gap-1.5 text-[13px] font-medium">
                  <ArrowDownRight
                    aria-hidden="true"
                    className="text-brand-text size-4 shrink-0"
                  />
                  <span>Recommendation</span>
                </div>
                <p className="text-ink mt-2 text-[15px] leading-snug text-pretty">
                  Move from{" "}
                  <span className="text-brand-deep">{rightSize.fromName}</span>{" "}
                  to <span className="text-brand-deep">{rightSize.toName}</span>
                  {rightSize.priceMissing ? (
                    <>
                      {" "}
                      to lower seat spend (enter your price on Licenses &amp;
                      prices to calculate monthly savings).
                    </>
                  ) : (
                    <>
                      {" "}
                      to save{" "}
                      <span className="tnum text-brand-text">
                        {fmtMoney(finding.monthlyImpactCents, currency)}/mo
                      </span>
                      .
                    </>
                  )}
                </p>
              </div>
              <dl className="border-line divide-line grid grid-cols-2 divide-x border-t">
                <div className="flex flex-col justify-between p-4">
                  <dt className="text-ink-soft flex items-center gap-1.5 text-xs font-medium">
                    <Tag
                      aria-hidden="true"
                      className="text-ink-faint size-3.5 shrink-0"
                    />
                    <span>Current price</span>
                  </dt>
                  <dd className="tnum text-ink mt-2 text-lg leading-tight font-medium tracking-[-0.02em]">
                    {rightSize.priceMissing
                      ? "Missing"
                      : fmtMoney(rightSize.fromPriceCents, currency)}
                  </dd>
                  <dd className="text-ink-faint mt-1 text-[11px]">
                    {rightSize.priceMissing
                      ? "Enter price"
                      : `/mo · ${priceSourceLabel(rightSize.fromPriceSource)}`}
                  </dd>
                </div>
                <div className="flex flex-col justify-between p-4">
                  <dt className="text-ink-soft flex items-center gap-1.5 text-xs font-medium">
                    <ArrowDownRight
                      aria-hidden="true"
                      className="text-ink-faint size-3.5 shrink-0"
                    />
                    <span>New price</span>
                  </dt>
                  <dd className="tnum text-ink mt-2 text-lg leading-tight font-medium tracking-[-0.02em]">
                    {fmtMoney(rightSize.toPriceCents, currency)}
                  </dd>
                  <dd className="text-ink-faint mt-1 text-[11px]">
                    /mo · {priceSourceLabel(rightSize.toPriceSource)}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="bg-brand-soft/40 m-4 mt-0 flex min-h-36 flex-col justify-between gap-5 rounded-xl p-4 lg:mt-4 lg:ml-0">
              <div className="tnum text-brand-deep text-3xl leading-tight font-medium tracking-[-0.025em]">
                {rightSize.priceMissing
                  ? "-"
                  : fmtMoney(finding.monthlyImpactCents, currency)}
                <span className="text-ink-soft ml-2 text-[11px] font-normal tracking-normal">
                  {rightSize.priceMissing
                    ? "Price needed"
                    : rightSize.estimate
                      ? "/mo · estimate"
                      : "/mo · contract"}
                </span>
              </div>
              <div>
                <h2 className="text-ink text-[13px] font-medium text-balance">
                  Monthly saving at renewal
                </h2>
                {tierExplanation && (
                  <p className="text-ink-soft mt-1 text-[13px] leading-relaxed text-pretty">
                    <RightSizeTier detail={finding.detail} /> ·{" "}
                    {tierExplanation}
                  </p>
                )}
              </div>
            </div>
          </div>

          {rightSize.caution && (
            <div className="border-gold/25 bg-gold-soft/70 border-t px-5 py-3.5">
              <div className="text-gold-text flex items-start gap-2.5 text-[13px] leading-relaxed text-pretty">
                <AlertTriangle
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0"
                />
                <div>
                  <span className="font-medium">
                    Security and device management impact:{" "}
                  </span>
                  {rightSize.caution}
                </div>
              </div>
            </div>
          )}

          <div className="border-line grid gap-5 border-t p-5 sm:grid-cols-2">
            <div>
              <h2 className="text-ink text-sm font-medium tracking-[-0.01em]">
                Evidence
              </h2>
              {rightSize.evidence.length > 0 ? (
                <ul className="text-ink-soft mt-2 flex list-disc flex-col gap-1.5 pl-4 text-[13px] leading-relaxed text-pretty">
                  {rightSize.evidence.map((item) => (
                    <li key={`${item.kind}-${item.text}`}>{item.text}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-ink-soft mt-2 text-[13px]">
                  Matches a smaller Microsoft 365 license path.
                </p>
              )}
            </div>

            <div>
              <h2 className="text-ink text-sm font-medium tracking-[-0.01em]">
                What the user would lose
              </h2>
              {rightSize.lostCapabilities.length > 0 ? (
                <ul className="text-ink-soft mt-2 flex list-disc flex-col gap-1 pl-4 text-[13px] leading-relaxed text-pretty">
                  {rightSize.lostCapabilities.map((cap) => (
                    <li key={cap}>{cap}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-ink-soft mt-2 text-[13px]">
                  No core workloads lost.
                </p>
              )}
            </div>
          </div>

          <div className="border-line bg-canvas/50 flex flex-col gap-2 border-t px-5 py-3.5 text-[13px]">
            <div className="text-ink-soft flex items-start gap-2">
              <Users
                aria-hidden="true"
                className="text-ink-faint mt-0.5 size-4 shrink-0"
              />
              <span>
                {rightSize.groups.length > 0 ? (
                  <>
                    Assigned through group{" "}
                    <span className="text-ink font-mono text-xs break-all">
                      {rightSize.groups.join(", ")}
                    </span>
                    . After review, move this user to a group that assigns{" "}
                    {rightSize.toName} in Microsoft Entra. Only change the
                    group&apos;s license after checking every affected member.
                  </>
                ) : (
                  "Assigned directly to this user. Swap the license in Microsoft 365 admin center or with PowerShell."
                )}
              </span>
            </div>
            {rightSize.targetIdleSeats !== null && (
              <div className="text-ink-soft flex items-start gap-2">
                <Layers
                  aria-hidden="true"
                  className="text-ink-faint mt-0.5 size-4 shrink-0"
                />
                <span>
                  {rightSize.targetIdleSeats > 0
                    ? `${rightSize.targetIdleSeats} unassigned ${rightSize.toName} ${rightSize.targetIdleSeats === 1 ? "seat is" : "seats are"} already available in your tenant.`
                    : `Your tenant owns ${rightSize.toName}, with 0 unassigned seats currently available.`}
                </span>
              </div>
            )}
            {rightSize.renewalDate && (
              <div className="text-ink-soft flex items-start gap-2">
                <CalendarClock
                  aria-hidden="true"
                  className="text-ink-faint mt-0.5 size-4 shrink-0"
                />
                <span>
                  Realizable at renewal on {fmtDate(rightSize.renewalDate)}.
                </span>
              </div>
            )}
          </div>
        </section>
      )}

      <section className="rise rise-2 border-line bg-card border p-5">
        <h2 className="text-ink-faint text-xs font-medium tracking-[0.16em] uppercase">
          Finding details
        </h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-ink-faint text-xs">First seen</dt>
            <dd className="mt-1 text-sm">{fmtDate(finding.firstSeenAt)}</dd>
          </div>
          <div>
            <dt className="text-ink-faint text-xs">Last seen</dt>
            <dd className="mt-1 text-sm">{fmtDate(finding.lastSeenAt)}</dd>
          </div>
          <div>
            <dt className="text-ink-faint text-xs">Assignee</dt>
            <dd className="mt-1 text-sm">
              {assignee?.name ?? assignee?.email ?? "Unassigned"}
            </dd>
          </div>
          {finding.graphUserId && (
            <div>
              <dt className="text-ink-faint text-xs">Affected user</dt>
              <dd className="mt-1 text-sm">
                <Link
                  href={`/app/users/${encodeURIComponent(finding.graphUserId)}`}
                  className="hover:text-brand-text font-medium underline underline-offset-4"
                >
                  Open user profile
                </Link>
              </dd>
            </div>
          )}
          <div>
            <dt className="text-ink-faint text-xs">Due date</dt>
            <dd className="mt-1 text-sm">{fmtDate(finding.dueDate)}</dd>
          </div>
          {finding.ticketUrl && (
            <div className="sm:col-span-2">
              <dt className="text-ink-faint text-xs">External ticket</dt>
              <dd className="mt-1 text-sm break-all">
                <a
                  href={finding.ticketUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-brand-text underline underline-offset-4"
                >
                  {finding.ticketUrl}
                </a>
              </dd>
            </div>
          )}
          {details.map(([key, value]) => (
            <div key={key} className="min-w-0">
              <dt className="text-ink-faint text-xs">
                {DETAIL_LABELS[key] ?? key.replaceAll("_", " ")}
              </dt>
              <dd className="mt-1 text-sm break-words">
                {isPlanCounts(value) ? (
                  <ul className="flex flex-col gap-1">
                    {value.map((plan) => (
                      <li
                        key={plan.name}
                        className="flex items-baseline justify-between gap-3"
                      >
                        <span className="min-w-0">{plan.name}</span>
                        <span className="tnum text-ink-faint shrink-0 text-xs">
                          {plan.users} {plan.users === 1 ? "user" : "users"}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  formatDetailValue(key, value)
                )}
              </dd>
            </div>
          ))}
          {hint && (
            <div className="border-brand/15 bg-brand-soft/60 rounded-xl border px-4 py-3.5 sm:col-span-2">
              <dt className="text-brand-deep flex items-center gap-2 text-xs font-medium">
                <Lightbulb aria-hidden="true" className="size-4 shrink-0" />
                {DETAIL_LABELS.hint}
              </dt>
              <dd className="text-ink mt-1.5 text-sm break-words">{hint}</dd>
            </div>
          )}
        </dl>
        {technicalDetails.length > 0 && (
          <details className="border-line mt-5 border-t pt-3">
            <summary className="text-ink-soft hover:text-ink inline-flex min-h-11 cursor-pointer touch-manipulation items-center text-sm font-medium">
              Technical identifiers
            </summary>
            <dl className="mt-2 grid gap-3 sm:grid-cols-2">
              {technicalDetails.map(([key, value]) => (
                <div key={key} className="min-w-0">
                  <dt className="text-ink-faint text-xs">
                    {key.replaceAll("_", " ")}
                  </dt>
                  <dd className="mt-1 font-mono text-xs break-words">
                    {formatDetailValue(key, value)}
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        )}
        {finding.workflowNote && (
          <div className="border-line mt-5 border-t pt-4">
            <h3 className="text-ink-faint text-xs font-medium uppercase">
              Notes
            </h3>
            <p className="text-ink-soft mt-2 text-sm whitespace-pre-wrap">
              {finding.workflowNote}
            </p>
          </div>
        )}
      </section>

      {canEdit && finding.status !== "resolved" && (
        <section className="rise rise-3 border-line bg-card border p-5">
          <h2 className="text-ink-faint text-xs font-medium tracking-[0.16em] uppercase">
            Ownership &amp; remediation
          </h2>
          <div className="mt-4">
            <FindingWorkflowForm
              findingId={finding.id}
              initial={{
                remediationStatus: finding.remediationStatus,
                assigneeMembershipId: finding.assigneeMembershipId,
                dueDate: finding.dueDate,
                workflowNote: finding.workflowNote,
                ticketUrl: finding.ticketUrl,
              }}
              members={members.map((member) => ({
                id: member.id,
                label: member.name
                  ? `${member.name} (${member.email})`
                  : member.email,
              }))}
            />
          </div>
        </section>
      )}

      {ctx.tenant.isDemo && finding.status !== "resolved" && (
        <section className="rise rise-3 border-line bg-card border p-5">
          <h2 className="text-ink-faint text-xs font-medium tracking-[0.16em] uppercase">
            Workflow preview
          </h2>
          <p className="text-ink-soft mt-2 text-sm leading-relaxed">
            In a live workspace, admins can assign an owner, set a due date, add
            an external ticket, leave notes, and move this finding through
            remediation. Demo data is read-only so you can explore safely.
          </p>
        </section>
      )}

      {canEdit && finding.status !== "resolved" && (
        <section className="rise rise-3 border-line bg-card flex flex-wrap items-center justify-between gap-4 border p-5">
          <div>
            <h2 className="font-medium">Detection status</h2>
            <p className="text-ink-soft mt-1 text-sm">
              Acknowledging keeps the finding active; a sync resolves it only
              after the waste condition disappears.
            </p>
          </div>
          <FindingStatusControl
            findingId={finding.id}
            initial={finding.status}
          />
        </section>
      )}
    </div>
  );
}
