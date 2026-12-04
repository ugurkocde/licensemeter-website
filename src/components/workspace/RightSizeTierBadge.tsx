import { PILL_BASE } from "~/components/ui";

export type RightSizeTierValue = "proven" | "usage";

export const rightSizeTierOf = (
  detail: Record<string, unknown>,
): RightSizeTierValue | null =>
  detail.tier === "proven" || detail.tier === "usage" ? detail.tier : null;

export const rightSizeTierExplanation = (
  detail: Record<string, unknown>,
): string | null => {
  const tier = rightSizeTierOf(detail);
  if (tier === "proven") return "Features already switched off";
  if (tier === "usage") {
    return detail.usageKind === "e5_capabilities"
      ? "Based on your feature statement"
      : "Based on 90 days of usage";
  }
  return null;
};

/** Green "Proven" / amber "Usage-based" confidence badge for right_size findings. */
export const RightSizeTierBadge = ({
  detail,
}: {
  detail: Record<string, unknown>;
}) => {
  const tier = rightSizeTierOf(detail);
  if (!tier) return null;
  return (
    <span
      className={`${PILL_BASE} ${
        tier === "proven"
          ? "bg-good-soft text-good-text"
          : "bg-gold-soft text-gold-text"
      }`}
    >
      {tier === "proven" ? "Proven" : "Usage-based"}
    </span>
  );
};
