import assert from "node:assert/strict";
import { test } from "node:test";
import { animationProblems } from "../css.ts";
import rule from "./no-repainting-animation.ts";
import { syntaxTester } from "../tester.ts";

syntaxTester.run("no-repainting-animation", rule, {
  valid: [
    `const a = <i className="codicon codicon-loading codicon-modifier-spin" />;`,
    `const a = <div style={{ animation: "fade-in 120ms ease-out" }} />;`,
    `const css = "transition: opacity 120ms";`,
    `const a = <div className="row pulse-count" />;`,
  ],
  invalid: [
    { code: `const a = <div className="row shimmer" />;`, errors: [{ messageId: "className" }] },
    { code: `const a = <div className={\`row animate-pulse \${x}\`} />;`, errors: [{ messageId: "className" }] },
    { code: `const a = <div style={{ animation: "glow 2s ease infinite" }} />;`, errors: [{ messageId: "css" }] },
    { code: `const s = { animationIterationCount: "infinite" };`, errors: [{ messageId: "css" }] },
    { code: "const css = `@keyframes shimmer { from { opacity: 0 } }`;", errors: [{ messageId: "css" }] },
  ],
});

test("css: only the codicon spin may loop; one-shot animations are fine", () => {
  assert.deepEqual(animationProblems(".a { animation: codicon-spin 1.5s steps(30) infinite; }"), []);
  assert.deepEqual(animationProblems(".a { animation: fade-in 120ms ease-out; } /* animation: pulse 1s infinite */"), []);
  assert.equal(animationProblems(".a { animation: blink 1s infinite; }").length, 1);
  assert.equal(animationProblems("@keyframes pulse { to { opacity: .5 } } .a { animation-name: pulse; }").length, 2);
});
