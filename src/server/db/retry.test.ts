import { DrizzleQueryError } from "drizzle-orm/errors";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { retryRead } from "./retry";

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const outage = () =>
  new DrizzleQueryError(
    "select 1",
    [],
    Object.assign(new Error(), { code: "57P01" }),
  );

it("re-executes a read after a wrapped disconnect", async () => {
  const read = vi.fn(async () => 1).mockRejectedValueOnce(outage());
  await expect(retryRead(read)).resolves.toBe(1);
  expect(read).toHaveBeenCalledTimes(2);
  expect(console.warn).toHaveBeenCalledExactlyOnceWith(
    "[db] read retry 1",
    "57P01",
  );
});

it("propagates other errors immediately", async () => {
  const error = new Error("invalid query");
  const read = vi.fn().mockRejectedValue(error);
  await expect(retryRead(read)).rejects.toBe(error);
  expect(read).toHaveBeenCalledTimes(1);
  expect(console.warn).not.toHaveBeenCalled();
});

it("rethrows the last outage after two retries", async () => {
  const last = outage();
  const read = vi
    .fn()
    .mockRejectedValueOnce(outage())
    .mockRejectedValueOnce(outage())
    .mockRejectedValue(last);
  await expect(retryRead(read)).rejects.toBe(last);
  expect(read).toHaveBeenCalledTimes(3);
  expect(console.warn).toHaveBeenCalledTimes(2);
  expect(console.warn).toHaveBeenLastCalledWith("[db] read retry 2", "57P01");
});
