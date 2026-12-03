import { notFound } from "next/navigation";

import { BLOG_POSTS, blogPost } from "~/lib/blog";
import { OG_SIZE, renderOgCard } from "~/lib/ogCard";

const IMAGE_ID = "card";

/* Shorter lines, trimmed from the post's own copy, where the first sentence of the
 * description would not fit two lines on the card. */
const SHORT_BENEFIT: Record<string, string> = {
  "software-metering":
    "Shows how many devices have each Intune-deployed Windows app installed and how many started it.",
  "microsoft-365-license-review-before-renewal":
    "Record each agreement with its notice period, and review open findings against the decision deadline.",
};

type Props = { params: Promise<{ slug: string }> };

export const generateStaticParams = () =>
  BLOG_POSTS.map(({ slug }) => ({ slug, __metadata_id__: IMAGE_ID }));

export async function generateImageMetadata({ params }: Props) {
  const post = blogPost((await params).slug);
  if (!post) notFound();

  return [
    { id: IMAGE_ID, size: OG_SIZE, contentType: "image/png", alt: post.title },
  ];
}

export default async function OpenGraphImage({ params }: Props) {
  const post = blogPost((await params).slug);
  if (!post) notFound();

  const [firstSentence = post.description] = post.description.split(
    /(?<=[.!?])\s/,
    1,
  );
  const benefit = SHORT_BENEFIT[post.slug] ?? fitTwoLines(firstSentence);

  return renderOgCard(post.title, benefit);
}

/* About 125 characters fit two lines at the card's benefit size. A longer
 * sentence ends at its last comma that fits, so the card never cuts a word. */
function fitTwoLines(sentence: string): string {
  const max = 125;
  if (sentence.length <= max) return sentence;
  const cut = sentence.lastIndexOf(",", max);
  return cut > 40 ? `${sentence.slice(0, cut)}.` : sentence;
}
