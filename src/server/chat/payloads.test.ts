import { expect, it } from "vitest";

import {
  slackReclaimBlocks,
  slackTestBlocks,
  slackWasteBlocks,
  teamsReclaimCard,
  teamsTestCard,
  teamsWasteCard,
} from "./payloads";

const url =
  "https://example.test/app/reclaim/requests/example?workspace=example";
const reclaim = {
  workspace: "Example <&> *workspace*",
  users: 2,
  seats: 4,
  monthly: "$80",
  url,
  requesterEmail: "requester@example.test",
  userName: "Example requester",
};

it("wraps reclaim in a Teams Adaptive Card with only aggregate facts and the review link", () => {
  const result = teamsReclaimCard(reclaim);
  expect(result).toMatchObject({
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        contentUrl: null,
        content: {
          type: "AdaptiveCard",
          version: "1.4",
          actions: [{ type: "Action.OpenUrl", title: "Review request", url }],
        },
      },
    ],
  });
  expect(result.attachments[0]?.content.body).toContainEqual({
    type: "RichTextBlock",
    inlines: [{ type: "TextRun", text: reclaim.workspace }],
  });
  expect(JSON.stringify(result)).not.toContain(reclaim.requesterEmail);
  expect(JSON.stringify(result)).not.toContain(reclaim.userName);
});

it("builds Slack reclaim blocks with escaped names and a review button", () => {
  const result = slackReclaimBlocks(reclaim);
  expect(result.blocks).toMatchObject([
    { type: "header", text: { type: "plain_text" } },
    {
      type: "section",
      text: { type: "plain_text", text: "Example &lt;&amp;&gt; *workspace*" },
      fields: [
        { text: "*Users*\n2" },
        { text: "*Seats*\n4" },
        { text: "*Estimated monthly savings*\n$80" },
      ],
    },
    {
      type: "actions",
      elements: [{ type: "button", text: { text: "Review request" }, url }],
    },
  ]);
  expect(JSON.stringify(result)).not.toContain(reclaim.requesterEmail);
  expect(JSON.stringify(result)).not.toContain(reclaim.userName);
});

it("limits waste findings and sends tenant text as plain text", () => {
  const alert = {
    workspace: "<@example>",
    count: 6,
    monthly: "$15",
    findings: Array.from({ length: 6 }, (_, index) => ({
      title: index === 5 ? "Sixth finding" : "<!channel> & " + "x".repeat(300),
      monthly: "$3",
    })),
    url: "https://example.test/app/findings?workspace=example",
  };
  const slack = JSON.stringify(slackWasteBlocks(alert));
  const teams = JSON.stringify(teamsWasteCard(alert));
  expect(slack).toContain("&lt;!channel&gt; &amp;");
  expect(slack).toContain("&lt;@example&gt;");
  for (const payload of [slack, teams]) {
    expect(payload).toContain("Open findings");
    expect(payload).toContain(alert.url);
    expect(payload).toContain("…");
    expect(payload).not.toContain("Sixth finding");
    expect(payload).not.toContain("x".repeat(101));
  }
});

it("builds test notifications without a review link", () => {
  expect(teamsTestCard("Example").attachments[0]?.content.actions).toEqual([]);
  expect(slackTestBlocks("Example").blocks.map(({ type }) => type)).toEqual([
    "header",
    "section",
  ]);
});
