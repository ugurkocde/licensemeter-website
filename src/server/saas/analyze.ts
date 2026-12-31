import {
  COPILOT_INACTIVE_DAYS,
  type WasteFinding,
} from "~/server/waste/engine";
import type { SaasProvider, SaasSeat } from "~/server/types";
import type { EntraIdentity } from "~/server/adobe/analyze";

import { billsPerSeat, productQuantities } from "~/server/waste/spend";
import { CONNECTOR_LABELS } from "~/lib/connectors";

export const saasPriceKey = (provider: SaasProvider, product: string): string =>
  `${provider}:${product}`;

/** Correlate seats with directory identities and flag evidenced inactivity. */
export const analyzeSaasWaste = (
  provider: SaasProvider,
  seats: SaasSeat[],
  entraUsers: EntraIdentity[],
  prices: Record<string, number>,
  opts: { inactiveDays: number; now: Date },
): WasteFinding[] => {
  const label = CONNECTOR_LABELS[provider];
  const priced = billsPerSeat(provider);
  const entraByEmail = new Map(entraUsers.map((u) => [u.upn.toLowerCase(), u]));
  // Without a directory (no Microsoft connection and no CSV import) the leak
  // rules have nothing to correlate against; only the provider's own
  // inactivity signal remains meaningful.
  // GitHub identifies assignees by login, which cannot match directory emails.
  const isGitHub = provider === "github";
  const hasDirectory = !isGitHub && entraUsers.length > 0;
  const inactiveThreshold = isGitHub
    ? COPILOT_INACTIVE_DAYS
    : opts.inactiveDays;
  const findings: WasteFinding[] = [];

  for (const seat of seats) {
    if (seat.status !== "active") continue;
    const email = seat.email.toLowerCase();
    const entra = hasDirectory ? entraByEmail.get(email) : undefined;
    let monthlyImpactCents = 0;
    if (priced) {
      for (const [product, quantity] of productQuantities(
        provider,
        seat.products,
      )) {
        monthlyImpactCents +=
          quantity * (prices[saasPriceKey(provider, product)] ?? 0);
      }
    }
    const detail = {
      upn: seat.email,
      products: seat.products,
      provider,
    };

    if (hasDirectory && entra && !entra.accountEnabled) {
      findings.push({
        dedupeKey: `saas_disabled_in_entra|${provider}:${email}|-`,
        rule: "saas_disabled_in_entra",
        graphUserId: entra.graphId,
        skuId: null,
        title: `${label} seat, user disabled in Entra: ${entra.displayName ?? seat.email}`,
        detail,
        monthlyImpactCents,
      });
    } else if (hasDirectory && !entra) {
      findings.push({
        dedupeKey: `saas_orphaned|${provider}:${email}|-`,
        rule: "saas_orphaned",
        graphUserId: null,
        skuId: null,
        title: `${label} seat without Entra account: ${seat.email}`,
        detail,
        monthlyImpactCents,
      });
    } else {
      const idleSince =
        seat.lastActiveAt ?? (isGitHub ? seat.assignedAt : null);
      if (!idleSince) continue;
      const noRecordedActivity = !seat.lastActiveAt;
      const name = entra?.displayName ?? seat.displayName ?? seat.email;
      const elapsedDays = Math.floor(
        (opts.now.getTime() - idleSince.getTime()) / (24 * 60 * 60 * 1000),
      );
      // Strictly more than the threshold, matching the Microsoft rule and the
      // "more than N days" wording.
      if (elapsedDays > inactiveThreshold) {
        findings.push({
          dedupeKey: `saas_inactive|${provider}:${email}|-`,
          rule: "saas_inactive",
          graphUserId: entra?.graphId ?? null,
          skuId: null,
          title: noRecordedActivity
            ? `${label} seat with no recorded activity, assigned ${elapsedDays} days ago: ${name}`
            : `${label} seat unused for ${elapsedDays} days: ${name}`,
          detail: {
            ...detail,
            inactiveThreshold,
            ...(noRecordedActivity
              ? {
                  noRecordedActivity: true,
                  assignedAt: idleSince.toISOString(),
                  daysSinceAssignment: elapsedDays,
                }
              : {
                  lastActiveAt: idleSince.toISOString(),
                  idleDays: elapsedDays,
                }),
          },
          monthlyImpactCents,
        });
      }
    }
  }

  return findings;
};
