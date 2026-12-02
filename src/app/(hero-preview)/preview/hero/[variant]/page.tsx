import { notFound } from "next/navigation";
import { MarketingHeader } from "~/components/MarketingHeader";
import { LandingSections } from "~/components/landing/LandingSections";
import { OrbitHero } from "~/components/landing/OrbitHero";
import { HeroNavA } from "~/components/landing/variants/HeroNavA";
import { HeroNavB } from "~/components/landing/variants/HeroNavB";
import { HeroNavC } from "~/components/landing/variants/HeroNavC";
import { HeroNavD } from "~/components/landing/variants/HeroNavD";
import { HeroNavHybrid } from "~/components/landing/variants/HeroNavHybrid";
import { PreviewNav } from "~/components/landing/variants/PreviewNav";
import {
  isDemoMode,
  reverseTrialEnabled,
  signInEnabled,
  signInPath,
} from "~/env";
import {
  previewMetadata,
  type Variant,
  variantIds,
  variants,
} from "../variants";

const heroes = {
  current: OrbitHero,
  a: HeroNavA,
  b: HeroNavB,
  c: HeroNavC,
  d: HeroNavD,
  hybrid: HeroNavHybrid,
};

export const dynamicParams = false;
export const generateStaticParams = () =>
  variantIds.map((variant) => ({ variant }));

export async function generateMetadata({
  params,
}: {
  params: Promise<{ variant: string }>;
}) {
  const { variant } = await params;
  if (!Object.hasOwn(variants, variant)) notFound();
  return {
    ...previewMetadata,
    title:
      variant === "hybrid"
        ? variants.hybrid.title
        : `${variants[variant as Variant].title} preview`,
    ...(variant === "hybrid" ? { description: variants.hybrid.detail } : {}),
  };
}

export default async function HeroPreview({
  params,
}: {
  params: Promise<{ variant: string }>;
}) {
  const { variant } = await params;
  if (!Object.hasOwn(heroes, variant)) notFound();
  const id = variant as Variant;
  const Hero = heroes[id];
  const action = {
    signInEnabled: signInEnabled(),
    signInHref: signInPath(),
    demoEnabled: isDemoMode(),
  };

  return (
    <>
      {id === "current" ? (
        <MarketingHeader />
      ) : (
        <PreviewNav variant={id === "hybrid" ? "a" : id} />
      )}
      <main id="content">
        <Hero {...action} />
        <LandingSections {...action} reverseTrial={reverseTrialEnabled()} />
      </main>
    </>
  );
}
