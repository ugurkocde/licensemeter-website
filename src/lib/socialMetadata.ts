import type { Metadata } from "next";

export const OG_SIZE = { width: 1200, height: 630 };
export const HOME_OG_TITLE = "They left the company. Their licenses didn't.";

type ArticleMetadata = {
  type: "article";
  publishedTime?: string;
  modifiedTime?: string;
  authors?: string[];
};

/* The page title with the site suffix, or without it when the suffixed
 * title would pass the 70 characters LinkedIn and X show in a preview. */
export function socialTitle(title: string): string {
  const suffixed = `${title} | LicenseMeter`;
  return suffixed.length <= 70 ? suffixed : title;
}

export function socialMetadata(
  title: string,
  description: string,
  path: string,
  article?: ArticleMetadata,
): Pick<Metadata, "openGraph" | "twitter"> {
  // The home page is in a route group while its image is at the app root.
  // The other pages use their colocated Open Graph image for both platforms.
  const homeImage =
    path === "/"
      ? {
          url: "/opengraph-image",
          ...OG_SIZE,
          alt: HOME_OG_TITLE,
        }
      : undefined;
  return {
    openGraph: {
      ...(article ?? { type: "website" as const }),
      siteName: "LicenseMeter",
      title,
      description,
      url: path,
      ...(homeImage && { images: [homeImage] }),
    },
    twitter: {
      card: "summary_large_image",
      creator: "@ugurkocde",
      ...(homeImage && { images: [homeImage] }),
      title,
      description,
    },
  };
}
