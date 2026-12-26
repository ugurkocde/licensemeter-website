import { DemoBookingProvider } from "~/components/demo/DemoBooking";
import { MarketingHeader } from "~/components/MarketingHeader";
import { AnnouncementBanner } from "~/components/AnnouncementBanner";
import { MarketingFooter } from "~/components/MarketingFooter";
import { MarketingLanguageSync } from "~/components/MarketingLanguageSync";

/*
 * No request-time reads here (cookies, headers): session and route-locale
 * behavior is resolved client-side so marketing pages remain statically
 * rendered and CDN-cacheable.
 */
export default function MarketingLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="bg-canvas-deep min-h-screen">
      {/* Skip link first, so it stays the first stop for keyboard users. */}
      <a
        href="#content"
        className="focus:border-ink focus:bg-canvas focus:text-ink sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:border focus:px-4 focus:py-2 focus:text-sm focus:font-medium"
      >
        Skip to content
      </a>
      <AnnouncementBanner />
      <div className="marketing-inset px-2 py-3 sm:p-5 lg:p-7">
        <div className="marketing-frame relative mx-auto max-w-[1600px] rounded-[24px] border border-white bg-white sm:rounded-[32px]">
          <MarketingLanguageSync />
          <DemoBookingProvider>
            <MarketingHeader />

            <div id="content">{children}</div>
          </DemoBookingProvider>
          <MarketingFooter year={new Date().getFullYear()} />
        </div>
      </div>
    </div>
  );
}
