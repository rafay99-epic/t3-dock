import noSecretLogging from "./no-secret-logging.ts";
import { syntaxTester } from "../tester.ts";

syntaxTester.run("no-secret-logging", noSecretLogging, {
  valid: [
    `Effect.logDebug("Paired", { hasToken: true, label });`,
    `Effect.logInfo("Usage", { maxTokens, tokenCount });`,
    `sink.write({ level: "info", message: "connected" });`,
    `logger.write(token);`,
  ],
  invalid: [
    { code: `Effect.logDebug("Paired", { token });`, errors: [{ messageId: "secret" }] },
    { code: `Effect.logWarning(\`ticket \${res.ticket}\`);`, errors: [{ messageId: "secret" }] },
    { code: `Effect.annotateLogs({ headers: { authorization: h } });`, errors: [{ messageId: "secret" }] },
    { code: `this.sink.write({ level: "info", message: "x", fields: { apiKey } });`, errors: [{ messageId: "secret" }] },
    { code: `Effect.log(accessToken);`, errors: [{ messageId: "secret" }] },
  ],
});
