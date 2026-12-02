import { PreviewFrame } from "../PreviewFrame";
import { PreviewSwitcher } from "../PreviewSwitcher";
import "../preview.css";

export default async function HeroVariantLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ variant: string }>;
}) {
  const { variant } = await params;
  return (
    <PreviewFrame
      current={variant === "current"}
      afterFooter={<PreviewSwitcher active={variant} />}
    >
      {children}
    </PreviewFrame>
  );
}
