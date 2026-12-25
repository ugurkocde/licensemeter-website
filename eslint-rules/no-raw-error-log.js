import ts from "typescript";

const safeCalls = new Set([
  "withoutQueryParams",
  "logErrorText",
  "opsErrorText",
  "sqlState", // Only a validated five-character code can leave this helper.
]);

/** @typedef {Parameters<import("eslint").SourceCode["getScope"]>[0]} Node */

/** @type {import("eslint").Rule.RuleModule} */
const noRawErrorLog = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      raw: "Database errors can contain bound parameters. Use logErrorText(err) for text or withoutQueryParams(err) for an error from ~/server/opsError.",
    },
  },
  create(context) {
    const source = context.sourceCode;
    /** @type {{getTypeAtLocation(node: Node): ts.Type}} */
    const services = source.parserServices;
    if (!services?.getTypeAtLocation)
      throw new Error(
        "no-raw-error-log requires typed TypeScript parser services.",
      );

    /** @param {Node} node @param {Set<Node>} seen @returns {boolean} */
    function unsafe(node, seen) {
      if (seen.has(node)) return false;
      seen.add(node);
      if (
        node.type === "ArrowFunctionExpression" ||
        node.type === "FunctionExpression"
      )
        return false;
      /** @param {Node} child */
      const check = (child) => unsafe(child, seen);
      if (
        node.type === "CallExpression" &&
        node.callee.type === "Identifier" &&
        safeCalls.has(node.callee.name)
      )
        return false;
      // Conditions select the logged value but aren't printed themselves.
      if (node.type === "ConditionalExpression")
        return check(node.consequent) || check(node.alternate);
      if (node.type === "Property")
        return (node.computed && check(node.key)) || check(node.value);

      const type = services.getTypeAtLocation(node);
      const parts = type.isUnion() ? type.types : [type];
      const risky = parts.some(
        (part) =>
          part.flags & ts.TypeFlags.Unknown ||
          (part.getProperty("message") && part.getProperty("stack")),
      );
      if (node.type === "Identifier") {
        let scope = source.getScope(node);
        while (!scope.set.has(node.name) && scope.upper) scope = scope.upper;
        const variable = scope.set.get(node.name);
        if (variable?.defs.some((def) => def.type === "CatchClause"))
          return risky || !!(type.flags & ts.TypeFlags.Any);
        // Later writes don't rule out logging the original parameter value.
        if (
          (risky || type.flags & ts.TypeFlags.Any) &&
          variable?.defs.some((def) => def.type === "Parameter")
        )
          return true;
        // Scope references cover both declarations and later assignments.
        const writes =
          variable?.references.filter((ref) => ref.writeExpr) ?? [];
        if (writes.length)
          return writes.some((ref) => ref.writeExpr && check(ref.writeExpr));
        return risky;
      }
      if (risky) return true;
      if (node.type === "MemberExpression") {
        const key =
          !node.computed && "name" in node.property
            ? node.property.name
            : node.property.type === "Literal"
              ? node.property.value
              : null;
        return (
          (key === "message" ||
            key === "stack" ||
            key === "cause" ||
            key === null) &&
          check(node.object)
        );
      }
      if (node.type === "CallExpression") {
        return (
          node.arguments.some(check) ||
          (node.callee.type === "MemberExpression" && check(node.callee.object))
        );
      }
      return (
        source.visitorKeys[node.type]?.some((key) => {
          const child = Reflect.get(node, key);
          return Array.isArray(child)
            ? child.some((item) => item && check(item))
            : child && check(child);
        }) ?? false
      );
    }

    return {
      CallExpression({ callee, arguments: args }) {
        if (
          callee.type !== "MemberExpression" ||
          callee.object.type !== "Identifier" ||
          callee.object.name !== "console"
        )
          return;
        for (const node of args) {
          if (unsafe(node, new Set()))
            context.report({ node, messageId: "raw" });
        }
      },
    };
  },
};

export default noRawErrorLog;
