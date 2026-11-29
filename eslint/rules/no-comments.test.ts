import noComments from "./no-comments.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { commentProblems } from "../css.ts";
import { syntaxTester } from "../tester.ts";

syntaxTester.run("no-comments", noComments, {
  valid: [
    `const a = "// not a comment";`,
    `const a = <p>// plain text</p>;`,
    `// @ts-expect-error -- wrong on purpose\nconst a: number = "x";`,
    `/// <reference types="node" />\nconst a = 1;`,
    `#!/usr/bin/env node\nconst a = 1;`,
  ],
  invalid: [
    { code: `// explains a\nconst a = 1;`, errors: [{ messageId: "comment" }] },
    { code: `const a = 1; // trailing`, errors: [{ messageId: "comment" }] },
    { code: `/** docs */\nexport const a = 1;`, errors: [{ messageId: "comment" }] },
    { code: `const a = <p>{/* note */}</p>;`, errors: [{ messageId: "comment" }] },
  ],
});

test("no-comments in CSS: flags block comments, not comment-like strings", () => {
  assert.equal(commentProblems(`a { color: red; } /* note */`).length, 1);
  assert.equal(commentProblems(`a::before { content: "/* not a comment */"; }`).length, 0);
});
