import { notFound } from "next/navigation";

import { OG_SIZE, renderOgCard } from "~/lib/ogCard";

import { WASTE_EXPLAINERS, wasteExplainer } from "../content";

const IMAGE_ID = "card";

type Props = { params: Promise<{ slug: string }> };

export const generateStaticParams = () =>
  WASTE_EXPLAINERS.map(({ slug }) => ({ slug, __metadata_id__: IMAGE_ID }));

export async function generateImageMetadata({ params }: Props) {
  const entry = wasteExplainer((await params).slug);
  if (!entry) notFound();

  return [
    { id: IMAGE_ID, size: OG_SIZE, contentType: "image/png", alt: entry.h1 },
  ];
}

export default async function OpenGraphImage({ params }: Props) {
  const entry = wasteExplainer((await params).slug);
  if (!entry) notFound();

  return renderOgCard(entry.h1, entry.summary);
}
