// t3dock/no-repainting-animation
// No continuously repainting animations (shimmer, pulse, infinite loops): they peg the GPU on high
// refresh displays. Checks CSS inside JS strings, inline style objects and className strings. .css
// files are checked by scripts/check-css.mjs with the same logic (eslint/css.ts). The codicon spin
// (`codicon-modifier-spin`) is the one allowed loop.
import { AST_NODE_TYPES, type TSESTree } from "@typescript-eslint/utils";
import { animationProblems, REPAINTING_CLASS } from "../css.ts";
import { createRule, staticText } from "../util.ts";

const STYLE_KEYS: ReadonlyMap<string, string> = new Map([
  ["animation", "animation"],
  ["animationName", "animation-name"],
  ["animationIterationCount", "animation-iteration-count"],
]);

const keyName = (key: TSESTree.Property["key"]) =>
  key.type === AST_NODE_TYPES.Identifier ? key.name : key.type === AST_NODE_TYPES.Literal && typeof key.value === "string" ? key.value : null;

export default createRule({
  name: "no-repainting-animation",
  meta: {
    type: "problem",
    docs: { description: "No continuously repainting animations; only the codicon spin may loop." },
    messages: {
      css: "{{message}}",
      className: "`{{name}}` animates continuously; use the codicon spin (codicon-modifier-spin) or a static state.",
    },
    schema: [],
  },
  defaultOptions: [],
  create(context) {
    const checkCss = (node: TSESTree.Node, css: string) => {
      for (const problem of animationProblems(css)) context.report({ node, messageId: "css", data: { message: problem.message } });
    };
    return {
      Literal(node) {
        if (typeof node.value === "string" && /animation|@keyframes/i.test(node.value) && !isStyleValue(node)) checkCss(node, node.value);
      },
      TemplateLiteral(node) {
        const text = staticText(node);
        if (text !== null && /animation|@keyframes/i.test(text)) checkCss(node, text);
      },
      // style={{ animation: "shimmer 1s infinite" }} and CSS-in-JS objects.
      Property(node) {
        const name = keyName(node.key);
        const property = name === null ? undefined : STYLE_KEYS.get(name);
        const value = staticText(node.value);
        if (property !== undefined && value !== null) checkCss(node, `${property}: ${value}`);
      },
      JSXAttribute(node) {
        if (node.name.type !== AST_NODE_TYPES.JSXIdentifier || (node.name.name !== "className" && node.name.name !== "class")) return;
        const value = node.value?.type === AST_NODE_TYPES.JSXExpressionContainer ? node.value.expression : node.value;
        const text = value ? staticText(value) : null;
        for (const name of text?.split(/\s+/) ?? []) {
          if (REPAINTING_CLASS.test(name)) context.report({ node, messageId: "className", data: { name } });
        }
      },
    };
  },
});

/** A string that is a style object's value is checked once, by the Property visitor. */
function isStyleValue(node: TSESTree.Literal): boolean {
  const parent = node.parent;
  if (parent.type !== AST_NODE_TYPES.Property || parent.value !== node) return false;
  const name = keyName(parent.key);
  return name !== null && STYLE_KEYS.has(name);
}
