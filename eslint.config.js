import { FlatCompat } from "@eslint/eslintrc";
import tseslint from "typescript-eslint";

import noRawErrorLog from "./eslint-rules/no-raw-error-log.js";

const compat = new FlatCompat({
  baseDirectory: import.meta.dirname,
});

export default tseslint.config(
  {
    ignores: [
      "**/.next/**",
      ".claude/**",
      "demo-video/**",
      "docs-site/**",
      "next-env.d.ts",
      "node_modules/**",
      "playwright-report/**",
      "test-results/**",
      "output/**",
    ],
  },
  ...compat.extends("next/core-web-vitals"),
  {
    files: ["**/*.ts", "**/*.tsx"],
    extends: [
      ...tseslint.configs.recommended,
      ...tseslint.configs.recommendedTypeChecked,
      ...tseslint.configs.stylisticTypeChecked,
    ],
    rules: {
      "@typescript-eslint/array-type": "off",
      "@typescript-eslint/consistent-type-definitions": "off",
      "@typescript-eslint/consistent-type-imports": [
        "warn",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/require-await": "off",
      "@typescript-eslint/no-misused-promises": [
        "error",
        { checksVoidReturn: { attributes: false } },
      ],
    },
  },
  {
    files: ["**/*.ts", "**/*.tsx"],
    ignores: ["**/*.test.ts", "**/*.test.tsx"],
    plugins: { local: { rules: { "no-raw-error-log": noRawErrorLog } } },
    rules: { "local/no-raw-error-log": "error" },
  },
  {
    files: ["**/*.ts", "**/*.tsx"],
    ignores: ["src/lib/msAuthError.ts", "**/*.test.ts", "**/*.test.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "Literal[regex.pattern=/AADSTS[0-9]/], Literal[value=/AADSTS[0-9]/], TemplateElement[value.raw=/AADSTS[0-9]/]",
          message:
            "Microsoft error codes live in AADSTS in ~/lib/msAuthError; import the code from there instead of copying it.",
        },
        {
          selector:
            "CallExpression[callee.type='MemberExpression'][callee.property.name=/^replace(All)?$/][arguments.length=2]" +
            ":not([arguments.1.type='Literal'][arguments.1.value=type(string)])" +
            ":not([arguments.1.type='TemplateLiteral'][arguments.1.expressions.length=0])" +
            ":not([arguments.1.type=/^(FunctionExpression|ArrowFunctionExpression|ObjectExpression)$/])",
          message:
            "Pass the replacement as a function, () => text: a dynamic replacement string expands $& and $1 patterns.",
        },
        {
          selector:
            "ImportDeclaration[source.value='next/navigation'] > ImportSpecifier[imported.name=/^useSelectedLayoutSegments?$/]",
          message:
            "Use useMarketingRoute in marketing layout components to check the selected segment.",
        },
        {
          selector:
            "CallExpression[callee.type='MemberExpression'][callee.property.name=/^(startsWith|indexOf|includes)$/][arguments.0.type='Literal']:matches([arguments.0.value='/de'], [arguments.0.value='/de/']), " +
            "BinaryExpression[operator=/^(===|!==)$/]:matches([left.value='/de'], [right.value='/de'])",
          message:
            "Use isGermanPath from ~/lib/routeLocale to detect German routes.",
        },
      ],
    },
  },
  {
    linterOptions: {
      reportUnusedDisableDirectives: true,
    },
    languageOptions: {
      parserOptions: {
        projectService: true,
      },
    },
  },
);
