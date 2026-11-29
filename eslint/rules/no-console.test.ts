import noConsole from "./no-console.ts";
import { syntaxTester } from "../tester.ts";

syntaxTester.run("no-console", noConsole, {
  valid: [`Effect.log("x");`, `send({ type: "log", level: "info", message: "x" });`],
  invalid: [
    { code: `console.log("x");`, options: [{ use: "Effect.log" }], errors: [{ messageId: "console", data: { method: "log", use: "Effect.log" } }] },
    { code: `console["warn"]("x");`, errors: [{ messageId: "console", data: { method: "*", use: "the logger" } }] },
  ],
});
