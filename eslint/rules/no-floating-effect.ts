import { AST_NODE_TYPES, type TSESTree } from "@typescript-eslint/utils";
import type * as ts from "typescript";
import { createRule, typeInfo, typeParts, type TypeInfo } from "../util.ts";

const EFFECT_TYPE_ID = "~effect/Effect";
const VOIDISH = 16384 | 32768;

const isEffectType = (type: ts.Type) => typeParts(type).some((part) => part.getProperty(EFFECT_TYPE_ID) !== undefined);

function looksLikeEffect(node: TSESTree.Expression): boolean {
  let current: TSESTree.Node = node;
  while (current.type === AST_NODE_TYPES.CallExpression && current.callee.type === AST_NODE_TYPES.MemberExpression) {
    const callee: TSESTree.MemberExpression = current.callee;
    if (callee.object.type === AST_NODE_TYPES.Identifier && callee.object.name === "Effect") {
      return callee.property.type === AST_NODE_TYPES.Identifier && !callee.property.name.startsWith("run");
    }
    current = callee.object;
  }
  return false;
}

function expectsVoid(types: TypeInfo, fn: TSESTree.ArrowFunctionExpression): boolean {
  const contextual = types.checker.getContextualType(types.services.esTreeNodeToTSNodeMap.get(fn));
  if (contextual === undefined) return false;
  const signatures = typeParts(contextual).flatMap((part) => part.getCallSignatures());
  return signatures.length > 0 && signatures.every((signature) => (signature.getReturnType().flags & VOIDISH) !== 0);
}

export default createRule({
  name: "no-floating-effect",
  meta: {
    type: "problem",
    docs: { description: "Every Effect is yielded, returned, run or piped into a run." },
    messages: {
      floating: "This Effect is created and dropped, so it never runs. yield* it, return it, or run it (runtime.runFork / Effect.runSync).",
      voidCallback: "This callback returns an Effect where a void callback is expected, so it never runs. Run it inside the callback.",
    },
    schema: [],
  },
  defaultOptions: [],
  create(context) {
    const types = typeInfo(context);
    const isEffect = (node: TSESTree.Expression) => (types === null ? looksLikeEffect(node) : isEffectType(types.typeOf(node)));
    return {
      ExpressionStatement(node) {
        if (node.directive !== undefined || node.expression.type === AST_NODE_TYPES.YieldExpression || node.expression.type === AST_NODE_TYPES.AwaitExpression) return;
        const expression = node.expression.type === AST_NODE_TYPES.UnaryExpression && node.expression.operator === "void" ? node.expression.argument : node.expression;
        if (isEffect(expression)) context.report({ node, messageId: "floating" });
      },
      ArrowFunctionExpression(node) {
        if (types === null || node.body.type === AST_NODE_TYPES.BlockStatement) return;
        if (isEffectType(types.typeOf(node.body)) && expectsVoid(types, node)) context.report({ node: node.body, messageId: "voidCallback" });
      },
    };
  },
});
