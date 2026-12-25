import { ESLint } from "eslint";
import { expect, it } from "vitest";

it("keeps raw errors and derived text out of console arguments", async () => {
  const invalid = [
    'console.error("failed", err)',
    'console.error("[trial]", err instanceof Error ? err.message : String(err))',
    'console.error(`[marketplace] resolve failed: ${err instanceof Error ? err.message : "unknown error"}`)',
    "if (err instanceof Error) { const message = err.message; console.warn(message) }",
    "if (err instanceof Error) { const { message } = err; console.error(message) }",
    "let detail; detail = String(err); console.info(detail)",
    "try {} catch (ledgerErr: any) { console.trace(ledgerErr) }",
    'console.debug(JSON.stringify({details: [err || "failed"]}))',
    "if (err instanceof Error) console.log(err.stack)",
    "if (err instanceof Error) console.log(err.cause)",
    'console.log(new TypeError("failed"))',
    'Promise.resolve().catch((err) => console.error("failed", err))',
    "Promise.resolve().catch((reason) => console.warn({ reason }))",
    "Promise.resolve().catch((err) => console.error(err.message))",
    'Promise.resolve().catch((err) => console.error(err["message"]))',
    "Promise.resolve().catch((err) => console.log(String(err)))",
    "Promise.resolve().catch((err) => console.error(err as string))",
    'Promise.resolve().catch((err) => { console.error(err); err = "handled" })',
    'Promise.resolve().catch((err: unknown) => { console.error(err); err = "handled" })',
  ];
  const valid = [
    "console.error(withoutQueryParams(err))",
    "const text = logErrorText(err); console.log({text})",
    "console.warn(`failure: ${opsErrorText(err)}`)",
    'const result = { message: "done" }; console.info(result.message)',
    'console.log(err instanceof Error ? err.name : "unknown")',
    'try {} catch (err) { if (err === 404) console.log(err); else err = new Error("failed"); throw err; }',
    "Promise.resolve().catch((err) => console.log(err.name, logErrorText(err)))",
    'const data = JSON.parse("{}"); console.log(data)',
  ];
  const code = [
    'import { logErrorText, opsErrorText, withoutQueryParams } from "./opsError";',
    "try {} catch (err) {",
    ...invalid,
    ...valid,
    "}",
  ].join("\n");
  const [result] = await new ESLint().lintText(code, {
    filePath: "src/server/trialStore.ts",
  });
  const errors = result?.messages.filter(
    (m) => m.fatal === true || m.ruleId === "local/no-raw-error-log",
  );
  expect(errors?.map((m) => m.line)).toEqual(invalid.map((_, i) => i + 3));
}, 60000);
