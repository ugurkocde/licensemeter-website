import { BrandHomeLink } from "~/components/BrandHomeLink";
import { BrandMark } from "~/components/BrandMark";
import { ChangelogBell } from "~/components/changelog/ChangelogBell";
import { HeaderAuthCta } from "~/components/HeaderAuthCta";
import { MarketingNav } from "~/components/MarketingNav";
import { publicSiteUrl } from "~/env";

export function MarketingHeader() {
  return (
    <header className="marketing-header border-line relative z-30 mx-3 mt-3 flex max-w-6xl flex-nowrap items-center justify-between gap-x-1.5 rounded-2xl border bg-white/95 px-2.5 py-3 shadow-[0_3px_14px_-8px_rgba(20,30,40,0.2)] min-[360px]:gap-x-2 min-[360px]:px-4 sm:mx-6 sm:mt-5 sm:gap-x-6 sm:px-6 sm:py-4 xl:mx-auto">
      <BrandHomeLink
        homeUrl={publicSiteUrl()}
        className="font-display flex shrink-0 items-center gap-2 text-base tracking-tight min-[360px]:gap-2.5 min-[360px]:text-lg sm:text-xl"
      >
        <BrandMark size={22} />
        <span>
          License<span className="text-brand-text">Meter</span>
        </span>
      </BrandHomeLink>
      <div className="flex shrink-0 items-center gap-1 min-[360px]:gap-1.5 sm:gap-5">
        <MarketingNav />
        <ChangelogBell className="-mx-3 min-[360px]:-mx-2.5 sm:mr-0 sm:-ml-2" />
        <HeaderAuthCta />
      </div>
    </header>
  );
}
