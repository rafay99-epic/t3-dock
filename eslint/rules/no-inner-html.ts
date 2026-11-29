// t3dock/no-inner-html
// The panel renders text from agents and tools; raw HTML from those is a script injection into a
// webview that can post intents to the host. Render through React (and react-markdown) instead.
// Flags dangerouslySetInnerHTML, writes to innerHTML/outerHTML and insertAdjacentHTML calls.
import { AST_NODE_TYPES, type TSESTree } from "@typescript-eslint/utils";
import { calleeName, createRule } from "../util.ts";

const HTML_PROPS = new Set(["innerHTML", "outerHTML"]);

const isHtmlProp = (node: TSESTree.Node) =>
  node.type === AST_NODE_TYPES.MemberExpression && !node.computed && node.property.type === AST_NODE_TYPES.Identifier && HTML_PROPS.has(node.property.name);

export default createRule({
  name: "no-inner-html",
  meta: {
    type: "problem",
    docs: { description: "No raw HTML injection (dangerouslySetInnerHTML, innerHTML)." },
    messages: { html: "No {{what}}: render text through React so agent output can't inject markup or script." },
    schema: [],
  },
  defaultOptions: [],
  create(context) {
    return {
      JSXAttribute(node) {
        if (node.name.type === AST_NODE_TYPES.JSXIdentifier && node.name.name === "dangerouslySetInnerHTML") context.report({ node, messageId: "html", data: { what: "dangerouslySetInnerHTML" } });
      },
      Property(node) {
        // createElement(tag, { dangerouslySetInnerHTML: ... })
        if (!node.computed && node.key.type === AST_NODE_TYPES.Identifier && node.key.name === "dangerouslySetInnerHTML") context.report({ node, messageId: "html", data: { what: "dangerouslySetInnerHTML" } });
      },
      AssignmentExpression(node) {
        if (isHtmlProp(node.left)) context.report({ node, messageId: "html", data: { what: "innerHTML/outerHTML writes" } });
      },
      CallExpression(node) {
        if (calleeName(node) === "insertAdjacentHTML") context.report({ node, messageId: "html", data: { what: "insertAdjacentHTML" } });
      },
    };
  },
});
