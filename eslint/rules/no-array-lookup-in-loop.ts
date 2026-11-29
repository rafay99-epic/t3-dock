// t3dock/no-array-lookup-in-loop
// A linear lookup (`find`, `filter`, `includes`, `indexOf`, `some`, ...) on an array, inside a loop body
// or an iteration callback (`map`, `forEach`, `filter`, ...), is O(n*m): fine for 10 items, a stall for a
// 2000-item transcript. Build a Map or Set once, outside the loop.
//
// Low noise by design:
// - only arrays declared outside the loop count (looking through `row.children` per row is linear);
// - array literals (`["a", "b"].includes(x)`) and tuples are small and fixed, so they're skipped, and so
//   are loops over them or over SCREAMING_CASE constants (`EFFORT_IDS.flatMap(...)`);
// - with type information, the receiver must be an array (string `.includes` never fires) and the
//   iterated value must be an array, Map or Set (so `Effect.map`, `Stream.filter` are not loops);
// - without type information only array-only methods count and capitalized namespaces are skipped.
import { AST_NODE_TYPES, type TSESTree } from "@typescript-eslint/utils";
import { createRule, isFunction, rootOf, typeInfo, typeParts, variableOf, within, type TypeInfo } from "../util.ts";

const LOOKUPS = new Set(["find", "findIndex", "findLast", "findLastIndex", "filter", "includes", "indexOf", "lastIndexOf", "some"]);
/** Lookups that only arrays have, for files linted without type information. */
const ARRAY_ONLY = new Set(["find", "findIndex", "findLast", "findLastIndex", "filter", "some"]);
const ITERATORS = new Set(["map", "forEach", "flatMap", "filter", "reduce", "some", "every", "find", "findIndex"]);
const COLLECTIONS = /^(Readonly)?(Map|Set)$/;

const isArray = (types: TypeInfo, node: TSESTree.Node) => {
  const parts = typeParts(types.typeOf(node));
  return parts.length > 0 && parts.every((t) => types.checker.isArrayType(t));
};

const isIterable = (types: TypeInfo, node: TSESTree.Node) => {
  const parts = typeParts(types.typeOf(node));
  return parts.length > 0 && parts.every((t) => types.checker.isArrayType(t) || types.checker.isTupleType(t) || COLLECTIONS.test(t.getSymbol()?.getName() ?? ""));
};

/** A literal array or a SCREAMING_CASE constant: a small fixed list, so iterating it isn't a hot loop. */
const isFixedList = (node: TSESTree.Node) => {
  if (node.type === AST_NODE_TYPES.ArrayExpression) return true;
  const root = rootOf(node);
  return root?.type === AST_NODE_TYPES.Identifier && /^[A-Z][A-Z0-9_]+$/.test(root.name);
};

/** The loop (statement or iteration callback) whose body runs `node` repeatedly, if any. */
function enclosingLoop(node: TSESTree.Node, types: TypeInfo | null): TSESTree.Node | null {
  let child: TSESTree.Node = node;
  for (let parent = node.parent; parent; child = parent, parent = parent.parent) {
    switch (parent.type) {
      case AST_NODE_TYPES.ForStatement:
        if (child !== parent.init) return parent;
        break;
      case AST_NODE_TYPES.ForOfStatement:
      case AST_NODE_TYPES.ForInStatement:
        if (child === parent.body && !isFixedList(parent.right)) return parent;
        break;
      case AST_NODE_TYPES.WhileStatement:
      case AST_NODE_TYPES.DoWhileStatement:
        return parent;
      default:
        if (isFunction(parent)) {
          const iterated = iteratedBy(parent, types);
          if (iterated === null) return null;
          if (!isFixedList(iterated)) return parent;
        }
    }
  }
  return null;
}

/** For `xs.map((x) => ...)`, the collection `xs` the callback iterates; null when `fn` isn't such a callback. */
function iteratedBy(fn: TSESTree.FunctionLike, types: TypeInfo | null): TSESTree.Expression | null {
  const call = fn.parent;
  if (call?.type !== AST_NODE_TYPES.CallExpression || call.arguments[0] !== fn) return null;
  const callee = call.callee;
  if (callee.type !== AST_NODE_TYPES.MemberExpression || callee.computed || callee.property.type !== AST_NODE_TYPES.Identifier) return null;
  if (!ITERATORS.has(callee.property.name)) return null;
  if (types) return isIterable(types, callee.object) ? callee.object : null;
  // Untyped: `Effect.map`, `Stream.filter` are namespaces, not collections.
  const root = rootOf(callee.object);
  return root?.type === AST_NODE_TYPES.Identifier && /^[A-Z][a-z]/.test(root.name) ? null : callee.object;
}

export default createRule({
  name: "no-array-lookup-in-loop",
  meta: {
    type: "suggestion",
    docs: { description: "No linear array lookups inside loops; index into a Map or Set built once." },
    messages: { lookup: "`{{name}}.{{method}}` scans an array on every iteration (O(n*m)). Build a Map or Set from `{{name}}` once, outside the loop." },
    schema: [],
  },
  defaultOptions: [],
  create(context) {
    const types = typeInfo(context);
    /** One report per array per loop: three lookups on `projects` in one loop are one fix. */
    const reported = new Map<TSESTree.Node, Set<string>>();
    return {
      CallExpression(node) {
        const callee = node.callee;
        if (callee.type !== AST_NODE_TYPES.MemberExpression || callee.computed || callee.property.type !== AST_NODE_TYPES.Identifier) return;
        const method = callee.property.name;
        if (!LOOKUPS.has(method) || callee.object.type === AST_NODE_TYPES.ArrayExpression) return;
        if (types === null && !ARRAY_ONLY.has(method)) return;
        const root = rootOf(callee.object);
        if (root === null) return;
        const loop = enclosingLoop(node, types);
        if (loop === null) return;
        // Declared inside the loop (the loop variable, a per-item field): a per-item scan, not n*m.
        if (root.type === AST_NODE_TYPES.Identifier) {
          const defs = variableOf(context, root)?.defs ?? [];
          if (defs.some((def) => within(def.name, loop))) return;
        }
        if (types !== null && !isArray(types, callee.object)) return;
        const name = context.sourceCode.getText(callee.object);
        const names = reported.get(loop) ?? new Set<string>();
        if (names.has(name)) return;
        reported.set(loop, names.add(name));
        context.report({ node, messageId: "lookup", data: { name, method } });
      },
    };
  },
});
