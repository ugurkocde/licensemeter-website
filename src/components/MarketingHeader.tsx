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
        <BrandHomeLink homeUrl={publicSiteUrl()} className="marketing-brand">
          <BrandMark size={23} />
          <span>
            License<span className="text-brand-text">Meter</span>
          </span>
        </BrandHomeLink>
        <MarketingNav />
        <div className="flex shrink-0 items-center gap-2 sm:gap-4">
          <div className="hidden lg:block">
            <ChangelogBell />
          </div>
          <HeaderAuthCta />
          <div className="lg:hidden">
            <MarketingMobileNav />
          </div>
        </div>
      </div>
    </header>
  );
}
