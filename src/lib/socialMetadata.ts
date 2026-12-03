import type { Metadata } from "next";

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
  return {
    openGraph: {
      ...(article ?? { type: "website" as const }),
      siteName: "LicenseMeter",
      title,
      description,
      url: path,
      images: [
        {
          url: "/opengraph-image",
          width: 1200,
          height: 630,
          alt: "LicenseMeter: they left the company, their licenses didn't",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      creator: "@ugurkocde",
      title,
      description,
      images: ["/opengraph-image"],
    },
  };
}
