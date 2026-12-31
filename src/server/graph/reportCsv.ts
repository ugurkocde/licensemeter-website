import type {
  ActivationReportRow,
  ActivationsReport,
  ActiveUserDetailReport,
  M365AppUsageReport,
  M365AppUsageRow,
  MailboxUsageReport,
  MailboxUsageRow,
} from "./types";

/**
 * Minimal CSV parser for Microsoft Graph usage report downloads.
 * Handles quoted fields, escaped quotes, embedded commas/newlines, CRLF, BOM.
 */

export const parseCsv = (
  text: string,
  onUnclosedQuote?: () => void,
  delimiter = ",",
): string[][] => {
  const input = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (inQuotes) onUnclosedQuote?.();
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Drop fully empty trailing rows.
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
};

/** First row becomes the header; remaining rows become header-keyed records. */
const recordsFromRows = ([header, ...rows]: string[][]): Record<
  string,
  string
>[] => {
  if (!header) return [];
  return rows.map((cells) => {
    const record: Record<string, string> = {};
    header.forEach((name, i) => {
      record[name] = cells[i] ?? "";
    });
    return record;
  });
};

export const csvToRecords = (text: string): Record<string, string>[] =>
  recordsFromRows(parseCsv(text));

/** Empty strings in report date columns mean "never"; normalize to null. */
export const reportDate = (value: string | undefined): string | null => {
  const v = value?.trim();
  if (!v) return null;
  return v;
};

/** Read the report once and keep only non-identifying metadata for diagnostics. */
export const parseActiveUserDetail = (
  body: ArrayBuffer,
): ActiveUserDetailReport => {
  const csv = parseCsv(new TextDecoder().decode(body));
  const hasHeader = csv[0]?.includes("User Principal Name") ?? false;
  const records = hasHeader ? recordsFromRows(csv) : [];
  const reportRefreshDate =
    records
      .map((r) => r["Report Refresh Date"]?.trim())
      .find((date) => date && /^\d{4}-\d{2}-\d{2}$/.test(date)) ?? null;
  return {
    hasHeader,
    dataRowCount: records.length,
    reportRefreshDate,
    bodyBytes: body.byteLength,
    rows: records
      .filter((r) => r["User Principal Name"]?.trim())
      .map((r) => ({
        userPrincipalName: r["User Principal Name"]!.trim(),
        exchangeLastActivityDate: reportDate(r["Exchange Last Activity Date"]),
        oneDriveLastActivityDate: reportDate(r["OneDrive Last Activity Date"]),
        sharePointLastActivityDate: reportDate(
          r["SharePoint Last Activity Date"],
        ),
        teamsLastActivityDate: reportDate(r["Teams Last Activity Date"]),
      })),
  };
};

const parseRefreshDate = (record: Record<string, string>): string | null => {
  const value = record["Report Refresh Date"]?.trim();
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
    ? value
    : null;
};

const refreshDateOf = (records: Record<string, string>[]): string | null => {
  let earliest: string | null = null;
  for (const record of records) {
    const date = parseRefreshDate(record);
    if (!date) return null;
    if (!earliest || date < earliest) earliest = date;
  }
  return earliest;
};

const reportBool = (value: string | undefined): boolean | null => {
  const v = value?.trim().toLowerCase();
  if (!v) return null;
  if (v === "yes" || v === "true" || v === "1") return true;
  if (v === "no" || v === "false" || v === "0") return false;
  return null;
};

const reportNonNegInt = (value: string | undefined): number | null => {
  const v = value?.trim();
  if (!v || !/^\d+$/.test(v)) return null;
  const n = Number(v);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
};

/** Parse getOffice365ActivationsUserDetail CSV into per-product activation rows. */
export const parseActivationsUserDetail = (
  body: ArrayBuffer,
): ActivationsReport => {
  const csv = parseCsv(new TextDecoder().decode(body));
  const hasHeader = csv[0]?.includes("User Principal Name") ?? false;
  const records = hasHeader ? recordsFromRows(csv) : [];
  const rows: ActivationReportRow[] = records
    .filter((r) => r["User Principal Name"]?.trim())
    .map((r) => ({
      userPrincipalName: r["User Principal Name"]!.trim(),
      reportRefreshDate: parseRefreshDate(r),
      productType: r["Product Type"]?.trim() ?? "",
      windows: reportNonNegInt(r.Windows),
      mac: reportNonNegInt(r.Mac),
      activatedOnSharedComputer:
        reportBool(r["Activated On Shared Computer"]) === true,
    }));
  return {
    hasHeader,
    dataRowCount: records.length,
    reportRefreshDate: refreshDateOf(records),
    rows,
  };
};

/** Parse getM365AppUserDetail(period='D90') CSV into per-user desktop-app flags. */
export const parseM365AppUserDetail = (
  body: ArrayBuffer,
): M365AppUsageReport => {
  const csv = parseCsv(new TextDecoder().decode(body));
  const header = csv[0] ?? [];
  const hasHeader = header.includes("User Principal Name");
  const records = hasHeader ? recordsFromRows(csv) : [];
  const desktopAppColumns = header.filter(
    (col) => /\(Windows\)$/i.test(col) || /\(Mac\)$/i.test(col),
  );
  const rows: M365AppUsageRow[] = records
    .filter((r) => r["User Principal Name"]?.trim())
    .map((r) => {
      const windows = reportBool(r.Windows);
      const mac = reportBool(r.Mac);
      const appDesktopFlags = desktopAppColumns.map((col) =>
        reportBool(r[col]),
      );
      const anyDesktop =
        windows === true ||
        mac === true ||
        appDesktopFlags.some((flag) => flag === true);
      const confirmedNone = windows === false && mac === false && !anyDesktop;
      return {
        userPrincipalName: r["User Principal Name"]!.trim(),
        reportRefreshDate: parseRefreshDate(r),
        desktopAppUse: anyDesktop ? true : confirmedNone ? false : null,
        lastActivityDate: reportDate(r["Last Activity Date"]),
      };
    });
  return {
    hasHeader,
    dataRowCount: records.length,
    reportRefreshDate: refreshDateOf(records),
    rows,
  };
};

/** Parse getMailboxUsageDetail(period='D7') CSV into per-user mailbox metadata. */
export const parseMailboxUsageDetail = (
  body: ArrayBuffer,
): MailboxUsageReport => {
  const csv = parseCsv(new TextDecoder().decode(body));
  const header = csv[0] ?? [];
  const hasHeader = header.includes("User Principal Name");
  const hasRecipientTypeColumn = header.includes("Recipient Type");
  const records = hasHeader ? recordsFromRows(csv) : [];
  const rows: MailboxUsageRow[] = records
    .filter((r) => r["User Principal Name"]?.trim())
    .map((r) => {
      const recipient = r["Recipient Type"]?.trim();
      return {
        userPrincipalName: r["User Principal Name"]!.trim(),
        reportRefreshDate: parseRefreshDate(r),
        storageUsedBytes: reportNonNegInt(r["Storage Used (Byte)"]),
        hasArchive: reportBool(r["Has Archive"]),
        recipientType: hasRecipientTypeColumn
          ? recipient && recipient.length > 0
            ? recipient
            : null
          : "unreported",
      };
    });
  return {
    hasHeader,
    dataRowCount: records.length,
    reportRefreshDate: refreshDateOf(records),
    rows,
  };
};
