"use client";

import { ChevronDown, Hash, MessageSquare } from "lucide-react";
import { useState, useTransition } from "react";

import { Button } from "~/components/ui";
import { fmtDateTime } from "~/lib/format";
import {
  removeChatIntegration,
  saveChatIntegration,
  sendChatTest,
} from "~/server/chatAlertActions";
import type { ChatProvider } from "~/server/chat/webhookUrl";

export type ChatDestination = {
  provider: ChatProvider;
  urlHint: string;
  enabled: boolean;
  wasteAlerts: boolean;
  reclaimApprovals: boolean;
  wasteMinMonthlyCents: number | null;
  lastDeliveryAt: Date | null;
  lastDeliveryOk: boolean | null;
  lastDeliveryError: string | null;
};

const DESTINATIONS = [
  {
    provider: "teams",
    name: "Microsoft Teams",
    icon: MessageSquare,
    help: "In Teams Workflows, use the “When a Teams webhook request is received” trigger with Anyone authentication, choose a channel for the card, and copy the webhook URL.",
  },
  {
    provider: "slack",
    name: "Slack",
    icon: Hash,
    help: "Enable Incoming Webhooks in your Slack app, add a webhook for the channel, and copy its URL.",
  },
] as const;

const events = [
  { field: "wasteAlerts", label: "Waste alerts" },
  { field: "reclaimApprovals", label: "Reclaim approvals" },
] as const;

function summary(row: ChatDestination | undefined) {
  if (!row) return "Not connected";
  if (!row.enabled) return "Connected · Paused";
  const active = events
    .filter(({ field }) => row[field])
    .map(({ label }) => label);
  return `Connected · ${active.length ? active.join(", ") : "No alerts selected"}`;
}

function DestinationConfig({
  destination,
  row,
  canEdit,
  currency,
}: {
  destination: (typeof DESTINATIONS)[number];
  row: ChatDestination | undefined;
  canEdit: boolean;
  currency: string;
}) {
  const { provider, help } = destination;
  const [webhook, setWebhook] = useState("");
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [operation, setOperation] = useState<"save" | "remove" | "test">();

  function run(
    action: "save" | "remove" | "test",
    submit: () => ReturnType<typeof sendChatTest>,
  ) {
    setOperation(action);
    setFeedback(null);
    startTransition(async () => {
      try {
        const result = await submit();
        if (result.ok && action !== "test") setWebhook("");
        const success = {
          save: "Settings saved.",
          remove: "Webhook removed.",
          test: "Test notification sent.",
        }[action];
        setFeedback({
          ok: result.ok,
          message: result.ok ? success : result.error,
        });
      } catch {
        setFeedback({
          ok: false,
          message: "Something went wrong. Please try again.",
        });
      }
    });
  }

  const inputStyle =
    "border-line-strong bg-card text-ink focus:border-brand w-full rounded-lg border px-3 py-2 text-sm focus:outline-none";
  return (
    <div className="border-line border-t px-3 py-4 sm:px-4">
      {row && (
        <div className="text-ink-soft mb-3 space-y-1 text-sm">
          <p>
            Saved webhook{" "}
            <span className="text-ink font-mono break-all">{row.urlHint}</span>
          </p>
          {row.lastDeliveryAt && (
            <p className={row.lastDeliveryOk ? "" : "text-danger-text"}>
              {row.lastDeliveryOk
                ? `Last delivered ${fmtDateTime(row.lastDeliveryAt)}`
                : `Last delivery failed (${row.lastDeliveryError ?? "delivery failed"})`}
            </p>
          )}
        </div>
      )}
      {!canEdit && !row ? (
        <p className="text-ink-soft text-sm text-pretty">{help}</p>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            run("save", () => saveChatIntegration(provider, form));
          }}
          className="space-y-3"
        >
          <fieldset
            disabled={!canEdit || pending}
            key={row?.provider ?? "new"}
            className="min-w-0 space-y-3"
          >
            {canEdit && (
              <div>
                <label
                  htmlFor={`chat-url-${provider}`}
                  className="text-ink block text-sm font-medium"
                >
                  {row ? "Replace webhook URL" : "Webhook URL"}
                </label>
                <input
                  id={`chat-url-${provider}`}
                  name="webhookUrl"
                  type="password"
                  inputMode="url"
                  autoComplete="new-password"
                  spellCheck={false}
                  required={!row}
                  maxLength={2048}
                  aria-describedby={`chat-help-${provider}`}
                  className={`mt-1 ${inputStyle}`}
                  value={webhook}
                  onChange={(event) => setWebhook(event.target.value)}
                />
                <p
                  id={`chat-help-${provider}`}
                  className="text-ink-soft mt-1 text-xs text-pretty"
                >
                  {help} {row && "Leave blank to keep the saved URL."}
                </p>
              </div>
            )}
            <div className="grid gap-1">
              <label className="flex min-h-8 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  role="switch"
                  name="enabled"
                  defaultChecked={row?.enabled ?? true}
                  className="accent-ink size-4 shrink-0"
                />
                Enable notifications
              </label>
              {events.map(({ field, label }) => (
                <label
                  key={field}
                  className="flex min-h-8 items-center gap-2 text-sm"
                >
                  <input
                    type="checkbox"
                    name={field}
                    defaultChecked={row?.[field] ?? true}
                    className="accent-ink size-4 shrink-0"
                  />
                  {label}
                </label>
              ))}
            </div>
            <label className="block text-sm">
              Only alert when new waste is at least this much per month (
              {currency})
              <input
                name="wasteThreshold"
                type="text"
                inputMode="numeric"
                pattern="[0-9]{1,8}"
                maxLength={8}
                defaultValue={
                  row?.wasteMinMonthlyCents != null
                    ? row.wasteMinMonthlyCents / 100
                    : ""
                }
                placeholder="No minimum"
                className={`mt-1 max-w-48 ${inputStyle}`}
              />
            </label>
          </fieldset>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" variant="primary" disabled={pending}>
                {pending && operation === "save" ? "Saving…" : "Save"}
              </Button>
              {row && (
                <>
                  <Button
                    type="button"
                    disabled={pending}
                    onClick={() => run("test", () => sendChatTest(provider))}
                  >
                    {pending && operation === "test"
                      ? "Sending…"
                      : "Send test notification"}
                  </Button>
                  <Button
                    type="button"
                    className="text-danger-text"
                    disabled={pending}
                    onClick={() =>
                      run("remove", () => removeChatIntegration(provider))
                    }
                  >
                    {pending && operation === "remove" ? "Removing…" : "Remove"}
                  </Button>
                </>
              )}
            </div>
          )}
        </form>
      )}
      <p
        role="status"
        className={
          feedback
            ? `mt-2 text-sm ${feedback.ok ? "text-moss" : "text-danger-text"}`
            : "sr-only"
        }
      >
        {feedback?.message}
      </p>
    </div>
  );
}

export function ChatAlertsSettings({
  destinations,
  canEdit,
  currency,
}: {
  destinations: ChatDestination[];
  canEdit: boolean;
  currency: string;
}) {
  const [expanded, setExpanded] = useState<ChatProvider | null>(null);
  return (
    <>
      <p className="text-ink-soft mb-3 text-sm text-pretty">
        Send new waste findings and reclaim approval requests to your team’s
        channels.
      </p>
      {!canEdit && (
        <p className="text-ink-soft mb-3 text-xs">
          Workspace admins and owners can change these settings in their own
          workspaces.
        </p>
      )}
      <div className="border-line bg-subtle divide-line divide-y overflow-hidden rounded-xl border">
        {DESTINATIONS.map((destination) => {
          const { provider, name, icon: Icon } = destination;
          const row = destinations.find((item) => item.provider === provider);
          const open = expanded === provider;
          return (
            <div key={provider}>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={`chat-panel-${provider}`}
                onClick={() => setExpanded(open ? null : provider)}
                className="hover:bg-card/70 focus-visible:outline-brand flex w-full cursor-pointer items-center gap-3 px-3 py-3 text-left focus-visible:-outline-offset-2 sm:px-4"
              >
                <span className="border-line bg-card text-ink-soft flex size-9 shrink-0 items-center justify-center rounded-lg border">
                  <Icon aria-hidden="true" className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="text-ink block text-sm font-medium">
                    {name}
                  </span>
                  <span
                    className={`block text-xs ${row?.lastDeliveryOk === false ? "text-danger-text" : "text-ink-soft"}`}
                  >
                    {row?.lastDeliveryOk === false
                      ? `Last delivery failed (${row.lastDeliveryError ?? "delivery failed"})`
                      : summary(row)}
                  </span>
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className={`text-ink-faint size-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
                />
              </button>
              <div id={`chat-panel-${provider}`} hidden={!open}>
                {open && (
                  <DestinationConfig
                    destination={destination}
                    row={row}
                    canEdit={canEdit}
                    currency={currency}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
