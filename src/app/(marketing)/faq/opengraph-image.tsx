import { OG_SIZE, renderOgCard } from "~/lib/ogCard";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "The questions that come before consent.";

export default function OpenGraphImage() {
  return renderOgCard(
    alt,
    "Write access, mailbox content, data residency, retention, Entra P1, DPA.",
  );
}
