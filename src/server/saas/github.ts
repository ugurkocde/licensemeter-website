import type { SaasClient } from "~/server/saas/registry";
import type { SaasSeat } from "~/server/types";

const API_BASE = "https://api.github.com";
const PAGE_SIZE = 100;
const MAX_PAGES = 200;

type CopilotSeat = {
  assignee?: { login?: string; name?: string | null } | null;
  plan_type?: string | null;
  pending_cancellation_date?: string | null;
  last_activity_at?: string | null;
  created_at?: string | null;
};

export function mapCopilotSeats(
  seats: CopilotSeat[],
  billingPlanType?: string | null,
): SaasSeat[] {
  return seats.flatMap((seat) => {
    const assignee = seat.assignee;
    if (!assignee?.login) return [];
    const plan =
      seat.plan_type === "enterprise" || seat.plan_type === "business"
        ? seat.plan_type
        : billingPlanType;

    return [
      {
        // GitHub logins contain no @, so they cannot collide with email addresses.
        email: assignee.login.toLowerCase(),
        displayName: assignee.name ?? null,
        products: [
          plan === "enterprise" ? "Copilot Enterprise" : "Copilot Business",
        ],
        status: seat.pending_cancellation_date
          ? "pending_cancellation"
          : "active",
        lastActiveAt: seat.last_activity_at
          ? new Date(seat.last_activity_at)
          : null,
        assignedAt: seat.created_at ? new Date(seat.created_at) : null,
      },
    ];
  });
}

export class GitHubCopilotClient implements SaasClient {
  constructor(private readonly cfg: { org: string; token: string }) {}

  private async get(path: string): Promise<Response> {
    const res = await fetch(`${API_BASE}${path}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${this.cfg.token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2026-03-10",
        "User-Agent": "LicenseMeter",
      },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok)
      throw new Error(`GitHub Copilot request failed (${res.status})`);
    return res;
  }

  async getSeats(deadline?: number): Promise<SaasSeat[]> {
    const path = `/orgs/${encodeURIComponent(this.cfg.org)}/copilot/billing`;
    const billing: unknown = await (await this.get(path)).json();
    if (!billing || typeof billing !== "object" || Array.isArray(billing))
      throw new Error("GitHub Copilot returned an unexpected billing response");
    const billingPlanType =
      "plan_type" in billing && typeof billing.plan_type === "string"
        ? billing.plan_type
        : undefined;
    const seats: SaasSeat[] = [];
    let fetched = 0;
    let totalSeats: number | undefined;
    for (let page = 1; page <= MAX_PAGES; page++) {
      if (deadline !== undefined && Date.now() >= deadline)
        throw new Error("GitHub Copilot seat sync ran out of time");
      const res = await this.get(
        `${path}/seats?per_page=${PAGE_SIZE}&page=${page}`,
      );
      const body = (await res.json()) as {
        seats?: CopilotSeat[];
        total_seats?: unknown;
      } | null;
      if (
        !Array.isArray(body?.seats) ||
        body.seats.some(
          (seat) =>
            seat === null || typeof seat !== "object" || Array.isArray(seat),
        )
      )
        throw new Error("GitHub Copilot returned an unexpected seat response");
      fetched += body.seats.length;
      seats.push(...mapCopilotSeats(body.seats, billingPlanType));
      if (
        typeof body.total_seats === "number" &&
        Number.isFinite(body.total_seats)
      )
        totalSeats = body.total_seats;
      if (totalSeats !== undefined && fetched >= totalSeats) return seats;
      if (body.seats.length < PAGE_SIZE) {
        if (totalSeats !== undefined)
          throw new Error("GitHub Copilot returned fewer seats than reported");
        return seats;
      }
    }
    // A partial roster could make the sync mark existing seats as removed.
    throw new Error("GitHub Copilot seat list exceeded the page limit");
  }
}
