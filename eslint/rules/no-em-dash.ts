import type { TSESTree } from "@typescript-eslint/utils";
import { createRule } from "../util.ts";

const EM_DASH = "\u2014";

export default createRule({
  name: "no-em-dash",
  meta: {
    type: "suggestion",
    docs: { description: "No em dash characters in strings, JSX text or comments." },
    messages: { dash: "Em dash: use a colon, comma, period or a plain hyphen instead." },
    schema: [],
  },
  defaultOptions: [],
  create(context) {
    const check = (node: TSESTree.Node | TSESTree.Comment, text: string) => {
      if (text.includes(EM_DASH)) context.report({ loc: node.loc, messageId: "dash" });
    };
    return {
      Literal(node) {
        if (typeof node.value === "string") check(node, node.raw);
      },
      TemplateElement(node) {
        check(node, node.value.raw);
      },
      JSXText(node) {
        check(node, node.raw);
      },
      Program() {
        for (const comment of context.sourceCode.getAllComments()) check(comment, comment.value);
      },
    };
  },
});
