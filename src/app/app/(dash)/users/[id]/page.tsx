import { and, desc, eq, inArray, notInArray } from "drizzle-orm";
import type { Metadata } from "next";
import { CircleCheck, KeyRound } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";

import { EmptyState } from "~/components/workspace/EmptyState";
import { FindingChip } from "~/components/workspace/FindingChip";
import { Pill } from "~/components/ui";
import { fmtDate, fmtMoney } from "~/lib/format";
import { RIGHT_SIZING_RULES } from "~/lib/rules";
import { loadSkuNames } from "~/server/reclaim/requests";
import { requireAccess } from "~/server/access";
import { hasFeature } from "~/server/entitlement";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import {
  findings,
  priceBook,
  tenantSkus,
  tenantUsers,
} from "~/server/db/schema";
import { userLicensePricing } from "~/server/waste/engine";

/**
 * Access check + tenant-scoped user lookup, memoized for the request so
 * generateMetadata and the page share one auth resolution and one query
 * (React cache dedupes within a single render pass).
 */
const loadUser = cache(async (id: string) => {
  const ctx = await requireAccess("viewer");
  const user = await withTenant(db, ctx.tenant.id, (session) =>
    session.query.tenantUsers.findFirst({
      where: and(
        eq(tenantUsers.tenantId, ctx.tenant.id),
        eq(tenantUsers.graphId, id),
      ),
    }),
  );
  return { ctx, user };
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const { user } = await loadUser(id);
  return { title: user ? (user.displayName ?? user.upn) : "User detail" };
}

const ACTIVITY_LABELS = {
  exchange: "Exchange",
  oneDrive: "OneDrive",
  sharePoint: "SharePoint",
  teams: "Teams",
  copilot: "Copilot",
} as const;

export default async function UserDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { ctx, user } = await loadUser(id);
  if (!user) notFound();

  // Only price the SKUs this user actually holds, rather than loading the whole
  // tenant price book to look up a handful of ids.
  const userSkuIds = user.licenses.map((l) => l.skuId);
  const canRightSize = hasFeature(ctx.entitlement, "rightSizing");

  const [userFindings, prices, skus] = await Promise.all([
    withTenant(db, ctx.tenant.id, (session) =>
      session.query.findings.findMany({
        where: and(
          eq(findings.tenantId, ctx.tenant.id),
          eq(findings.graphUserId, id),
          canRightSize
            ? undefined
            : notInArray(findings.rule, [...RIGHT_SIZING_RULES]),
        ),
        orderBy: desc(findings.monthlyImpactCents),
        // A user's findings are bounded by the rule set, but cap defensively.
        limit: 100,
      }),
    ),
    userSkuIds.length > 0
      ? withTenant(db, ctx.tenant.id, (session) =>
          session.query.priceBook.findMany({
            where: and(
              eq(priceBook.tenantId, ctx.tenant.id),
              inArray(priceBook.skuId, userSkuIds),
            ),
          }),
        )
      : Promise.resolve([]),
    // Seat counts of the same SKUs: on a SKU with trial seats one assignment
    // costs its share of the paid spend, exactly as the findings price it.
    userSkuIds.length > 0
      ? withTenant(db, ctx.tenant.id, (session) =>
          session.query.tenantSkus.findMany({
            where: and(
              eq(tenantSkus.tenantId, ctx.tenant.id),
              inArray(tenantSkus.skuId, userSkuIds),
            ),
            columns: {
              skuId: true,
              prepaidEnabled: true,
              consumedUnits: true,
              trialUnits: true,
            },
          }),
        )
      : Promise.resolve([]),
  ]);
  const pricing = userLicensePricing(
    user.licenses,
    skus,
    Object.fromEntries(prices.map((p) => [p.skuId, p.monthlyPriceCents])),
  );
  const skuName = await loadSkuNames(ctx.tenant.id);
  const monthlyCost = pricing.totalCents;
  const currency = ctx.tenant.currency;
  const rightSizeBySku = new Map<
    string,
    { id: string; toName: string; monthlyImpactCents: number }
  >();
  if (canRightSize) {
    for (const f of userFindings) {
      if (
        f.rule !== "right_size" ||
        (f.status !== "open" && f.status !== "acknowledged")
      ) {
        continue;
      }
      const fromSku =
        typeof f.detail.fromSkuId === "string" ? f.detail.fromSkuId : f.skuId;
      const toName =
        typeof f.detail.toName === "string" ? f.detail.toName : null;
      if (fromSku && toName) {
        rightSizeBySku.set(fromSku.toLowerCase(), {
          id: f.id,
          toName,
          monthlyImpactCents: f.monthlyImpactCents,
        });
      }
    }
  }

  return (
    <div className="mx-auto max-w-4xl">
      <Link
        href="/app/findings"
        className="text-ink-soft hover:text-ink text-xs underline-offset-4 hover:underline"
      >
        ← Back to findings
      </Link>

      <header className="rise rise-1 mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl tracking-tight">
            {user.displayName ?? user.upn}
          </h1>
          <p className="text-ink-soft mt-1 font-mono text-sm break-all">
            {user.upn}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Pill tone={user.accountEnabled ? "moss" : "danger"}>
            {user.accountEnabled ? "enabled" : "disabled"}
          </Pill>
          {user.userType === "Guest" && <Pill tone="teal">guest</Pill>}
          {user.workloadActivity?.onPremisesSynced && (
            <Pill tone="outline">AD-synced</Pill>
          )}
        </div>
      </header>

      <section className="rise rise-2 border-line bg-line mt-8 grid gap-px border sm:grid-cols-3">
        {[
          {
            label: "Monthly license cost",
            value: fmtMoney(monthlyCost, currency),
          },
          { label: "Last activity", value: fmtDate(user.lastActivity) },
          { label: "Account created", value: fmtDate(user.createdDateTime) },
        ].map((c) => (
          <div key={c.label} className="bg-card p-5">
            <div className="text-ink-faint text-[11px] font-medium tracking-[0.16em] uppercase">
              {c.label}
            </div>
            <div className="tnum font-display mt-2 text-2xl tracking-tight">
              {c.value}
            </div>
          </div>
        ))}
      </section>

      <section className="rise rise-3 mt-8">
        <h2 className="text-ink-faint text-xs font-medium tracking-[0.18em] uppercase">
          Licenses
        </h2>
        <ul className="border-line bg-card mt-3 border">
          {user.licenses.map((l, i) => (
            <li
              key={l.skuId}
              className="border-line flex flex-wrap items-baseline justify-between gap-2 border-b px-4 py-3 last:border-b-0"
            >
              <div>
                <span className="font-medium">{skuName(l.skuId)}</span>
                {pricing.rows[i]!.onTrialSku && (
                  <Pill
                    tone="plum"
                    className="ml-2 align-middle"
                    title="This product has trial seats, which cost nothing. The price is this seat's share of the paid seats."
                  >
                    Trial
                  </Pill>
                )}
                {l.assignedByGroup && (
                  <details className="ml-2 inline-block align-middle">
                    <summary className="text-ink-faint hover:text-ink inline-flex min-h-11 cursor-pointer touch-manipulation items-center text-xs underline-offset-4 hover:underline">
                      Assigned by group
                    </summary>
                    <span className="text-ink-faint block max-w-xs font-mono text-[11px] break-all">
                      Group ID: {l.assignedByGroup}
                    </span>
                  </details>
                )}
                {l.disabledPlans.length > 0 && (
                  <span className="text-gold-text ml-2 text-xs">
                    {l.disabledPlans.length} plans disabled
                  </span>
                )}
                {(() => {
                  const fit = rightSizeBySku.get(l.skuId.toLowerCase());
                  if (!fit) return null;
                  return (
                    <div className="mt-1 text-[13px]">
                      <Link
                        href={`/app/findings/${fit.id}`}
                        className="text-brand-text hover:text-brand-deep font-medium underline underline-offset-4"
                      >
                        Smaller license fits: {fit.toName}
                        {fit.monthlyImpactCents > 0
                          ? `, saves ${fmtMoney(fit.monthlyImpactCents, currency)}/mo`
                          : ""}
                      </Link>
                    </div>
                  );
                })()}
              </div>
              <span className="tnum font-mono text-sm">
                {fmtMoney(pricing.rows[i]!.monthlyPriceCents, currency)}/mo
              </span>
            </li>
          ))}
          {user.licenses.length === 0 && (
            <li>
              <EmptyState icon={KeyRound} heading="No licenses assigned." />
            </li>
          )}
        </ul>
      </section>

      <section className="rise rise-4 mt-8">
        <h2 className="text-ink-faint text-xs font-medium tracking-[0.18em] uppercase">
          Activity by workload
        </h2>
        <dl className="tnum border-line bg-line mt-3 grid grid-cols-2 gap-px border font-mono text-sm sm:grid-cols-3">
          {Object.entries(ACTIVITY_LABELS).map(([key, label]) => (
            <div key={key} className="bg-card p-4">
              <dt className="text-ink-faint font-sans text-xs">{label}</dt>
              <dd className="mt-1">
                {fmtDate(
                  user.workloadActivity?.[
                    key as keyof typeof ACTIVITY_LABELS
                  ] ?? null,
                )}
              </dd>
            </div>
          ))}
          <div className="bg-card p-4">
            <dt className="text-ink-faint font-sans text-xs">
              Microsoft 365 apps
            </dt>
            <dd className="mt-1">
              {fmtDate(user.usageProfile?.appLastActivity ?? null)}
            </dd>
          </div>
        </dl>
        <p className="text-ink-faint mt-2 text-xs">
          Last interactive sign-in {fmtDate(user.lastInteractiveSignIn)} ·
          non-interactive {fmtDate(user.lastNonInteractiveSignIn)}
          {user.workloadActivity?.onPremisesLastLogon &&
            ` · on-premises ${fmtDate(user.workloadActivity.onPremisesLastLogon)}`}{" "}
          · synced {fmtDate(user.syncedAt)}
        </p>
      </section>

      <section className="rise rise-5 mt-8 mb-8">
        <h2 className="text-ink-faint text-xs font-medium tracking-[0.18em] uppercase">
          Findings for this user
        </h2>
        <ul className="border-line bg-card mt-3 border">
          {userFindings.map((f) => (
            <li key={f.id} className="border-line border-b last:border-b-0">
              <Link
                href={`/app/findings/${f.id}`}
                className="group hover:bg-canvas flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <FindingChip rule={f.rule} detail={f.detail} />
                  <span className="truncate text-sm underline-offset-4 group-hover:underline">
                    {f.title}
                  </span>
                  <Pill
                    tone={
                      f.status === "open"
                        ? "brand"
                        : f.status === "acknowledged"
                          ? "outline"
                          : "moss"
                    }
                  >
                    {f.status}
                  </Pill>
                </div>
                <span className="tnum text-waste-text shrink-0 font-mono text-sm font-medium">
                  {f.monthlyImpactCents > 0
                    ? `${fmtMoney(f.monthlyImpactCents, currency)}/mo`
                    : "-"}
                </span>
              </Link>
            </li>
          ))}
          {userFindings.length === 0 && (
            <li>
              <EmptyState
                icon={CircleCheck}
                heading="No findings for this user."
              />
            </li>
          )}
        </ul>
      </section>
    </div>
  );
}
