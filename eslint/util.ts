// Shared helpers for the t3dock lint rules: the rule factory, AST walking and optional type info.
import { ASTUtils, AST_NODE_TYPES, ESLintUtils, type ParserServicesWithTypeInformation, type TSESLint, type TSESTree } from "@typescript-eslint/utils";
import type * as ts from "typescript";

export const createRule = ESLintUtils.RuleCreator((name) => `eslint/rules/${name}.ts`);

type AnyContext = Readonly<TSESLint.RuleContext<string, readonly unknown[]>>;

export interface TypeInfo {
  readonly checker: ts.TypeChecker;
  readonly typeOf: (node: TSESTree.Node) => ts.Type;
  readonly services: ParserServicesWithTypeInformation;
}

/** The type checker when the file is linted with type information, else null (rules fall back to syntax). */
export function typeInfo(context: AnyContext): TypeInfo | null {
  const services = ESLintUtils.getParserServices(context, true);
  if (!hasProgram(services)) return null;
  return { checker: services.program.getTypeChecker(), typeOf: (node) => services.getTypeAtLocation(node), services };
}

const hasProgram = (services: ReturnType<typeof ESLintUtils.getParserServices>): services is ParserServicesWithTypeInformation => services.program !== null;

/** `foo(...)` -> "foo", `a.b.foo(...)` -> "foo", anything else -> null. */
export function calleeName(call: TSESTree.CallExpression): string | null {
  const callee = call.callee;
  if (callee.type === AST_NODE_TYPES.Identifier) return callee.name;
  if (callee.type === AST_NODE_TYPES.MemberExpression && !callee.computed && callee.property.type === AST_NODE_TYPES.Identifier) return callee.property.name;
  return null;
}

/** `a.b.c` -> `a`; `this.x` -> ThisExpression; receivers built by calls or literals -> null. */
export function rootOf(node: TSESTree.Node): TSESTree.Identifier | TSESTree.ThisExpression | null {
  let current: TSESTree.Node = node;
  while (current.type === AST_NODE_TYPES.MemberExpression || current.type === AST_NODE_TYPES.TSNonNullExpression || current.type === AST_NODE_TYPES.ChainExpression) {
    current = current.type === AST_NODE_TYPES.MemberExpression ? current.object : current.expression;
  }
  return current.type === AST_NODE_TYPES.Identifier || current.type === AST_NODE_TYPES.ThisExpression ? current : null;
}

/** The variable an identifier refers to, if it is declared in this file. */
export function variableOf(context: AnyContext, id: TSESTree.Identifier): TSESLint.Scope.Variable | null {
  return ASTUtils.findVariable(context.sourceCode.getScope(id), id);
}

export const isFunction = (node: TSESTree.Node): node is TSESTree.FunctionLike =>
  node.type === AST_NODE_TYPES.ArrowFunctionExpression || node.type === AST_NODE_TYPES.FunctionExpression || node.type === AST_NODE_TYPES.FunctionDeclaration;

/** Whether `inner` lies within `outer`'s source range. */
export const within = (inner: TSESTree.Node, outer: TSESTree.Node) => inner.range[0] >= outer.range[0] && inner.range[1] <= outer.range[1];

/** The parts of a union (or the type itself), without null and undefined. */
export function typeParts(type: ts.Type): ts.Type[] {
  const parts = type.isUnion() ? type.types : [type];
  // TypeFlags.Null | TypeFlags.Undefined (65536 | 32768), inlined to avoid a runtime dependency on typescript.
  return parts.filter((part) => (part.flags & (65536 | 32768)) === 0);
}

/** Static string content of a literal or a template's fixed parts, else null. */
export function staticText(node: TSESTree.Node): string | null {
  if (node.type === AST_NODE_TYPES.Literal && typeof node.value === "string") return node.value;
  if (node.type === AST_NODE_TYPES.TemplateLiteral) return node.quasis.map((q) => q.value.cooked ?? q.value.raw).join(" ");
  return null;
}
