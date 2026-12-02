import { AnnouncementBanner } from "~/components/AnnouncementBanner";
import { MarketingFooter } from "~/components/MarketingFooter";
import { MarketingLanguageSync } from "~/components/MarketingLanguageSync";

export function PreviewFrame({
  children,
  current = false,
  afterFooter,
}: {
  children: React.ReactNode;
  current?: boolean;
  afterFooter?: React.ReactNode;
}) {
  return (
    <div className={`bg-canvas-deep min-h-screen ${current ? "" : "hp-theme"}`}>
      <a
        href="#content"
        className="focus:border-ink focus:bg-canvas focus:text-ink sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:border focus:px-4 focus:py-2 focus:text-sm focus:font-medium"
      >
        Skip to content
      </a>
      {current && <AnnouncementBanner />}
      <div className="px-2 py-3 sm:p-5 lg:p-7">
        <div
          className={`marketing-frame relative mx-auto max-w-[1600px] rounded-[24px] border sm:rounded-[32px] ${current ? "border-white bg-white" : "border-line bg-card"}`}
        >
          <MarketingLanguageSync />
          {children}
          <MarketingFooter year={new Date().getFullYear()} />
          {afterFooter}
        </div>
      </div>
    </div>
  );
}
