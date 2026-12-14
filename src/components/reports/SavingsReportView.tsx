import { ReportBrandHeader } from "~/components/branding/ReportBrandHeader";
import { savingsReportCopy } from "~/lib/savingsReportCopy";
import type { SavingsReportData } from "~/server/report/savingsReport";
import styles from "./savingsPrint.module.css";

export function SavingsReportView({ report }: { report: SavingsReportData }) {
  const copy = savingsReportCopy(report);
  return (
    <article
      className={`${styles.report} border-line bg-card text-ink border p-4 sm:p-8`}
    >
      <ReportBrandHeader branding={report.branding} />
      <h2 className="font-display mt-7 text-4xl font-medium tracking-tight text-balance wrap-anywhere sm:text-5xl">
        {copy.headline}
      </h2>
      <p className="text-ink-soft mt-3 max-w-prose wrap-anywhere">
        {copy.explanation}
      </p>
      <dl className="border-line divide-line mt-7 divide-y border-y">
        {copy.metrics.map(({ amount, label }) => (
          <div
            className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.8fr)] items-baseline gap-3 py-3"
            key={label}
          >
            <dt className="text-ink-soft col-start-2 row-start-1">{label}</dt>
            <dd className="col-start-1 row-start-1 text-lg font-semibold wrap-anywhere tabular-nums">
              {amount}
            </dd>
          </div>
        ))}
      </dl>
      <h3 className="font-display mt-7 text-xl font-medium tracking-tight">
        Top savings actions
      </h3>
      {copy.actions.length === 0 ? (
        <p className="text-ink-soft mt-2">No savings actions in this month.</p>
      ) : (
        <ul className="border-line divide-line mt-2 divide-y border-y">
          {copy.actions.map(({ product, seats, amount }, index) => (
            <li
              className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-3 py-2 text-sm"
              key={index}
            >
              <span className="min-w-0 wrap-anywhere">{product}</span>
              <span className="text-ink-soft">{seats}</span>
              <strong className="tabular-nums">{amount}</strong>
            </li>
          ))}
        </ul>
      )}
      <footer className="text-ink-soft mt-8 text-sm wrap-anywhere whitespace-pre-wrap">
        {report.branding?.footer ?? "Generated with LicenseMeter"}
      </footer>
    </article>
  );
}
