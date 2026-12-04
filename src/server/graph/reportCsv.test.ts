import { describe, expect, it } from "vitest";

import {
  csvToRecords,
  parseActivationsUserDetail,
  parseActiveUserDetail,
  parseCsv,
  parseM365AppUserDetail,
  parseMailboxUsageDetail,
  reportDate,
} from "./reportCsv";

describe("parseCsv", () => {
  it("parses simple rows", () => {
    expect(parseCsv("a,b,c\n1,2,3")).toEqual([
      ["a", "b", "c"],
      ["1", "2", "3"],
    ]);
  });

  it("handles quoted fields containing commas and newlines", () => {
    const text = 'name,note\n"Doe, Jane","line1\nline2"';
    expect(parseCsv(text)).toEqual([
      ["name", "note"],
      ["Doe, Jane", "line1\nline2"],
    ]);
  });

  it("handles escaped quotes", () => {
    expect(parseCsv('a\n"say ""hi"""')).toEqual([["a"], ['say "hi"']]);
  });

  it("handles CRLF and a UTF-8 BOM", () => {
    expect(parseCsv("﻿a,b\r\n1,2\r\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("drops empty trailing rows", () => {
    expect(parseCsv("a,b\n1,2\n\n  ,\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
});

describe("csvToRecords", () => {
  it("keys rows by header and fills missing cells", () => {
    const records = csvToRecords("A,B,C\n1,2\n");
    expect(records).toEqual([{ A: "1", B: "2", C: "" }]);
  });

  it("returns empty array for empty input", () => {
    expect(csvToRecords("")).toEqual([]);
  });
});

describe("reportDate", () => {
  it("normalizes empty strings to null", () => {
    expect(reportDate("")).toBeNull();
    expect(reportDate("  ")).toBeNull();
    expect(reportDate(undefined)).toBeNull();
    expect(reportDate("2026-05-01")).toBe("2026-05-01");
  });
});

describe("parseActiveUserDetail", () => {
  const parse = (csv: string) =>
    parseActiveUserDetail(new TextEncoder().encode(csv).buffer);
  const header =
    "Report Refresh Date,User Principal Name,Exchange Last Activity Date";

  it("distinguishes an empty body, an unexpected body and a BOM-prefixed header", () => {
    expect(parse("")).toMatchObject({
      rows: [],
      hasHeader: false,
      bodyBytes: 0,
    });
    expect(parse("<html>Unavailable</html>")).toMatchObject({
      rows: [],
      hasHeader: false,
      bodyBytes: 24,
    });
    const headerOnly = "\uFEFF" + header + "\r\n";
    expect(parse(headerOnly)).toEqual({
      rows: [],
      hasHeader: true,
      dataRowCount: 0,
      reportRefreshDate: null,
      bodyBytes: Buffer.byteLength(headerOnly),
    });
  });

  it("keeps the refresh date when the CSV has records but no usable users", () => {
    expect(parse(header + "\n2026-11-21, ,")).toMatchObject({
      rows: [],
      hasHeader: true,
      dataRowCount: 1,
      reportRefreshDate: "2026-11-21",
    });
    expect(
      parse(header + "\nprivate@example.test,,").reportRefreshDate,
    ).toBeNull();
  });

  it("parses normal workload rows alongside the diagnostics", () => {
    expect(
      parse(header + "\n2026-11-21,user@example.test,2026-11-19"),
    ).toMatchObject({
      hasHeader: true,
      dataRowCount: 1,
      reportRefreshDate: "2026-11-21",
      rows: [
        {
          userPrincipalName: "user@example.test",
          exchangeLastActivityDate: "2026-11-19",
        },
      ],
    });
  });
});

describe("right-sizing Graph report parsers", () => {
  const buf = (csv: string) => new TextEncoder().encode(csv).buffer;

  it.each([
    parseActivationsUserDetail,
    parseM365AppUserDetail,
    parseMailboxUsageDetail,
  ])(
    "keeps refresh dates per row and rejects missing or invalid days in %s",
    (parse) => {
      const report = parse(
        buf(
          [
            "Report Refresh Date,User Principal Name",
            "2026-11-21,first@example.test",
            ",second@example.test",
            "2026-02-31,third@example.test",
          ].join("\n"),
        ),
      );
      expect(report.rows.map((row) => row.reportRefreshDate)).toEqual([
        "2026-11-21",
        null,
        null,
      ]);
      expect(report.reportRefreshDate).toBeNull();
    },
  );

  it("parses Office 365 activations including Windows, Mac, and shared computer flags", () => {
    const csv = [
      "Report Refresh Date,User Principal Name,Display Name,Product Type,Last Activated Date,Windows,Mac,Windows 10 Mobile,iOS,Android,Activated On Shared Computer",
      "2026-11-21,alice@example.test,Alice,MICROSOFT 365 APPS FOR ENTERPRISE,2026-10-01,2,1,0,0,0,False",
      "2026-11-21,bob@example.test,Bob,MICROSOFT 365 APPS FOR BUSINESS,,0,0,0,0,0,True",
    ].join("\n");
    const parsed = parseActivationsUserDetail(buf(csv));
    expect(parsed.hasHeader).toBe(true);
    expect(parsed.reportRefreshDate).toBe("2026-11-21");
    expect(parsed.rows).toEqual([
      {
        userPrincipalName: "alice@example.test",
        reportRefreshDate: "2026-11-21",
        productType: "MICROSOFT 365 APPS FOR ENTERPRISE",
        windows: 2,
        mac: 1,
        activatedOnSharedComputer: false,
      },
      {
        userPrincipalName: "bob@example.test",
        reportRefreshDate: "2026-11-21",
        productType: "MICROSOFT 365 APPS FOR BUSINESS",
        windows: 0,
        mac: 0,
        activatedOnSharedComputer: true,
      },
    ]);
  });

  it("keeps blank or nonnumeric activation counts as null while preserving explicit zeros", () => {
    const csv = [
      "Report Refresh Date,User Principal Name,Product Type,Windows,Mac,Activated On Shared Computer",
      "2026-11-21,blank@example.test,MICROSOFT 365 APPS FOR ENTERPRISE,,0,False",
      "2026-11-21,bad@example.test,MICROSOFT 365 APPS FOR ENTERPRISE,0,n/a,False",
      "2026-11-21,zero@example.test,MICROSOFT 365 APPS FOR ENTERPRISE,0,0,False",
    ].join("\n");
    const parsed = parseActivationsUserDetail(buf(csv));
    expect(parsed.rows).toEqual([
      {
        userPrincipalName: "blank@example.test",
        reportRefreshDate: "2026-11-21",
        productType: "MICROSOFT 365 APPS FOR ENTERPRISE",
        windows: null,
        mac: 0,
        activatedOnSharedComputer: false,
      },
      {
        userPrincipalName: "bad@example.test",
        reportRefreshDate: "2026-11-21",
        productType: "MICROSOFT 365 APPS FOR ENTERPRISE",
        windows: 0,
        mac: null,
        activatedOnSharedComputer: false,
      },
      {
        userPrincipalName: "zero@example.test",
        reportRefreshDate: "2026-11-21",
        productType: "MICROSOFT 365 APPS FOR ENTERPRISE",
        windows: 0,
        mac: 0,
        activatedOnSharedComputer: false,
      },
    ]);
  });

  it("parses M365 app user detail for desktop usage across platform and app columns", () => {
    const csv = [
      "Report Refresh Date,User Principal Name,Last Activity Date,Windows,Mac,Mobile,Web,Outlook (Windows),Word (Windows),Excel (Mac)",
      "2026-11-21,webonly@example.test,2026-11-20,No,No,Yes,Yes,No,No,No",
      "2026-11-21,macuser@example.test,2026-11-19,No,No,No,Yes,No,No,Yes",
      "2026-11-21,unknown@example.test,2026-11-18,,,No,Yes,,,",
    ].join("\n");
    const parsed = parseM365AppUserDetail(buf(csv));
    expect(parsed.rows).toEqual([
      {
        userPrincipalName: "webonly@example.test",
        reportRefreshDate: "2026-11-21",
        desktopAppUse: false,
        lastActivityDate: "2026-11-20",
      },
      {
        userPrincipalName: "macuser@example.test",
        reportRefreshDate: "2026-11-21",
        desktopAppUse: true,
        lastActivityDate: "2026-11-19",
      },
      {
        userPrincipalName: "unknown@example.test",
        reportRefreshDate: "2026-11-21",
        desktopAppUse: null,
        lastActivityDate: "2026-11-18",
      },
    ]);
  });

  it("parses mailbox usage detail when Recipient Type column is present, keeping empty cells as null", () => {
    const csv = [
      "Report Refresh Date,User Principal Name,Storage Used (Byte),Has Archive,Recipient Type",
      "2026-11-21,alice@example.test,5368709120,False,User",
      "2026-11-21,shared@example.test,1073741824,True,Shared",
      "2026-11-21,no-type@example.test,1048576,False,",
    ].join("\n");
    const parsed = parseMailboxUsageDetail(buf(csv));
    expect(parsed.rows).toEqual([
      {
        userPrincipalName: "alice@example.test",
        reportRefreshDate: "2026-11-21",
        storageUsedBytes: 5_368_709_120,
        hasArchive: false,
        recipientType: "User",
      },
      {
        userPrincipalName: "shared@example.test",
        reportRefreshDate: "2026-11-21",
        storageUsedBytes: 1_073_741_824,
        hasArchive: true,
        recipientType: "Shared",
      },
      {
        userPrincipalName: "no-type@example.test",
        reportRefreshDate: "2026-11-21",
        storageUsedBytes: 1_048_576,
        hasArchive: false,
        recipientType: null,
      },
    ]);
  });

  it("records recipientType as unreported when the Recipient Type column is absent from the CSV header", () => {
    const csv = [
      "Report Refresh Date,User Principal Name,Storage Used (Byte),Has Archive",
      "2026-11-21,alice@example.test,5368709120,False",
    ].join("\n");
    const parsed = parseMailboxUsageDetail(buf(csv));
    expect(parsed.rows).toEqual([
      {
        userPrincipalName: "alice@example.test",
        reportRefreshDate: "2026-11-21",
        storageUsedBytes: 5_368_709_120,
        hasArchive: false,
        recipientType: "unreported",
      },
    ]);
  });
});
