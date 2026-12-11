type AlertMessage = {
  title: string;
  workspace: string;
  facts: Array<[label: string, value: string]>;
  findings?: string[];
  action?: { label: string; url: string };
};

type WasteAlert = {
  workspace: string;
  count: number;
  monthly: string;
  findings: Array<{ title: string; monthly: string }>;
  url: string;
};

type ReclaimAlert = {
  workspace: string;
  users: number;
  seats: number;
  monthly: string;
  url: string;
};

const plain = (value: string, max: number) => {
  const chars = Array.from(value.replace(/\s+/gu, " ").trim());
  return chars.length <= max
    ? chars.join("")
    : `${chars.slice(0, max - 1).join("")}…`;
};

const wasteMessage = (alert: WasteAlert): AlertMessage => ({
  title: "New license waste",
  workspace: alert.workspace,
  facts: [
    ["New findings", String(alert.count)],
    ["Estimated monthly waste", alert.monthly],
  ],
  findings: alert.findings
    .slice(0, 5)
    .map(({ title, monthly }) => `${plain(title, 100)} · ${monthly}/month`),
  action: { label: "Open findings", url: alert.url },
});

const reclaimMessage = (alert: ReclaimAlert): AlertMessage => ({
  title: "Reclaim request awaiting approval",
  workspace: alert.workspace,
  facts: [
    ["Users", String(alert.users)],
    ["Seats", String(alert.seats)],
    ["Estimated monthly savings", alert.monthly],
  ],
  action: { label: "Review request", url: alert.url },
});

const testMessage = (workspace: string): AlertMessage => ({
  title: "LicenseMeter test notification",
  workspace,
  facts: [["Webhook", "Connection verified"]],
});

// TextRun does not interpret the Markdown supported by Teams TextBlock.
const teamsPlain = (text: string) => ({
  type: "RichTextBlock",
  inlines: [{ type: "TextRun", text }],
});

const teamsMessage = (message: AlertMessage) => ({
  type: "message",
  attachments: [
    {
      contentType: "application/vnd.microsoft.card.adaptive",
      contentUrl: null,
      content: {
        $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
        type: "AdaptiveCard",
        version: "1.4",
        body: [
          {
            type: "TextBlock",
            text: message.title,
            size: "Medium",
            weight: "Bolder",
            wrap: true,
          },
          teamsPlain(plain(message.workspace, 100)),
          {
            type: "FactSet",
            facts: message.facts.map(([title, value]) => ({ title, value })),
          },
          ...(message.findings ?? []).map(teamsPlain),
        ],
        actions: message.action
          ? [
              {
                type: "Action.OpenUrl",
                title: message.action.label,
                url: message.action.url,
              },
            ]
          : [],
      },
    },
  ],
});

const slackEscape = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

const slackPlain = (value: string, max: number) => ({
  type: "plain_text",
  text: slackEscape(plain(value, max)),
});

const slackMessage = (message: AlertMessage) => ({
  text: `${message.title} · ${slackEscape(plain(message.workspace, 100))}`,
  mrkdwn: false,
  unfurl_links: false,
  unfurl_media: false,
  blocks: [
    { type: "header", text: slackPlain(message.title, 150) },
    {
      type: "section",
      text: slackPlain(message.workspace, 100),
      fields: message.facts.map(([label, value]) => ({
        type: "mrkdwn",
        text: `*${label}*\n${slackEscape(value)}`,
      })),
    },
    ...(message.findings?.length
      ? [
          {
            type: "section",
            text: {
              type: "plain_text",
              text: message.findings
                .map((item) => `• ${slackEscape(item)}`)
                .join("\n"),
            },
          },
        ]
      : []),
    ...(message.action
      ? [
          {
            type: "actions",
            elements: [
              {
                type: "button",
                text: slackPlain(message.action.label, 75),
                url: message.action.url,
              },
            ],
          },
        ]
      : []),
  ],
});

export const teamsWasteCard = (alert: WasteAlert) =>
  teamsMessage(wasteMessage(alert));
export const teamsReclaimCard = (alert: ReclaimAlert) =>
  teamsMessage(reclaimMessage(alert));
export const teamsTestCard = (workspace: string) =>
  teamsMessage(testMessage(workspace));
export const slackWasteBlocks = (alert: WasteAlert) =>
  slackMessage(wasteMessage(alert));
export const slackReclaimBlocks = (alert: ReclaimAlert) =>
  slackMessage(reclaimMessage(alert));
export const slackTestBlocks = (workspace: string) =>
  slackMessage(testMessage(workspace));
