type RightSizeTierValue = "proven" | "usage";

const rightSizeTierOf = (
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

export const RightSizeTier = ({
  detail,
}: {
  detail: Record<string, unknown>;
}) => {
  const tier = rightSizeTierOf(detail);
  if (!tier) return null;
  return (
    <span className={tier === "proven" ? "text-good-text" : "text-gold-text"}>
      {tier === "proven" ? "Proven" : "Usage-based"}
    </span>
  );
};
