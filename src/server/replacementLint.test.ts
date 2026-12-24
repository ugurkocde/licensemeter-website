import { ESLint } from "eslint";
import { expect, it } from "vitest";

it("requires callbacks for dynamic replacement strings", async () => {
  const eslint = new ESLint({
    ruleFilter: ({ ruleId }) => ruleId === "no-restricted-syntax",
    overrideConfig: {
      languageOptions: { parserOptions: { projectService: false } },
    },
  });
  const [result] = await eslint.lintText(
    [
      "err.stack.replace(err.message, message);",
      "err.stack?.replace(/x/, `prefix${message}`);",
      "text.replaceAll('x', replacement);",
      "text.replace('x', () => message);",
      "text.replaceAll('x', function () { return message });",
      "text.replace(/(x)/, '$1');",
      "text.replace('x', `literal`);",
      "router.replace(url, { scroll: false });",
    ].join("\n"),
    { filePath: "src/server/opsError.ts" },
  );
  expect(result?.messages.map(({ line, ruleId }) => [line, ruleId])).toEqual([
    [1, "no-restricted-syntax"],
    [2, "no-restricted-syntax"],
    [3, "no-restricted-syntax"],
  ]);
}, 60000);
