import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";
import config from "../next.config.js";

const renderer = "@react-pdf/renderer";
const fonts = "./node_modules/pdfkit/**/*";

function onlyTypes(bindings?: ts.NamedImportBindings | ts.NamedExportBindings) {
  return (
    bindings &&
    (ts.isNamedImports(bindings) || ts.isNamedExports(bindings)) &&
    bindings.elements.length > 0 &&
    bindings.elements.every((e) => e.isTypeOnly)
  );
}

function dependencies(file: string) {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
  );
  const imports: string[] = [];

  function add(specifier?: ts.Expression) {
    if (!specifier || !ts.isStringLiteralLike(specifier)) return;
    const name = specifier.text;
    if (name === renderer) imports.push(name);
    if (!name.startsWith(".") && !name.startsWith("~/")) return;
    const resolved = ts.resolveModuleName(
      name,
      file,
      {
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        paths: { "~/*": ["src/*"] },
        baseUrl: process.cwd(),
        allowJs: true,
      },
      ts.sys,
    ).resolvedModule;
    if (resolved && !resolved.resolvedFileName.endsWith(".d.ts"))
      imports.push(relative(process.cwd(), resolved.resolvedFileName));
  }

  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      if (
        clause?.isTypeOnly ||
        (!clause?.name && onlyTypes(clause?.namedBindings))
      )
        return;
      add(node.moduleSpecifier);
    } else if (ts.isExportDeclaration(node)) {
      if (node.isTypeOnly || onlyTypes(node.exportClause)) return;
      add(node.moduleSpecifier);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      add(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return imports;
}

it("traces pdfkit fonts for every route that can load the PDF renderer", () => {
  const traced = new Set(
    Object.entries(config.outputFileTracingIncludes ?? {})
      .filter(([, includes]) => includes.includes(fonts))
      .map(([key]) => key),
  );
  const app = join("src", "app");
  const files = new Set(
    readdirSync(app, { recursive: true, encoding: "utf8" }).map((name) =>
      join(app, name),
    ),
  );
  const graph = new Map<string, string[]>();
  const routes = new Set<string>();
  const errors: string[] = [];

  function findRenderer(entry: string) {
    const paths = new Map([[entry, [entry]]]);
    // Layouts wrap descendant pages, but never API handlers.
    if (entry.endsWith("page.tsx")) {
      for (let dir = dirname(entry); dir !== dirname(app); dir = dirname(dir)) {
        const layout = join(dir, "layout.tsx");
        if (files.has(layout)) paths.set(layout, [entry, layout]);
      }
    }
    for (const [file, chain] of paths) {
      const imports = graph.get(file) ?? dependencies(file);
      graph.set(file, imports);
      for (const next of imports) {
        if (next === renderer) return [...chain, next];
        if (!paths.has(next)) paths.set(next, [...chain, next]);
      }
    }
  }

  for (const file of files) {
    if (!/[/\\](route\.tsx?|page\.tsx)$/.test(file)) continue;
    const route =
      "/" +
      relative(app, dirname(file))
        .split(sep)
        .filter((part) => !/^\(.*\)$/.test(part))
        .join("/");
    routes.add(route);
    const chain = findRenderer(file);
    if (chain && !traced.has(route))
      errors.push(
        `${route}: ${chain.join(" -> ")}\nAdd to next.config.js outputFileTracingIncludes:\n"${route}": ["${fonts}"],`,
      );
  }
  for (const route of traced) {
    if (!routes.has(route))
      errors.push(
        `No page or route for pdfkit include ${route} in next.config.js`,
      );
  }
  expect(errors, errors.join("\n\n")).toEqual([]);
}, 60_000);
