import { DrizzleQueryError } from "drizzle-orm/errors";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";

import { GraphHttpError } from "~/server/graph/types";
import { errText } from "~/server/sync/errText";

describe("errText", () => {
  let log: MockInstance<typeof console.error>;
  let warn: MockInstance<typeof console.warn>;
  const warning = { tenantId: "workspace", step: "usageReports" } as const;
  beforeEach(() => {
    log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    log.mockRestore();
    warn.mockRestore();
  });

  it("stores the Postgres message of a failed query, not the SQL", () => {
    const sql = `insert into "saas_seats" (${"$1, ".repeat(400)}) on conflict do update`;
    const err = new DrizzleQueryError(
      sql,
      ["rejected-value"],
      new Error(
        "ON CONFLICT DO UPDATE command cannot affect row a second time",
      ),
    );

    const text = errText(err);

    expect(text).toBe(
      "Database error: ON CONFLICT DO UPDATE command cannot affect row a second time",
    );
    // The log gets the allowlisted ops form: a database error can echo
    // values, so its message stays out of the log.
    expect(log).toHaveBeenCalledWith("[sync]", "Database error (query failed)");
    expect(JSON.stringify(log.mock.calls)).not.toContain("rejected-value");
    expect(errText(err, { warning })).toBe(text);
    expect(warn).toHaveBeenCalledWith(
      "[sync] step warning tenantId=workspace step=usageReports Database error (query failed)",
    );
  });

  it("keeps the message of other errors, even when they have a cause", () => {
    const err = new Error("Graph request failed: 403", {
      cause: new Error("token request body"),
    });
    expect(errText(err)).toBe("Graph request failed: 403");
    expect(log).toHaveBeenCalledWith("[sync]", "Graph request failed: 403");
    expect(warn).not.toHaveBeenCalled();
  });

  it("logs a Graph step warning on one line with status and code", () => {
    const message = "Report request failed\nTry again";
    const err = new GraphHttpError(502, "RequestFailed", message);

    expect(errText(err, { warning })).toBe(message);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      "[sync] step warning tenantId=workspace step=usageReports status=502 code=RequestFailed Report request failed Try again",
    );
    expect(log).not.toHaveBeenCalled();
  });

  it("caps the stored text at 300 characters and stringifies non-errors", () => {
    expect(errText(new Error("x".repeat(500)))).toHaveLength(300);
    expect(errText("timeout")).toBe("timeout");
  });
});
