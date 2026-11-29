import { AST_NODE_TYPES, type TSESLint, type TSESTree } from "@typescript-eslint/utils";
import { calleeName, createRule, isFunction, variableOf } from "../util.ts";

const POSTERS = new Set(["post", "postMessage"]);

type Context = Readonly<TSESLint.RuleContext<"notDiffed" | "fullList", []>>;

const isDiffRowsCall = (node: TSESTree.Node | null | undefined): node is TSESTree.CallExpression =>
  node?.type === AST_NODE_TYPES.CallExpression && calleeName(node) === "diffRows";

function propertyNamed(object: TSESTree.ObjectExpression, name: string): TSESTree.Property | undefined {
  return object.properties.find(
    (p): p is TSESTree.Property =>
      p.type === AST_NODE_TYPES.Property && !p.computed && ((p.key.type === AST_NODE_TYPES.Identifier && p.key.name === name) || (p.key.type === AST_NODE_TYPES.Literal && p.key.value === name)),
  );
}

function fromDiffRows(context: Context, node: TSESTree.Node): boolean {
  if (node.type === AST_NODE_TYPES.MemberExpression) {
    if (isDiffRowsCall(node.object)) return true;
    return node.object.type === AST_NODE_TYPES.Identifier && declaredFrom(context, node.object, (init) => isDiffRowsCall(init));
  }
  if (node.type !== AST_NODE_TYPES.Identifier) return false;
  return declaredFrom(context, node, (init, id) => (id.type === AST_NODE_TYPES.ObjectPattern && isDiffRowsCall(init)) || fromDiffRows(context, init));
}

function declaredFrom(context: Context, id: TSESTree.Identifier, check: (init: TSESTree.Expression, target: TSESTree.Node) => boolean): boolean {
  const defs = variableOf(context, id)?.defs ?? [];
  return defs.length > 0 && defs.every((def) => def.node.type === AST_NODE_TYPES.VariableDeclarator && def.node.init !== null && check(def.node.init, def.node.id));
}

function insidePostArgument(node: TSESTree.Node): boolean {
  let child: TSESTree.Node = node;
  for (let parent = node.parent; parent; child = parent, parent = parent.parent) {
    if (isFunction(parent)) return false;
    if (parent.type === AST_NODE_TYPES.CallExpression && parent.callee !== child && POSTERS.has(calleeName(parent) ?? "")) return true;
  }
  return false;
}

export default createRule({
  name: "no-full-transcript-post",
  meta: {
    type: "problem",
    docs: { description: "Post transcript changes as diffRows patches, never the full row list." },
    messages: {
      notDiffed: "A rows message must carry a patch from diffRows(previous, rows), not a hand-built or full row list.",
      fullList: "Don't post transcriptRows(...) to the panel; diff it with diffRows and post the patch.",
    },
    schema: [],
  },
  defaultOptions: [],
  create(context) {
    return {
      ObjectExpression(node) {
        const type = propertyNamed(node, "type");
        if (type?.value.type !== AST_NODE_TYPES.Literal || type.value.value !== "rows") return;
        const patch = propertyNamed(node, "patch");
        if (patch === undefined || !fromDiffRows(context, patch.value)) context.report({ node: patch ?? node, messageId: "notDiffed" });
      },
      CallExpression(node) {
        if (calleeName(node) === "transcriptRows" && insidePostArgument(node)) context.report({ node, messageId: "fullList" });
      },
    };
  },
});
