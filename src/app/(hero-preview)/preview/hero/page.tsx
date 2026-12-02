import Link from "next/link";
import { PreviewFrame } from "./PreviewFrame";
import { previewMetadata, variantIds, variants } from "./variants";
import "./preview.css";

export const metadata = { ...previewMetadata, title: "Homepage previews" };

export default function PreviewIndex() {
  return (
    <PreviewFrame>
      <main id="content" className="mx-auto max-w-3xl px-5 py-14 sm:py-20">
        <h1 className="text-4xl font-semibold tracking-tight text-balance">
          Homepage previews
        </h1>
        <ul className="divide-line mt-7 divide-y">
          {variantIds.map((id) => {
            const variant = variants[id];
            return (
              <li key={id} className="py-2 pb-4">
                <Link
                  href={`/preview/hero/${id}`}
                  className="text-brand-text inline-flex min-h-11 items-center font-medium underline underline-offset-4"
                >
                  {id === "current" || id === "hybrid"
                    ? variant.title
                    : `${variant.label}. ${variant.title}`}
                </Link>
                <p className="text-ink-soft text-pretty">{variant.detail}</p>
                {variant.references.length > 0 && (
                  <div className="text-ink-soft flex flex-wrap items-center gap-x-3 text-sm">
                    <span>Inspired by</span>
                    {variant.references.map(([name, slug]) => (
                      <a
                        key={slug}
                        href={`https://www.details.so/inspo/${slug}`}
                        className="inline-flex min-h-11 items-center underline underline-offset-4"
                      >
                        {name}
                      </a>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </main>
    </PreviewFrame>
  );
}
