// t3dock/no-floating-effect (src/)
// An Effect is a description: creating one does nothing until it is yielded, returned, run or piped
// into a run. A dropped Effect is a silent no-op bug (a log that never prints, a ref that never updates).
// Flags:
// - an expression statement (or `void x`) whose value is an Effect;
// - an arrow function whose body is an Effect, passed where a void callback is expected
//   (`emitter.on(() => SubscriptionRef.set(...))`), so the Effect is built and thrown away.
// Type-aware: an Effect is any type with Effect's "~effect/Effect" type id. Without type information it
// falls back to statements calling `Effect.<fn>(...)` other than the run* functions.
import { AST_NODE_TYPES, type TSESTree } from "@typescript-eslint/utils";
import type * as ts from "typescript";
import { createRule, typeInfo, typeParts, type TypeInfo } from "../util.ts";

const EFFECT_TYPE_ID = "~effect/Effect";
// ts.TypeFlags.Void | Undefined (16384 | 32768), inlined to avoid a runtime dependency on typescript.
const VOIDISH = 16384 | 32768;

const isEffectType = (type: ts.Type) => typeParts(type).some((part) => part.getProperty(EFFECT_TYPE_ID) !== undefined);

/** Untyped fallback: `Effect.foo(...)` (or `Effect.foo(...).pipe(...)`) that isn't a run. */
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

/** Whether the arrow function sits where a callback returning void is expected. */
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
        // Directives ("use strict") and yield/await statements consume their operand.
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
