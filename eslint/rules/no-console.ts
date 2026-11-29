import { AST_NODE_TYPES } from "@typescript-eslint/utils";
import { createRule } from "../util.ts";

export default createRule<[{ use: string }], "console">({
  name: "no-console",
  meta: {
    type: "problem",
    docs: { description: "No console.*; use the extension's logger." },
    messages: { console: "No console.{{method}}: use {{use}} so it reaches the T3 Dock log." },
    schema: [{ type: "object", properties: { use: { type: "string" } }, additionalProperties: false }],
    defaultOptions: [{ use: "the logger" }],
  },
  create(context, [{ use }]) {
    return {
      MemberExpression(node) {
        if (node.object.type !== AST_NODE_TYPES.Identifier || node.object.name !== "console") return;
        const method = !node.computed && node.property.type === AST_NODE_TYPES.Identifier ? node.property.name : "*";
        context.report({ node, messageId: "console", data: { method, use } });
      },
    };
  },
});
