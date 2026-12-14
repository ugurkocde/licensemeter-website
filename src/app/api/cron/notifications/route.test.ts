import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
  const env: { CRON_SECRET: string | undefined } = {
    CRON_SECRET: "notification-test-cron-secret",
  };
  return { env, job: vi.fn(), ops: vi.fn() };
});
vi.mock("~/env", () => ({ env: state.env }));
vi.mock("~/server/chat/delivery", () => ({ runChatDeliveryJob: state.job }));
vi.mock("~/server/ops", () => ({ notifyOps: state.ops }));
const { GET } = await import("./route");
const request = (secret?: string) =>
  new NextRequest("https://example.test/api/cron/notifications", {
    headers: secret ? { authorization: `Bearer ${secret}` } : {},
  });

beforeEach(() => {
  vi.resetAllMocks();
  state.env.CRON_SECRET = "notification-test-cron-secret";
  state.job.mockResolvedValue({ processed: 2 });
});
it("runs only for authenticated cron requests", async () => {
  for (const secret of [undefined, "wrong"])
    expect((await GET(request(secret))).status).toBe(401);
  expect(state.job).not.toHaveBeenCalled();
  const response = await GET(request(state.env.CRON_SECRET));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ processed: 2 });
  expect(state.job).toHaveBeenCalledOnce();
});
it("fails closed when the cron secret is absent", async () => {
  state.env.CRON_SECRET = undefined;
  expect((await GET(request())).status).toBe(401);
  expect(state.job).not.toHaveBeenCalled();
});
