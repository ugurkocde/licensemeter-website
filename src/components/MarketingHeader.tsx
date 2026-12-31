import { BrandHomeLink } from "~/components/BrandHomeLink";
import { BrandMark } from "~/components/BrandMark";
import { ChangelogBell } from "~/components/changelog/ChangelogBell";
import { HeaderAuthCta } from "~/components/HeaderAuthCta";
import { MarketingMobileNav } from "~/components/MarketingMobileNav";
import { MarketingNav } from "~/components/MarketingNav";
import { publicSiteUrl } from "~/env";

export function MarketingHeader() {
  return (
    <header className="marketing-header marketing-design">
      <div className="marketing-shell marketing-header-row">
        <BrandHomeLink
          homeUrl={publicSiteUrl()}
          className="marketing-brand max-[352px]:[&>svg]:hidden"
        >
          <BrandMark size={23} />
          <span>
            License<span className="text-brand-text">Meter</span>
          </span>
        </BrandHomeLink>
        <MarketingNav />
        <div className="flex shrink-0 items-center gap-1 min-[400px]:gap-2 sm:gap-3 xl:gap-4">
          <ChangelogBell showLabel />
          <HeaderAuthCta />
          <div className="lg:hidden">
            <MarketingMobileNav />
          </div>
        </div>
      </div>
    </header>
  );
}
