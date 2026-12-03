import { defineRouteMiddleware } from "@astrojs/starlight/route-data";

import { OG_SIZE, ogImageSlug } from "./lib/ogMetadata";

export const onRequest = defineRouteMiddleware(({ locals, site }) => {
  const { id, head } = locals.starlightRoute;
  const slug = ogImageSlug(id);
  const image = new URL(`/og/${slug}.png`, site).href;

  const openGraph = (property: string) =>
    head.find(
      ({ tag, attrs }) => tag === "meta" && attrs?.property === property,
    )?.attrs?.content ?? "";

  head.push(
    { tag: "meta", attrs: { property: "og:image", content: image } },
    { tag: "meta", attrs: { property: "og:image:type", content: "image/png" } },
    {
      tag: "meta",
      attrs: { property: "og:image:width", content: String(OG_SIZE.width) },
    },
    {
      tag: "meta",
      attrs: { property: "og:image:height", content: String(OG_SIZE.height) },
    },
    { tag: "meta", attrs: { name: "twitter:image", content: image } },
    {
      tag: "meta",
      attrs: { name: "twitter:title", content: openGraph("og:title") },
    },
    {
      tag: "meta",
      attrs: {
        name: "twitter:description",
        content: openGraph("og:description"),
      },
    },
  );
});
