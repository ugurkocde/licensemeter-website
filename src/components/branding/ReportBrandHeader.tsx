import { brandBand, type ReportBranding } from "~/server/report/brandStyle";

export function ReportBrandHeader({
  branding,
}: {
  branding: ReportBranding | null;
}) {
  const name = branding?.name?.trim();
  return (
    <div
      className="flex flex-wrap items-center gap-3 border-b-2 pb-3"
      style={{ borderColor: brandBand(branding?.color ?? null).background }}
    >
      {branding?.logo && (
        // eslint-disable-next-line @next/next/no-img-element -- Uploaded data URL.
        <img
          src={branding.logo}
          alt={branding.name ? "" : "Brand logo"}
          className="h-9 max-w-36 object-contain object-left"
        />
      )}
      <span className="min-w-0 font-medium wrap-anywhere">
        {name?.length ? name : "LicenseMeter"}
      </span>
    </div>
  );
}
