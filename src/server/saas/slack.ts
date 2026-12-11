import { z } from "zod";

import type { SaasClient } from "~/server/saas/registry";
import type { SaasSeat } from "~/server/types";

const API_BASE = "https://slack.com/api";
const MAX_CURSOR_PAGES = 200;
const MAX_ACCESS_LOG_PAGES = 100;
const REQUEST_TIMEOUT_MS = 30_000;

const userSchema = z.object({
  id: z.string().min(1),
  real_name: z.string().optional(),
  deleted: z.boolean().optional(),
  is_bot: z.boolean().optional(),
  is_app_user: z.boolean().optional(),
  profile: z.object({ email: z.string().optional() }).optional(),
});
const billableSchema = z.record(
  z.string(),
  z.object({ billing_active: z.boolean() }),
);
const cursorMetadata = z
  .object({ next_cursor: z.string().optional() })
  .optional();
const usersPageSchema = z.object({
  members: z.array(userSchema),
  response_metadata: cursorMetadata,
});
const billablePageSchema = z.object({
  billable_info: billableSchema,
  response_metadata: cursorMetadata,
});
const accessLogsPageSchema = z.object({
  logins: z.array(
    z.object({
      user_id: z.string().min(1),
      date_last: z.number().int().nonnegative().max(8_640_000_000_000),
    }),
  ),
  paging: z.object({ pages: z.number().int().nonnegative() }),
});

type SlackMethod = "users.list" | "team.billableInfo" | "team.accessLogs";

export function mapSlackSeats(
  users: z.infer<typeof userSchema>[],
  billable: ReadonlyMap<string, z.infer<typeof billableSchema>[string]>,
  lastActive: ReadonlyMap<string, number>,
): SaasSeat[] {
  return users.flatMap((user) => {
    const email = user.profile?.email?.trim();
    if (
      user.deleted ||
      user.is_bot ||
      user.is_app_user ||
      !email ||
      billable.get(user.id)?.billing_active !== true
    )
      return [];

    const lastLogin = lastActive.get(user.id);
    return [
      {
        email,
        displayName: user.real_name ?? null,
        products: ["Slack"],
        status: "active",
        lastActiveAt:
          lastLogin === undefined ? null : new Date(lastLogin * 1000),
      },
    ];
  });
}

export class SlackClient implements SaasClient {
  constructor(private readonly cfg: { token: string }) {}

  private async get(
    method: SlackMethod,
    params: URLSearchParams,
    deadline?: number,
  ) {
    const remaining =
      deadline === undefined ? REQUEST_TIMEOUT_MS : deadline - Date.now();
    if (remaining <= 0) throw new Error("Slack seat sync ran out of time");

    let response: Response;
    try {
      response = await fetch(`${API_BASE}/${method}?${params}`, {
        headers: { Authorization: `Bearer ${this.cfg.token}` },
        signal: AbortSignal.timeout(Math.min(REQUEST_TIMEOUT_MS, remaining)),
        redirect: "error",
      });
    } catch {
      throw new Error(`Slack ${method} failed (network error or timeout)`);
    }

    if (response.status === 429)
      throw new Error(`Slack ${method} failed (HTTP 429 rate limited)`);
    if (!response.ok)
      throw new Error(`Slack ${method} failed (HTTP ${response.status})`);

    const body: unknown = await response.json().catch(() => null);
    const envelope = z
      .object({ ok: z.boolean(), error: z.string().optional() })
      .safeParse(body);
    if (!envelope.success)
      throw new Error(`Slack ${method} failed (invalid response)`);
    if (envelope.data.ok) return body;

    const error = envelope.data.error;
    if (method === "team.accessLogs" && error === "paid_only") return null;
    const safeError =
      error &&
      /^[a-z][a-z0-9_]{0,63}$/.test(error) &&
      !error.includes(this.cfg.token)
        ? error
        : "unknown_error";
    throw new Error(`Slack ${method} failed (${safeError})`);
  }

  private async *cursorPages<
    T extends { response_metadata?: { next_cursor?: string } },
  >(
    method: "users.list" | "team.billableInfo",
    schema: z.ZodType<T>,
    deadline?: number,
  ) {
    const params = new URLSearchParams({ limit: "200" });
    const seen = new Set<string>();
    for (let page = 0; page < MAX_CURSOR_PAGES; page++) {
      const result = schema.safeParse(await this.get(method, params, deadline));
      if (!result.success)
        throw new Error(`Slack ${method} failed (invalid response)`);
      yield result.data;
      const cursor = result.data.response_metadata?.next_cursor?.trim();
      if (!cursor) return;
      if (seen.has(cursor))
        throw new Error(`Slack ${method} failed (repeated cursor)`);
      seen.add(cursor);
      params.set("cursor", cursor);
    }
    // Saving a partial roster could make the sync mark existing seats as removed.
    throw new Error(`Slack ${method} failed (page limit exceeded)`);
  }

  private async getLastActive(deadline?: number) {
    const lastActive = new Map<string, number>();
    for (let page = 1; page <= MAX_ACCESS_LOG_PAGES; page++) {
      const body = await this.get(
        "team.accessLogs",
        new URLSearchParams({ count: "1000", page: String(page) }),
        deadline,
      );
      if (body === null) return new Map<string, number>();
      const result = accessLogsPageSchema.safeParse(body);
      if (!result.success)
        throw new Error("Slack team.accessLogs failed (invalid response)");
      for (const { user_id, date_last } of result.data.logins) {
        lastActive.set(
          user_id,
          Math.max(lastActive.get(user_id) ?? 0, date_last),
        );
      }
      if (page >= result.data.paging.pages) break;
    }
    return lastActive;
  }

  async getSeats(deadline?: number): Promise<SaasSeat[]> {
    const users: z.infer<typeof userSchema>[] = [];
    for await (const page of this.cursorPages(
      "users.list",
      usersPageSchema,
      deadline,
    )) {
      users.push(...page.members);
    }

    const billable = new Map<string, z.infer<typeof billableSchema>[string]>();
    for await (const page of this.cursorPages(
      "team.billableInfo",
      billablePageSchema,
      deadline,
    )) {
      for (const [id, info] of Object.entries(page.billable_info)) {
        billable.set(id, info);
      }
    }

    return mapSlackSeats(users, billable, await this.getLastActive(deadline));
  }
}
