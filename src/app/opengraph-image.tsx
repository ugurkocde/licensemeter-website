import { OG_SIZE, renderOgCard } from "~/lib/ogCard";
import { HOME_OG_TITLE } from "~/lib/socialMetadata";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = HOME_OG_TITLE;

export default function OpenGraphImage() {
  return renderOgCard(
    alt,
    "Microsoft 365 plus eight SaaS connectors, priced per month. Read-only. EU\u2011hosted.",
  );
}
