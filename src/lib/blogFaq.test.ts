import { describe, expect, it } from "vitest";

import { BLOG_POSTS, SCRIPT_GUIDE_SLUGS, blogPost } from "~/lib/blog";
import { blogFaqEntries, blogFaqPage } from "~/lib/blogFaq";

/** The exact buyer questions the script guides answer. */
const EXACT_QUESTIONS: Record<string, string[]> = {
  "find-inactive-users-microsoft-365": [
    "How do I find Microsoft 365 users with assigned licenses who have been inactive for 90 days?",
    "Get-MgUser last sign-in date for all licensed users, which property do I use and why is it empty?",
    "How do I check if a user has a Microsoft 365 license but has never used it?",
    "Why does the Microsoft 365 admin center show a user as active when they have not signed in for months?",
  ],
  "remove-license-from-disabled-user": [
    "How can I find disabled Microsoft 365 accounts that are still consuming paid licenses?",
    "How do I remove a license from a disabled or offboarded user in Microsoft 365 with PowerShell?",
  ],
  "check-microsoft-365-copilot-usage": [
    "How do I audit assigned Microsoft 365 Copilot licenses and identify people who haven't used Copilot?",
  ],
  "check-microsoft-365-e5-assignments": [
    "How do I check whether my E5 assignments are actually used or if people could move to E3?",
  ],
  "find-unassigned-microsoft-365-licenses": [
    "How can I find unused Microsoft 365 licenses across a tenant and check which ones can be reclaimed?",
  ],
  "shared-mailbox-license": [
    "Do shared mailboxes need a Microsoft 365 license, and how do I find ones that are paying for one?",
  ],
  "find-licensed-guest-users-microsoft-365": [
    "How do I find licensed guest users in Entra ID that are costing money?",
  ],
};

const codeOf = (slug: string): string[] =>
  (blogPost(slug)?.body ?? []).flatMap((b) =>
    b.type === "code" ? [b.code] : [],
  );

describe("blog FAQ markup", () => {
  it("turns every item of every FAQ section into a question", () => {
    for (const post of BLOG_POSTS) {
      const at = post.body.findIndex((b) => b.type === "h2" && b.id === "faq");
      if (at < 0) continue;
      const list = post.body[at + 1];
      expect(list?.type, post.slug).toBe("list");
      if (list?.type !== "list") continue;
      expect(blogFaqEntries(post).length, post.slug).toBe(list.items.length);
    }
  });

  it("builds a FAQPage node with plain-text answers", () => {
    for (const post of BLOG_POSTS) {
      const node = blogFaqPage(post, `https://example.test/blog/${post.slug}`);
      if (!node) continue;
      expect(node["@type"]).toBe("FAQPage");
      for (const q of node.mainEntity) {
        expect(q["@type"]).toBe("Question");
        expect(q.name.length).toBeGreaterThan(10);
        expect(q.acceptedAnswer.text.length).toBeGreaterThan(20);
        expect(q.acceptedAnswer.text).not.toMatch(/\[object|undefined/);
      }
    }
  });

  it("returns nothing for a post without a FAQ", () => {
    const post = { ...BLOG_POSTS[0]!, body: [] };
    expect(blogFaqEntries(post)).toEqual([]);
    expect(blogFaqPage(post, "https://example.test/x")).toBeUndefined();
  });
});

describe("script guides", () => {
  it("exist, are featured and answer the exact buyer questions", () => {
    expect([...SCRIPT_GUIDE_SLUGS].sort()).toEqual(
      Object.keys(EXACT_QUESTIONS).sort(),
    );
    for (const [slug, questions] of Object.entries(EXACT_QUESTIONS)) {
      const post = blogPost(slug);
      expect(post, slug).toBeDefined();
      const asked = blogFaqEntries(post!).map((e) => e.question);
      for (const q of questions) expect(asked, slug).toContain(q);
    }
  });

  it("lead with the answer, then a script, a coverage table and the Free plan", () => {
    for (const slug of SCRIPT_GUIDE_SLUGS) {
      const body = blogPost(slug)!.body;
      expect(body[0]?.type, slug).toBe("p");
      const firstCode = body.findIndex((b) => b.type === "code");
      const firstH2 = body.findIndex((b) => b.type === "h2");
      // Only the script heading and up to two intro paragraphs may come before the code.
      expect(firstCode, slug).toBeGreaterThan(0);
      expect(firstCode, slug).toBeLessThanOrEqual(firstH2 + 3);
      expect(
        body.some((b) => b.type === "table"),
        slug,
      ).toBe(true);
      expect(
        body.some(
          (b) => b.type === "h2" && b.id === "no-script-licensemeter-free",
        ),
        slug,
      ).toBe(true);
    }
  });

  it("state the Free plan facts that match the pricing page", () => {
    for (const slug of SCRIPT_GUIDE_SLUGS) {
      const closing = JSON.stringify(blogPost(slug)!.body);
      expect(closing, slug).toContain("no seat or tenant limit");
      expect(closing, slug).toContain("portfolio view across client tenants");
      expect(closing, slug).toContain("as many tenants as you like");
    }
  });

  it("connect with explicit scopes and use v1.0 cmdlets only", () => {
    for (const slug of SCRIPT_GUIDE_SLUGS) {
      const code = codeOf(slug).join("\n");
      expect(code, slug).toMatch(/Connect-MgGraph -Scopes "[A-Za-z.,"]+/);
      expect(code, slug).not.toMatch(/Mg[A-Za-z]*Beta|\/beta\//);
    }
  });

  it("keep the unassigned, shared mailbox and guest scripts read-only", () => {
    for (const slug of [
      "find-unassigned-microsoft-365-licenses",
      "shared-mailbox-license",
      "find-licensed-guest-users-microsoft-365",
    ]) {
      const code = codeOf(slug).join("\n");
      expect(code, slug).not.toMatch(
        /\b(Set|Remove|Update|New|Add|Revoke)-(Mg|EXO|Mailbox|User)/,
      );
    }
  });
});
