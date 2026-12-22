import type { BlogPost, Inline } from "~/lib/blog";

export type FaqEntry = { question: string; answer: string };

/** An inline run as plain text: links keep their label, bold keeps its text. */
const plain = (inlines: Inline[]): string =>
  inlines
    .map((i) => (typeof i === "string" ? i : "strong" in i ? i.strong : i.text))
    .join("")
    .replace(/\s+/g, " ")
    .trim();

/**
 * The questions and answers of a post's "Frequently asked questions" section,
 * read from the same blocks the page renders so the FAQPage markup can never
 * differ from the visible text. The section is the list that follows the h2
 * with id "faq"; each item starts with the question in bold.
 */
export const blogFaqEntries = (post: BlogPost): FaqEntry[] => {
  const at = post.body.findIndex((b) => b.type === "h2" && b.id === "faq");
  const list = at < 0 ? undefined : post.body[at + 1];
  if (list?.type !== "list") return [];
  return list.items.flatMap((item) => {
    const [first, ...rest] = item;
    if (!first || typeof first === "string" || !("strong" in first)) return [];
    const question = first.strong.trim();
    const answer = plain(rest);
    return question && answer ? [{ question, answer }] : [];
  });
};

/** The schema.org FAQPage node for a post, or undefined without a FAQ. */
export const blogFaqPage = (post: BlogPost, url: string) => {
  const entries = blogFaqEntries(post);
  if (entries.length === 0) return undefined;
  return {
    "@type": "FAQPage",
    "@id": `${url}#faq`,
    url,
    inLanguage: "en",
    mainEntity: entries.map((e) => ({
      "@type": "Question",
      name: e.question,
      acceptedAnswer: { "@type": "Answer", text: e.answer },
    })),
  };
};
