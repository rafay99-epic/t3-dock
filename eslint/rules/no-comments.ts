import { createRule } from "../util.ts";

const DIRECTIVE = /^\s*(eslint-disable(-next-line|-line)?|eslint-enable|@ts-expect-error)\b/;
const TRIPLE_SLASH = /^\/\s*<reference\b/;

export default createRule({
  name: "no-comments",
  meta: {
    type: "suggestion",
    docs: { description: "No comments: names and types carry the meaning. Only lint and type directives are allowed." },
    messages: { comment: "Comments are not allowed in this repo. Rename, extract or type the code so it explains itself." },
    schema: [],
  },
  defaultOptions: [],
  create(context) {
    return {
      Program() {
        const { text } = context.sourceCode;
        for (const comment of context.sourceCode.getAllComments()) {
          const shebang = comment.range[0] === 0 && text.startsWith("#!");
          if (shebang || DIRECTIVE.test(comment.value) || TRIPLE_SLASH.test(comment.value)) continue;
          context.report({ loc: comment.loc, messageId: "comment" });
        }
      },
    };
  },
});
