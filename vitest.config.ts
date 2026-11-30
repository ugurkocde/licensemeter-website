import os from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // tsconfig keeps jsx "preserve" for Next; tests that render server
  // components or the PDF report need the transform turned on here.
  oxc: { jsx: { runtime: "automatic" } },
  resolve: {
    alias: {
      "~": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
    // Every worker loads its own PGlite (WASM) instance and costs about
    // 2.5 GB, and vitest defaults to one worker per core minus one. On a
    // 16-core dev machine that is 15 workers and 35 GB or more, which gets
    // the whole run killed by the out-of-memory killer. Cap it at 3, which is
    // what a 4-core CI runner already uses by default. Override with
    // VITEST_MAX_WORKERS.
    maxWorkers: Number(
      process.env.VITEST_MAX_WORKERS ??
        Math.max(1, Math.min(3, os.availableParallelism() - 1)),
    ),
    // Unit tests exercise pure logic, not deployment config; skip the env
    // schema so they don't need the full (now provider-conditional) env set.
    // AUTH_SECRET set here (before any module import) so secret-at-rest crypto
    // tests have a stable HKDF input regardless of ESM import hoisting.
    env: {
      SKIP_ENV_VALIDATION: "true",
      AUTH_SECRET: "test-secret-test-secret-test-secret",
    },
  },
});
