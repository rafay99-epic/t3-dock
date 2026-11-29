// RuleTester wired to node:test, in two flavours: syntax-only and type-aware (code is linted as
// eslint/fixture/file.ts or react.tsx with that folder's tsconfig, so `effect` and `react` resolve).
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { RuleTester } from "@typescript-eslint/rule-tester";

RuleTester.afterAll = after;
RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

export const syntaxTester = new RuleTester({ languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } } });

export const typedTester = new RuleTester({
  languageOptions: {
    parserOptions: {
      projectService: true,
      tsconfigRootDir: fileURLToPath(new URL("fixture", import.meta.url)),
    },
  },
});
