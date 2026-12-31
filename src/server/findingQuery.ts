import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  notInArray,
  or,
  sql,
} from "drizzle-orm";

import { CONNECTORS } from "~/lib/connectors";
import {
  isWasteRule,
  MICROSOFT_REMOVAL_RULES,
  RIGHT_SIZING_RULES,
} from "~/lib/rules";
import type { AccessContext } from "~/server/access";
import { findings } from "~/server/db/schema";
import { hasFeature } from "~/server/entitlement";

const SKU_GUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Context = Pick<AccessContext, "tenant" | "entitlement">;

/** The list and both exports share a scope. Only the list applies pagination. */
export function findingQuery(
  ctx: Context,
  sp: Record<string, string | string[] | undefined>,
  includeAllStatuses = false,
) {
  const canRightSize = hasFeature(ctx.entitlement, "rightSizing");
  const ruleParam =
    typeof sp.rule === "string" && isWasteRule(sp.rule) ? sp.rule : null;
  const removalView = sp.rule === "removal";
  const activeRule = removalView ? ("removal" as const) : ruleParam;
  const showResolved = sp.show === "resolved";
  // Renewal plan drill-downs: one Microsoft subscription, or one other vendor.
  const skuParam =
    typeof sp.sku === "string" && SKU_GUID.test(sp.sku)
      ? sp.sku.toLowerCase()
      : null;
  const sourceParam =
    sp.source === "adobe"
      ? "adobe"
      : (CONNECTORS.find((c) => c.provider === sp.source)?.provider ?? null);
  const query = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const sort =
    sp.sort === "newest" || sp.sort === "oldest" || sp.sort === "status"
      ? sp.sort
      : "impact";
  // Status + rule filtering, counts and pagination all run in Postgres so a
  // large tenant never streams every finding into the page. Active findings are
  // open or acknowledged; resolved is a separate view.
  const statusFilter = includeAllStatuses
    ? undefined
    : showResolved
      ? eq(findings.status, "resolved")
      : inArray(findings.status, ["open", "acknowledged"]);
  // The renewal plan's drill-down scope applies to the list and the chips.
  const scopeWhere = and(
    skuParam
      ? or(
          eq(findings.skuId, skuParam),
          sql`${findings.detail}->'licenses' @> jsonb_build_array(jsonb_build_object('skuId', ${skuParam}::text))`,
          sql`${findings.detail}->'redundantSkuIds' @> jsonb_build_array(${skuParam}::text)`,
        )
      : undefined,
    sourceParam === "adobe"
      ? sql`${findings.rule} like 'adobe%'`
      : sourceParam
        ? sql`${findings.rule} like 'saas%' and ${findings.detail}->>'provider' = ${sourceParam}`
        : undefined,
  );
  // On Free, per-user right-sizing rows are never loaded or searchable; Free
  // sees only the aggregate count and monthly saving in the teaser card.
  const listWhere = and(
    eq(findings.tenantId, ctx.tenant.id),
    statusFilter,
    removalView
      ? inArray(findings.rule, MICROSOFT_REMOVAL_RULES)
      : ruleParam
        ? eq(findings.rule, ruleParam)
        : undefined,
    !canRightSize
      ? notInArray(findings.rule, [...RIGHT_SIZING_RULES])
      : undefined,
    scopeWhere,
    query
      ? or(
          ilike(findings.title, `%${query}%`),
          sql`coalesce(${findings.detail}->>'upn', '') ilike ${`%${query}%`}`,
        )
      : undefined,
  );

  const orderBy =
    sort === "newest"
      ? [desc(findings.firstSeenAt), desc(findings.monthlyImpactCents)]
      : sort === "oldest"
        ? [asc(findings.firstSeenAt), desc(findings.monthlyImpactCents)]
        : sort === "status"
          ? [asc(findings.status), desc(findings.monthlyImpactCents)]
          : [desc(findings.monthlyImpactCents), desc(findings.firstSeenAt)];

  // Give rows with equal impact and timestamps a stable order across pages.
  orderBy.push(asc(findings.id));
  return {
    ruleParam,
    removalView,
    activeRule,
    showResolved,
    skuParam,
    sourceParam,
    query,
    sort,
    canRightSize,
    scopeWhere,
    listWhere,
    orderBy,
  };
}

export function findingExportQuery(
  ctx: Context,
  params: URLSearchParams,
  format: "csv" | "script",
) {
  // The standalone CSV endpoint historically includes resolved findings.
  // Downloads from the page always specify the displayed status.
  const filters = findingQuery(
    ctx,
    Object.fromEntries(params),
    format === "csv" && params.size === 0,
  );
  // Never broaden a malformed export scope to the entire workspace.
  if (
    ["rule", "sku", "source", "show", "q"].some(
      (key) => params.getAll(key).length > 1,
    ) ||
    (params.has("sku") && !filters.skuParam) ||
    (params.has("source") && !filters.sourceParam) ||
    (params.has("rule") && !filters.activeRule) ||
    (params.has("show") &&
      !filters.showResolved &&
      params.get("show") !== "active") ||
    (format === "script" && (filters.showResolved || filters.sourceParam))
  )
    return null;
  return filters;
}
