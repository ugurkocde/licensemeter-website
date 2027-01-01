import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const notifyOps = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("~/server/ops", () => ({ notifyOps }));

const { onRequestError, crashDetail, crashSignature } =
  await import("~/instrumentation");
const { withoutQueryParams } = await import("~/server/opsError");

const request = { method: "GET", path: "/api/export/dpa?lang=de&email=a@b.c" };
const context = {
  routerKind: "App Router",
  routePath: "/api/export/dpa",
  routeType: "route",
};

beforeEach(() => {
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("OPS_ERROR_WEBHOOK_URL", undefined);
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "abcdef1234567890");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  notifyOps.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("onRequestError", () => {
  it("shares one crash key across routes when the database is unavailable", async () => {
    const poolFull = () =>
      Object.assign(
        new Error(
          "(EMAXCONNSESSION) max clients reached in session mode - max clients are limited to pool_size: 15",
        ),
        { name: "PostgresError", code: "XX000", severity_local: "FATAL" },
      );
    await onRequestError(
      poolFull(),
      { method: "POST", path: "/x" },
      {
        routePath: "/api/webhooks/resend",
      },
    );
    await onRequestError(poolFull(), request, context);
    const keys = notifyOps.mock.calls.map(
      (call) =>
        (call as unknown as [string, { key: string; subject: string }])[1],
    );
    expect(keys.map((k) => k.key)).toEqual([
      "crash:database-unavailable",
      "crash:database-unavailable",
    ]);
    expect(keys[0]!.subject).toBe("LicenseMeter error: database unavailable");
  });

  it("keeps route keys for network errors that are not from the database", async () => {
    const reset = Object.assign(new Error("socket hang up"), {
      code: "ECONNRESET",
    });
    await onRequestError(reset, request, context);
    const [, opts] = notifyOps.mock.calls[0] as unknown as [
      string,
      { key: string; subject: string },
    ];
    expect(opts.key).toMatch(/^crash:GET \/api\/export\/dpa:[0-9a-f]{8}$/);
    expect(opts.subject).toBe("LicenseMeter error: GET /api/export/dpa");
  });

  it("alerts once per route and message with a crash key and detail", async () => {
    await onRequestError(
      new Error("Cannot find module\nsecond line"),
      request,
      context,
    );
    expect(notifyOps).toHaveBeenCalledTimes(1);
    const [text, opts] = notifyOps.mock.calls[0] as unknown as [
      string,
      { key: string; cooldownMs: number; subject: string; detail: string },
    ];
    // Alerts carry allowlisted fields only, never the message.
    expect(text).toBe("unhandled error on GET /api/export/dpa: Error");
    expect(opts.key).toMatch(/^crash:GET \/api\/export\/dpa:[0-9a-f]{8}$/);
    expect(opts.cooldownMs).toBe(30 * 60 * 1000);
    expect(opts.subject).toBe("LicenseMeter error: GET /api/export/dpa");
    expect(opts.detail).toContain("Commit: abcdef1");
    expect(opts.detail).toContain("Kind: App Router / route");
    expect(opts.detail).not.toContain("Cannot find module");
    expect(opts.detail).not.toContain("second line");
    // The raw query string (user data) stays out of the alert.
    expect(JSON.stringify(notifyOps.mock.calls)).not.toContain("a@b.c");
  });

  it("never uses the caller-controlled path when no route pattern is given", async () => {
    await onRequestError("plain failure", {
      method: "GET",
      path: "/app/alex-example",
    });
    const [text] = notifyOps.mock.calls[0] as unknown as [string];
    expect(text).toBe(
      "unhandled error on GET unknown route: Non-error value thrown",
    );
    expect(JSON.stringify(notifyOps.mock.calls)).not.toContain("alex");
  });

  it("stays silent on preview deployments", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    await onRequestError(new Error("boom"), request, context);
    expect(notifyOps).not.toHaveBeenCalled();
  });

  it("stays silent outside production", async () => {
    vi.stubEnv("NODE_ENV", "development");
    await onRequestError(new Error("boom"), request, context);
    expect(notifyOps).not.toHaveBeenCalled();
  });

  it("skips the edge runtime", async () => {
    vi.stubEnv("NEXT_RUNTIME", "edge");
    await onRequestError(new Error("boom"), request, context);
    expect(notifyOps).not.toHaveBeenCalled();
  });

  it("never throws when alerting fails", async () => {
    notifyOps.mockRejectedValueOnce(new Error("resend down"));
    await expect(
      onRequestError(new Error("boom"), request, context),
    ).resolves.toBeUndefined();
  });
});

describe("crashDetail", () => {
  it("caps the stack excerpt", () => {
    const err = new Error("deep");
    err.stack = [
      "Error: deep",
      ...Array.from({ length: 30 }, (_, i) => `    at f${i}`),
    ].join("\n");
    const detail = crashDetail(err, request, context);
    expect(detail).toContain("at f9");
    expect(detail).not.toContain("at f10");
  });
});

describe("crashDetail size", () => {
  it("caps the detail for huge non-Error values", () => {
    const detail = crashDetail("x".repeat(50_000), request, context);
    expect(detail.length).toBeLessThanOrEqual(4000);
    expect(detail).not.toContain("xxx");
  });
});

describe("crashSignature", () => {
  it("masks per-occurrence tokens so repeats share one dedup key", () => {
    const a = crashSignature(
      'duplicate key value violates unique constraint "tenants_pkey" Key (id)=(3fa85f64-5717-4562-b3fc-2c963f66afa6) already exists',
    );
    const b = crashSignature(
      'duplicate key value violates unique constraint "tenants_pkey" Key (id)=(9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d) already exists',
    );
    expect(a).toBe(b);
    expect(a).toContain("<id>");
    expect(crashSignature("user jane@contoso.com not found")).toBe(
      "user <email> not found",
    );
    expect(crashSignature("row 4711 missing after 3 retries")).toBe(
      "row <n> missing after <n> retries",
    );
    expect(crashSignature("Cannot find module 'pdfkit'")).toBe(
      "Cannot find module 'pdfkit'",
    );
  });
});

describe("withoutQueryParams", () => {
  it("drops Drizzle parameters from message and stack and keeps the frames", async () => {
    const { DrizzleQueryError } = await import("drizzle-orm/errors");
    const err = new DrizzleQueryError(
      'update "findings" set "workflow_note" = $1',
      ["Follow up\n    at Alex Example\nwith HR"],
      new Error("deadlock detected"),
    );
    const safe = withoutQueryParams(err) as Error;
    for (const text of [
      safe.message,
      safe.stack ?? "",
      crashDetail(safe, request, context),
    ]) {
      expect(text).not.toContain("Alex Example");
      expect(text).not.toContain("with HR");
    }
    expect(safe.message).toBe(
      'Failed query: update "findings" set "workflow_note" = $1\nparams: <redacted>',
    );
    expect(safe.stack).toMatch(/\n\s+at .*instrumentation\.test/);
  });

  it("does not expand replacement patterns in the query text", async () => {
    const { DrizzleQueryError } = await import("drizzle-orm/errors");
    const query = `select regexp_replace(name, 'x', '$&') from "users" where id = $1`;
    const err = new DrizzleQueryError(
      query,
      ["Alex Example"],
      new Error("deadlock detected"),
    );
    const safe = withoutQueryParams(err) as Error;
    expect(safe.stack).not.toContain("Alex Example");
    expect(safe.stack).toContain(query);
  });

  it("alerts a query error without its parameters", async () => {
    const { DrizzleQueryError } = await import("drizzle-orm/errors");
    await onRequestError(
      new DrizzleQueryError("select 1", ["alex@example.com", "Alex Example"]),
      request,
      context,
    );
    const calls = JSON.stringify(notifyOps.mock.calls);
    expect(calls).not.toContain("Alex Example");
    expect(calls).not.toContain("alex@example.com");
  });

  it("logs and alerts a Postgres-echoed value nowhere", async () => {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    const { sql } = await import("drizzle-orm");
    const { inspect } = await import("node:util");
    let err: unknown;
    try {
      await drizzle(new PGlite()).execute(
        sql`select ${"Alex Example"}::integer`,
      );
    } catch (caught) {
      err = caught;
    }
    const logged: unknown[][] = [];
    const spy = vi
      .spyOn(console, "error")
      .mockImplementation((...args: unknown[]) => {
        logged.push(args);
      });
    try {
      await onRequestError(err, request, context);
    } finally {
      spy.mockRestore();
    }
    const everything = `${inspect(logged, { depth: 8 })}${JSON.stringify(notifyOps.mock.calls)}`;
    expect(everything).not.toContain("Alex Example");
    expect(everything).toContain("22P02");
    // Starts an embedded Postgres (PGlite), whose cold start can exceed the
    // default 5 s on a busy runner.
  }, 30_000);

  it("keeps names and addresses in provider errors out of logs and alerts", async () => {
    const { GraphHttpError } = await import("~/server/graph/types");
    const graph = new GraphHttpError(
      403,
      "Authorization_RequestDenied",
      "Insufficient privileges for Alex Example (alex@example.com)",
    );
    const fetchFailure = new Error("Request for Alex Example failed", {
      cause: Object.assign(new Error("connect to Alex Example refused"), {
        code: "ECONNREFUSED",
      }),
    });
    const logged: unknown[][] = [];
    const spy = vi
      .spyOn(console, "error")
      .mockImplementation((...args: unknown[]) => {
        logged.push(args);
      });
    try {
      await onRequestError(graph, request, context);
      await onRequestError(fetchFailure, request, context);
    } finally {
      spy.mockRestore();
    }
    const { inspect } = await import("node:util");
    const everything = `${inspect(logged, { depth: 8 })}${JSON.stringify(notifyOps.mock.calls)}`;
    expect(everything).not.toContain("Alex Example");
    expect(everything).not.toContain("alex@example.com");
    expect(everything).toContain(
      "GraphHttpError HTTP 403 Authorization_RequestDenied",
    );
    expect(everything).toContain("Error ECONNREFUSED");
  });

  it("passes other errors through unchanged", () => {
    const err = new Error("boom");
    expect(withoutQueryParams(err)).toBe(err);
    expect(withoutQueryParams("text")).toBe("text");
  });
});

describe("crash webhook", () => {
  const post = vi.fn((_url: string, _init: RequestInit & { body: string }) =>
    Promise.resolve(new Response(null)),
  );
  const report = (routePath = "/test") =>
    onRequestError(new Error("private"), request, { ...context, routePath });

  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("fetch", post.mockReset());
    vi.stubEnv("OPS_ERROR_WEBHOOK_URL", "https://example.test/report");
    vi.stubEnv("OPS_ERROR_WEBHOOK_SECRET", undefined);
    vi.stubEnv("VERCEL_URL", undefined);
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("signs only safe fields and keeps pooler metadata across query sanitization", async () => {
    vi.stubEnv("OPS_ERROR_WEBHOOK_SECRET", "test-key");
    const error = Object.assign(
      new Error("private@example.test\n    at private"),
      {
        query: "select private",
        params: ["private"],
        cause: { code: "57P01", severity_local: "FATAL" },
      },
    );
    await onRequestError(error, request, context);
    const init = post.mock.calls[0]![1];
    expect(init).toMatchObject({
      method: "POST",
      redirect: "error",
      signal: expect.any(AbortSignal) as unknown,
    });
    const body = init.body;
    expect(body).not.toContain("private");
    expect(body).not.toContain("a@b.c");
    expect(JSON.parse(body)).toEqual({
      route: "GET /api/export/dpa",
      kind: "App Router / route",
      commit: "abcdef1234567890",
      deployment: null,
      timestamp: new Date().toISOString(),
      message: "Database error (query failed)",
      stack: expect.stringContaining("    at ") as unknown,
      code: "57P01",
      severity: "FATAL",
    });
    const t = Math.floor(Date.now() / 1000);
    const mac = createHmac("sha256", "test-key")
      .update(String(t))
      .update(".")
      .update(body)
      .digest("hex");
    expect(new Headers(init.headers).get("X-LicenseMeter-Signature")).toBe(
      `t=${t},v1=${mac}`,
    );
    expect(notifyOps).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ rawError: true }),
    );
    await onRequestError(error, request, { routePath: "/other" });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("omits untrusted codes, severity and the unsigned header", async () => {
    await onRequestError(
      Object.assign(new Error("private"), {
        code: "ABCDE",
        severity: "private",
      }),
      request,
    );
    const init = post.mock.calls[0]![1];
    expect(new Headers(init.headers).has("X-LicenseMeter-Signature")).toBe(
      false,
    );
    expect(JSON.parse(init.body)).toMatchObject({
      code: null,
      severity: null,
      kind: null,
      route: "GET unknown route",
    });
  });

  it("requires production, node and a configured endpoint", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    await report();
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("NODE_ENV", "development");
    await report();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_RUNTIME", "edge");
    await report();
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("OPS_ERROR_WEBHOOK_URL", undefined);
    await report();
    expect(post).not.toHaveBeenCalled();
  });

  it("claims concurrent keys once and expires the 20-key cap", async () => {
    await Promise.all([report(), report()]);
    expect(post).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 20; i++) await report(`/test/${i}`);
    expect(post).toHaveBeenCalledTimes(20);
    vi.setSystemTime(Date.now() + 30 * 60_000);
    await report();
    expect(post).toHaveBeenCalledTimes(21);
  });

  it.each(["network", "timeout", "status"])(
    "shortens cooldown after %s failure",
    async (failure) => {
      if (failure === "status")
        post.mockResolvedValueOnce(new Response(null, { status: 503 }));
      else
        post.mockRejectedValueOnce(
          new DOMException(
            "private",
            failure === "timeout" ? "TimeoutError" : "NetworkError",
          ),
        );
      await report();
      await report();
      expect(post).toHaveBeenCalledTimes(1);
      expect(notifyOps).toHaveBeenCalledTimes(2);
      vi.setSystemTime(Date.now() + 60_000);
      await report();
      expect(post).toHaveBeenCalledTimes(2);
    },
  );
});
