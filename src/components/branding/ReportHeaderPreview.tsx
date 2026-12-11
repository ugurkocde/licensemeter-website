import { ReportBrandHeader } from "./ReportBrandHeader";
import type { ReportBranding } from "~/server/report/brandStyle";

export function ReportHeaderPreview({
  branding,
  workspaceName,
}: {
  branding: ReportBranding;
  workspaceName: string;
}) {
  return (
    <figure className="border-line bg-card rounded-xl border p-4">
      <ReportBrandHeader branding={branding} />
      <p className="font-display mt-3 text-xl font-medium tracking-tight">
        Monthly savings report
      </p>
      <p className="text-ink-soft mt-1 text-sm wrap-anywhere">
        {workspaceName}
      </p>
      {branding.footer?.trim() && (
        <p className="text-ink-soft border-line mt-5 border-t pt-3 text-sm wrap-anywhere whitespace-pre-wrap">
          {branding.footer.trim()}
        </p>
      )}
      <figcaption className="text-ink-faint mt-4 text-xs">
        Savings report preview
      </figcaption>
    </figure>
  );
}
