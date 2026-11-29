import rule from "./no-floating-effect.ts";
import { syntaxTester, typedTester } from "../tester.ts";

const prelude = `import * as Effect from "effect/Effect"; declare const on: (listener: () => void) => void;`;

typedTester.run("no-floating-effect (typed)", rule, {
  valid: [
    `${prelude} Effect.runSync(Effect.log("hi"));`,
    `${prelude} const program = Effect.gen(function* () { yield* Effect.log("hi"); });`,
    `${prelude} const make = () => Effect.log("hi");`,
    `${prelude} on(() => Effect.runSync(Effect.log("hi")));`,
    // A Fiber from runFork is not an Effect.
    `${prelude} Effect.runFork(Effect.log("hi"));`,
  ],
  invalid: [
    { code: `${prelude} Effect.log("dropped");`, errors: [{ messageId: "floating" }] },
    { code: `${prelude} void Effect.log("dropped").pipe(Effect.annotateLogs({ a: 1 }));`, errors: [{ messageId: "floating" }] },
    { code: `${prelude} export const p = Effect.gen(function* () { Effect.log("not yielded"); });`, errors: [{ messageId: "floating" }] },
    { code: `${prelude} on(() => Effect.log("never runs"));`, errors: [{ messageId: "voidCallback" }] },
  ],
});

syntaxTester.run("no-floating-effect (untyped)", rule, {
  valid: [`Effect.runFork(program);`, `const later = Effect.log("x");`],
  invalid: [{ code: `Effect.logInfo("dropped");`, errors: [{ messageId: "floating" }] }],
});
