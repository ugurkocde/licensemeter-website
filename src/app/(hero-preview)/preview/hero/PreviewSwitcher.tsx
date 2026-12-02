import Link from "next/link";
import { variantIds, variants } from "./variants";

export function PreviewSwitcher({ active }: { active: string }) {
  return (
    <nav
      aria-label="Hero previews"
      className="border-line flex flex-wrap items-center justify-center gap-x-4 border-t px-4 py-2 text-sm"
    >
      {variantIds.map((key) => (
        <Link
          key={key}
          href={`/preview/hero/${key}`}
          aria-current={key === active ? "page" : undefined}
          className="text-ink-soft inline-flex min-h-11 min-w-11 items-center justify-center underline-offset-4 hover:underline aria-[current=page]:font-semibold aria-[current=page]:underline"
        >
          {variants[key].label}
        </Link>
      ))}
    </nav>
  );
}
