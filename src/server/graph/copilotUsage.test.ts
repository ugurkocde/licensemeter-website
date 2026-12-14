import { describe, expect, it } from "vitest";
import { parseCopilotUsage } from "./copilotUsage";

describe("parseCopilotUsage", () => {
  it("uses the latest in-app dates and Chat entry points from CSV", () => {
    const csv = [
      "User Principal Name,Last Activity Date,Microsoft Teams Copilot Last Activity Date,Word Copilot Last Activity Date,Excel Copilot Last Activity Date,PowerPoint Copilot Last Activity Date,Outlook Copilot Last Activity Date,OneNote Copilot Last Activity Date,Loop Copilot Last Activity Date,Copilot Chat Last Activity Date,Copilot Chat (work) Last Activity Date,Copilot Chat (web) Last Activity Date,Microsoft 365 Copilot Last Activity Date,Edge Last Activity Date",
      "sample@example.test,2026-01-03,2026-01-02,,2026-01-04,,,,,2026-01-03,2026-01-05,2026-01-07,2026-01-06,2026-01-08",
    ].join("\n");
    expect(parseCopilotUsage(csv)).toEqual([
      {
        userPrincipalName: "sample@example.test",
        hasPerAppSignal: true,
        lastActivityDate: "2026-01-08",
        chatLastActivityDate: "2026-01-08",
        inAppLastActivityDate: "2026-01-04",
      },
    ]);
  });

  it("distinguishes blank JSON fields from missing fields", () => {
    const reportRow = {
      userPrincipalName: "sample@example.test",
      lastActivityDate: "2026-01-03",
      microsoftTeamsCopilotLastActivityDate: "",
      wordCopilotLastActivityDate: "",
      excelCopilotLastActivityDate: null,
      powerPointCopilotLastActivityDate: "",
      outlookCopilotLastActivityDate: "",
      oneNoteCopilotLastActivityDate: "",
      loopCopilotLastActivityDate: "",
      copilotChatLastActivityDate: "2026-01-03",
    };
    expect(parseCopilotUsage({ value: [reportRow] })[0]).toMatchObject({
      hasPerAppSignal: true,
      inAppLastActivityDate: null,
      chatLastActivityDate: "2026-01-03",
    });
    expect(
      parseCopilotUsage({
        value: [{ ...reportRow, loopCopilotLastActivityDate: undefined }],
      })[0],
    ).toMatchObject({
      hasPerAppSignal: false,
    });
    expect(
      parseCopilotUsage(
        "User Principal Name,Last Activity Date\nsample@example.test,2026-01-03",
      )[0],
    ).toMatchObject({
      hasPerAppSignal: false,
      lastActivityDate: "2026-01-03",
    });
  });
});
