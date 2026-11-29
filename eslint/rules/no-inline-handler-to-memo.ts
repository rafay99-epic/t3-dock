import { AST_NODE_TYPES, type TSESTree } from "@typescript-eslint/utils";
import { createRule, typeInfo } from "../util.ts";

const MEMO_TYPES = new Set(["MemoExoticComponent", "NamedExoticComponent"]);
const FRESH = new Map<string, string>([
  [AST_NODE_TYPES.ArrowFunctionExpression, "an inline function"],
  [AST_NODE_TYPES.FunctionExpression, "an inline function"],
  [AST_NODE_TYPES.ObjectExpression, "an object literal"],
  [AST_NODE_TYPES.ArrayExpression, "an array literal"],
]);

const isMemoCall = (node: TSESTree.Node | null | undefined): boolean => {
  if (node?.type !== AST_NODE_TYPES.CallExpression) return false;
  const callee = node.callee;
  if (callee.type === AST_NODE_TYPES.Identifier) return callee.name === "memo";
  return callee.type === AST_NODE_TYPES.MemberExpression && callee.property.type === AST_NODE_TYPES.Identifier && callee.property.name === "memo";
};

export default createRule({
  name: "no-inline-handler-to-memo",
  meta: {
    type: "suggestion",
    docs: { description: "Don't pass inline functions or object literals to memoized components." },
    messages: { fresh: "`{{prop}}` gets {{what}}, a new value every render, which defeats `memo` on <{{component}}>. Hoist it or use useCallback/useMemo." },
    schema: [],
  },
  defaultOptions: [],
  create(context) {
    const types = typeInfo(context);
    const localMemo = new Set<string>();
    const isMemoComponent = (name: TSESTree.JSXIdentifier) => {
      if (types === null) return localMemo.has(name.name);
      const type = types.typeOf(name);
      return MEMO_TYPES.has(type.aliasSymbol?.getName() ?? type.getSymbol()?.getName() ?? "");
    };
    const elements: TSESTree.JSXOpeningElement[] = [];
    const check = (node: TSESTree.JSXOpeningElement) => {
      if (node.name.type !== AST_NODE_TYPES.JSXIdentifier || !/^[A-Z]/.test(node.name.name) || !isMemoComponent(node.name)) return;
      for (const attribute of node.attributes) {
        if (attribute.type !== AST_NODE_TYPES.JSXAttribute || attribute.name.type !== AST_NODE_TYPES.JSXIdentifier || attribute.name.name === "key") continue;
        if (attribute.value?.type !== AST_NODE_TYPES.JSXExpressionContainer) continue;
        const what = FRESH.get(attribute.value.expression.type);
        if (what !== undefined) context.report({ node: attribute, messageId: "fresh", data: { prop: attribute.name.name, what, component: node.name.name } });
      }
    };
    return {
      VariableDeclarator(node) {
        if (node.id.type === AST_NODE_TYPES.Identifier && isMemoCall(node.init)) localMemo.add(node.id.name);
      },
      JSXOpeningElement(node) {
        elements.push(node);
      },
      "Program:exit"() {
        for (const node of elements) check(node);
      },
    };
  },
});
