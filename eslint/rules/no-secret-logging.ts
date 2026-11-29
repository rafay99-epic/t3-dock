// t3dock/no-secret-logging
// Tokens never reach a log. The sink redacts known field names, but that is the last net: this rule
// flags passing a secret-named value (token, secret, password, apiKey, authorization, ticket,
// credential, or names ending in those, like accessToken) to Effect.log*, Effect.annotateLogs or a
// sink's write, as an argument, a member (`x.token`) or an object property (`{ token }`).
// LLM usage names (maxTokens, tokenCount) don't match: the secret word must end the name.
import { AST_NODE_TYPES, type TSESTree } from "@typescript-eslint/utils";
import { createRule, rootOf } from "../util.ts";

const SECRET_NAME = /(token|secret|password|passwd|apikey|api_key|authorization|ticket|credentials?)$/i;
/** Booleans about a secret (hasToken, isPassword) are fine to log. */
const isSecretName = (name: string) => SECRET_NAME.test(name) && !/^(has|is|no|missing)[A-Z_]/.test(name);
const LOG_METHODS = /^(log|logTrace|logDebug|logInfo|logWarning|logError|logFatal|annotateLogs)$/;

/** Effect.log*(...) / Effect.annotateLogs(...) / sink.write(...) / this.sink.write(...). */
function isLogCall(call: TSESTree.CallExpression): boolean {
  const callee = call.callee;
  if (callee.type !== AST_NODE_TYPES.MemberExpression || callee.computed || callee.property.type !== AST_NODE_TYPES.Identifier) return false;
  const method = callee.property.name;
  const receiver = callee.object;
  if (receiver.type === AST_NODE_TYPES.Identifier && receiver.name === "Effect") return LOG_METHODS.test(method);
  if (method !== "write") return false;
  const name = receiver.type === AST_NODE_TYPES.Identifier ? receiver.name : receiver.type === AST_NODE_TYPES.MemberExpression && receiver.property.type === AST_NODE_TYPES.Identifier ? receiver.property.name : "";
  return /sink$/i.test(name);
}

/** `session.auth.token` -> "session...token", for the message. */
const describeMember = (member: TSESTree.MemberExpression) => {
  const root = rootOf(member);
  const property = member.property.type === AST_NODE_TYPES.Identifier ? member.property.name : "?";
  return root?.type === AST_NODE_TYPES.Identifier ? `${root.name}...${property}` : property;
};

/** The secret-looking name inside a log argument, if any (searches object literals and members). */
function secretIn(node: TSESTree.Node, depth = 0): string | null {
  if (depth > 3) return null;
  switch (node.type) {
    case AST_NODE_TYPES.Identifier:
      return isSecretName(node.name) ? node.name : null;
    case AST_NODE_TYPES.MemberExpression:
      if (!node.computed && node.property.type === AST_NODE_TYPES.Identifier && isSecretName(node.property.name)) return describeMember(node);
      return null;
    case AST_NODE_TYPES.ObjectExpression:
      for (const property of node.properties) {
        if (property.type === AST_NODE_TYPES.SpreadElement) continue;
        const key = !property.computed && property.key.type === AST_NODE_TYPES.Identifier ? property.key.name : property.key.type === AST_NODE_TYPES.Literal ? String(property.key.value) : null;
        if (key !== null && isSecretName(key)) return key;
        const inner = secretIn(property.value, depth + 1);
        if (inner !== null) return inner;
      }
      return null;
    case AST_NODE_TYPES.TemplateLiteral:
      for (const expression of node.expressions) {
        const inner = secretIn(expression, depth + 1);
        if (inner !== null) return inner;
      }
      return null;
    default:
      return null;
  }
}

export default createRule({
  name: "no-secret-logging",
  meta: {
    type: "problem",
    docs: { description: "Never pass tokens, secrets or authorization values to the logger." },
    messages: { secret: "`{{name}}` looks like a secret; don't log it (log that it exists, or its length, instead)." },
    schema: [],
  },
  defaultOptions: [],
  create(context) {
    return {
      CallExpression(node) {
        if (!isLogCall(node)) return;
        for (const argument of node.arguments) {
          const name = secretIn(argument);
          if (name !== null) context.report({ node: argument, messageId: "secret", data: { name } });
        }
      },
    };
  },
});
