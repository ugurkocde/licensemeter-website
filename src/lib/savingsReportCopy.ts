import { fmtMoney } from "~/lib/format";
import type { SavingsReportData } from "~/server/report/savingsReport";

const reportDate = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function savingsReportCopy(report: SavingsReportData) {
  const money = (cents: number) => fmtMoney(cents, report.currency);
  return {
    headline: `${money(report.monthCents)} saved in ${report.monthLabel}`,
    explanation: `Monthly license costs removed by verified savings actions for ${report.workspace} in ${report.monthLabel}.`,
    metrics: [
      {
        amount: money(report.toDateCents),
        label: "Saved to date",
      },
      {
        amount: money(report.annualCents),
        label: "Annualized at the current monthly savings rate",
      },
      {
        amount: money(report.wasteCents),
        label: `Remaining monthly waste as of ${reportDate.format(new Date(report.asOf))}`,
      },
    ],
    actions: report.actions.map((action) => ({
      product: action.product,
      seats: `${action.seats} ${action.seats === 1 ? "seat" : "seats"}`,
      amount: money(action.monthlyCents),
    })),
  };
}
