import noEmDash from "./no-em-dash.ts";
import { syntaxTester } from "../tester.ts";

// Built from the code point so this file stays free of the character itself.
const DASH = String.fromCodePoint(0x2014);

syntaxTester.run("no-em-dash", noEmDash, {
  valid: [`const a = "one - two";`, `// one: two`, `const a = <p>one, two</p>;`],
  invalid: [
    { code: `const a = "one ${DASH} two";`, errors: [{ messageId: "dash" }] },
    { code: `// note ${DASH} here\nconst a = 1;`, errors: [{ messageId: "dash" }] },
    { code: `const a = <p>one ${DASH} two</p>;`, errors: [{ messageId: "dash" }] },
    { code: `const a = \`x ${DASH} \${y}\`;`, errors: [{ messageId: "dash" }] },
  ],
});
