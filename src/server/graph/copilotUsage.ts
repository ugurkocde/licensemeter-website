import { parseCsv, reportDate } from "./reportCsv";
import type { CopilotUsageRow } from "./types";

const IN_APP_FIELDS = [
  [
    "Microsoft Teams Copilot Last Activity Date",
    "microsoftTeamsCopilotLastActivityDate",
  ],
  ["Word Copilot Last Activity Date", "wordCopilotLastActivityDate"],
  ["Excel Copilot Last Activity Date", "excelCopilotLastActivityDate"],
  [
    "PowerPoint Copilot Last Activity Date",
    "powerPointCopilotLastActivityDate",
  ],
  ["Outlook Copilot Last Activity Date", "outlookCopilotLastActivityDate"],
  ["OneNote Copilot Last Activity Date", "oneNoteCopilotLastActivityDate"],
  ["Loop Copilot Last Activity Date", "loopCopilotLastActivityDate"],
] as const;

const CHAT_FIELDS = [
  ["Copilot Chat Last Activity Date", "copilotChatLastActivityDate"],
  ["Copilot Chat (work) Last Activity Date", "copilotChatWorkLastActivityDate"],
  ["Copilot Chat (web) Last Activity Date", "copilotChatWebLastActivityDate"],
  [
    "Microsoft 365 Copilot Last Activity Date",
    "microsoft365CopilotLastActivityDate",
  ],
  ["Edge Last Activity Date", "edgeLastActivityDate"],
] as const;

type ReportRow = Record<string, string | null | undefined>;

export type CopilotUsageResponse = { value?: ReportRow[] };

const latestDate = (values: (string | null)[]): string | null =>
  values.reduce<string | null>((latest, value) => {
    if (!value || !Number.isFinite(Date.parse(value))) return latest;
    return !latest || Date.parse(value) > Date.parse(latest) ? value : latest;
  }, null);

export function parseCopilotUsage(
  payload: string | CopilotUsageResponse,
): CopilotUsageRow[] {
  const csv = typeof payload === "string";
  let rows: ReportRow[];
  if (csv) {
    const [header = [], ...records] = parseCsv(payload);
    rows = records.map((cells) =>
      Object.fromEntries(header.map((name, index) => [name, cells[index]])),
    );
  } else {
    rows = payload.value ?? [];
  }
  const format = csv ? 0 : 1;
  return rows.flatMap((row) => {
    const userPrincipalName =
      row[csv ? "User Principal Name" : "userPrincipalName"]?.trim();
    if (!userPrincipalName) return [];
    const inAppDates = IN_APP_FIELDS.map((field) => row[field[format]]);
    const hasPerAppSignal = inAppDates.every(
      (value) =>
        value === null ||
        (typeof value === "string" &&
          (value.trim() === "" || Number.isFinite(Date.parse(value)))),
    );
    const inAppLastActivityDate = latestDate(
      inAppDates.map((value) => reportDate(value ?? undefined)),
    );
    const chatLastActivityDate = latestDate(
      CHAT_FIELDS.map((field) => reportDate(row[field[format]] ?? undefined)),
    );
    return [
      {
        userPrincipalName,
        hasPerAppSignal,
        inAppLastActivityDate,
        chatLastActivityDate,
        lastActivityDate: latestDate([
          reportDate(
            row[csv ? "Last Activity Date" : "lastActivityDate"] ?? undefined,
          ),
          inAppLastActivityDate,
          chatLastActivityDate,
        ]),
      },
    ];
  });
}
