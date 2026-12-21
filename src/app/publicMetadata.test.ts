import type { Metadata } from "next";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", { spy: true });
vi.mock("geist/font/sans", () => ({ GeistSans: {} }));
vi.mock("geist/font/mono", () => ({ GeistMono: {} }));

const hosted = "https://www.licensemeter.com";

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("APP_BASE_URL", "https://licensemeter.com");
  vi.stubEnv("SELF_HOSTED", undefined);
  vi.stubEnv("PUBLIC_SITE_URL", undefined);
});

afterEach(() => vi.unstubAllEnvs());

const jsonLd = (html: string) => {
  const script = /<script type="application\/ld\+json">([^<]+)<\/script>/.exec(
    html,
  );
  return JSON.parse(script![1]!) as { "@graph": Record<string, unknown>[] };
};

function expectSocialCard(
  metadata: Metadata,
  path: string,
  title: string,
  description: string,
) {
  expect(metadata.openGraph).toMatchObject({
    title,
    description,
    url: path,
    siteName: "LicenseMeter",
  });
  expect(metadata.twitter).toMatchObject({
    title,
    description,
    card: "summary_large_image",
    creator: "@ugurkocde",
  });
  if (path === "/") {
    const image = {
      url: "/opengraph-image",
      width: 1200,
      height: 630,
      alt: "They left the company. Their licenses didn't.",
    };
    expect(metadata.openGraph?.images).toEqual([image]);
    expect(metadata.twitter?.images).toEqual([image]);
  } else {
    expect(metadata.openGraph).not.toHaveProperty("images");
    expect(metadata.twitter).not.toHaveProperty("images");
  }
  expect(title.length, path).toBeLessThanOrEqual(70);
  expect(description.length, path).toBeLessThanOrEqual(160);
}

describe("public metadata", () => {
  it("uses the hosted origin for canonicals, hreflang and Open Graph", async () => {
    const { metadata: layout } = await import("./layout");
    const { metadata: germanPricing } =
      await import("./(marketing)/de/pricing/page");
    const { SITE_TITLE, SITE_DESCRIPTION } = await import("~/lib/site");
    const { metadata: home } = await import("./(marketing)/page");

    expect(layout.metadataBase?.origin).toBe(hosted);
    expect(
      new URL(
        germanPricing.alternates!.canonical as string,
        layout.metadataBase!,
      ).href,
    ).toBe(`${hosted}/de/pricing`);
    expect(germanPricing.alternates?.languages).toEqual({
      en: "/pricing",
      de: "/de/pricing",
      "x-default": "/pricing",
    });
    expect(new URL(home.openGraph!.url!, layout.metadataBase!).origin).toBe(
      hosted,
    );
    expectSocialCard(home, "/", SITE_TITLE, SITE_DESCRIPTION);
  });

  it("uses page-specific social metadata on the FAQ", async () => {
    const { metadata } = await import("./(marketing)/faq/page");

    expectSocialCard(
      metadata,
      "/faq",
      "FAQ | LicenseMeter",
      metadata.description!,
    );
  });

  it("uses page-specific social metadata on all waste explainers", async () => {
    const { WASTE_EXPLAINERS } = await import("./(marketing)/waste/content");
    const { generateMetadata } =
      await import("./(marketing)/waste/[slug]/page");

    for (const { slug, metaTitle, metaDescription } of WASTE_EXPLAINERS) {
      const metadata = await generateMetadata({
        params: Promise.resolve({ slug }),
      });
      expect(metadata.title).toBe(metaTitle);
      expectSocialCard(
        metadata,
        `/waste/${slug}`,
        `${metaTitle} | LicenseMeter`.length <= 70
          ? `${metaTitle} | LicenseMeter`
          : metaTitle,
        metaDescription,
      );
    }
  });

  it("uses page-specific social metadata on all blog posts", async () => {
    const { BLOG_POSTS } = await import("~/lib/blog");
    const { generateMetadata } = await import("./(marketing)/blog/[slug]/page");

    for (const post of BLOG_POSTS) {
      const { slug, author } = post;
      const title = post.seoTitle ?? post.title;
      const description = post.seoDescription ?? post.description;
      const metadata = await generateMetadata({
        params: Promise.resolve({ slug }),
      });
      expect(metadata.title).toBe(title);
      expect(metadata.description).toBe(description);
      expectSocialCard(metadata, `/blog/${slug}`, title, description);
      expect(metadata.openGraph).toMatchObject({
        type: "article",
        authors: [author.url],
      });
    }
  });

  it("adds a page-specific title and dimensions to every dynamic card", async () => {
    const { BLOG_POSTS } = await import("~/lib/blog");
    const { WASTE_EXPLAINERS } = await import("./(marketing)/waste/content");
    const blogImages =
      await import("./(marketing)/blog/[slug]/opengraph-image");
    const wasteImages =
      await import("./(marketing)/waste/[slug]/opengraph-image");

    for (const { entries, images } of [
      { entries: BLOG_POSTS, images: blogImages },
      {
        entries: WASTE_EXPLAINERS.map(({ slug, h1: title }) => ({
          slug,
          title,
        })),
        images: wasteImages,
      },
    ]) {
      expect(images.generateStaticParams().map(({ slug }) => slug)).toEqual(
        entries.map(({ slug }) => slug),
      );
      for (const { slug, title } of entries) {
        expect(
          await images.generateImageMetadata({
            params: Promise.resolve({ slug }),
          }),
        ).toEqual([
          expect.objectContaining({
            alt: title,
            contentType: "image/png",
            size: { width: 1200, height: 630 },
          }),
        ]);
      }
    }
  });

  it("uses the public override for discovery files", async () => {
    vi.stubEnv("PUBLIC_SITE_URL", "https://public.example.org/");
    const { default: robots } = await import("./robots");
    const { default: sitemap } = await import("./sitemap");
    const { GET } = await import("./llms.txt/route");

    expect((await robots()).sitemap).toEqual([
      "https://public.example.org/sitemap.xml",
      "https://docs.licensemeter.com/sitemap-index.xml",
    ]);
    expect((await sitemap())[0]?.url).toBe("https://public.example.org");
    expect(await GET().text()).toContain(
      "German version at https://public.example.org/de/pricing",
    );
  });

  it("uses the public override in marketing JSON-LD", async () => {
    vi.stubEnv("PUBLIC_SITE_URL", "https://public.example.org");
    const { default: PricingPage } = await import("./(marketing)/pricing/page");
    const { "@graph": graph } = jsonLd(renderToStaticMarkup(PricingPage()));

    expect(graph).toContainEqual(
      expect.objectContaining({
        "@type": "BreadcrumbList",
        itemListElement: [
          expect.objectContaining({ item: "https://public.example.org" }),
          expect.objectContaining({
            item: "https://public.example.org/pricing",
          }),
        ],
      }),
    );
  });

  it("preserves a custom app origin without the self-hosting flag", async () => {
    vi.stubEnv("APP_BASE_URL", "https://private.example.org");
    const { metadata } = await import("./layout");
    const { default: sitemap } = await import("./sitemap");
    const { GET } = await import("./llms.txt/route");

    expect(metadata.metadataBase?.origin).toBe("https://private.example.org");
    expect((await sitemap())[0]?.url).toBe("https://private.example.org");
    expect(await GET().text()).toContain("(https://private.example.org/)");
  });

  it("keeps self-hosted pages on the app origin and keeps them out of the sitemap", async () => {
    vi.stubEnv("SELF_HOSTED", "true");
    vi.stubEnv("APP_BASE_URL", "https://private.example.org");
    const { connection } = await import("next/server");
    vi.mocked(connection).mockResolvedValue(undefined);
    const { metadata } = await import("./layout");
    const { default: robots } = await import("./robots");
    const { default: sitemap } = await import("./sitemap");
    const { GET } = await import("./llms.txt/route");

    expect(metadata.metadataBase?.origin).toBe("https://private.example.org");
    expect(await sitemap()).toEqual([]);
    expect(await robots()).toEqual({
      rules: { userAgent: "*", disallow: "/" },
    });
    expect(await GET().text()).toContain("(https://private.example.org/)");
  });
});

describe("blog metadata", () => {
  it.each([undefined, "2026-11-08"])(
    "uses actual publication and modification dates when updatedOn is %s",
    async (updatedOn) => {
      const { blogPost } = await import("~/lib/blog");
      const { default: BlogPostPage, generateMetadata } =
        await import("./(marketing)/blog/[slug]/page");
      const slug = "software-metering";
      const post = blogPost(slug)!;
      const originalUpdatedOn = post.updatedOn;
      post.updatedOn = updatedOn;
      try {
        const props = { params: Promise.resolve({ slug }) };
        const metadata = await generateMetadata(props);
        const { "@graph": graph } = jsonLd(
          renderToStaticMarkup(await BlogPostPage(props)),
        );

        expect(metadata.openGraph).toMatchObject({
          url: `/blog/${slug}`,
          publishedTime: post.publishedOn,
          modifiedTime: updatedOn,
        });
        expect(graph).toContainEqual(
          expect.objectContaining({
            "@type": "BlogPosting",
            url: `${hosted}/blog/${slug}`,
            datePublished: post.publishedOn,
            dateModified: updatedOn ?? post.publishedOn,
          }),
        );
      } finally {
        post.updatedOn = originalUpdatedOn;
      }
    },
  );
});
