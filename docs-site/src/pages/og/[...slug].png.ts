import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import { Resvg } from "@resvg/resvg-js";
import type { APIRoute, GetStaticPaths } from "astro";
import { getCollection } from "astro:content";
import satori from "satori";

import { ogCard } from "../../lib/ogCard";
import { OG_SIZE, ogImageSlug } from "../../lib/ogMetadata";

const require = createRequire(import.meta.url);
const font = readFile(
  require.resolve("@fontsource/geist/files/geist-latin-400-normal.woff"),
);

export const getStaticPaths = (async () => {
  const entries = await getCollection("docs", ({ data }) => !data.draft);

  const paths = entries.map(({ id, data }) => ({
    params: { slug: ogImageSlug(id) },
    props: { title: data.title, description: data.description ?? "" },
  }));

  if (!paths.some(({ params }) => params.slug === "404")) {
    paths.push({
      params: { slug: "404" },
      props: {
        title: "404",
        description:
          "Page not found. Check the URL or try using the search bar.",
      },
    });
  }

  return paths;
}) satisfies GetStaticPaths;

export const GET: APIRoute<
  Awaited<ReturnType<typeof getStaticPaths>>[number]["props"]
> = async ({ props: { title, description } }) => {
  const svg = await satori(ogCard(title, description), {
    ...OG_SIZE,
    fonts: [{ name: "Geist", data: await font, weight: 400 }],
  });

  const png = new Resvg(svg).render().asPng();

  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png" },
  });
};
