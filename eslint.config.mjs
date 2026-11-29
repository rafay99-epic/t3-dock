// ESLint flat config. Type-aware typescript-eslint over every TS project (src + test, webview, eslint),
// React hooks rules for the panel, and our own rules from eslint/plugin.ts (t3dock/*). vendor/ is T3's
// code and is never linted. .css files are checked by scripts/check-css.mjs (`pnpm lint` runs both).
import { defineConfig, globalIgnores } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";
import t3dock from "./eslint/plugin.ts";

export default defineConfig(
  globalIgnores(["vendor/**", "out/**", "eslint/fixture/**", "**/*.vsix"]),

  // Everything we write, TS or JS.
  {
    files: ["**/*.{ts,tsx,mjs,cjs,js}"],
    plugins: { t3dock },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "t3dock/no-em-dash": "error",
      "t3dock/no-inner-html": "error",
    },
  },

  // TypeScript, type-aware. Each file is checked against its nearest tsconfig (projectService).
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { "@typescript-eslint": tseslint.plugin },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unsafe-argument": "error",
      "@typescript-eslint/no-unsafe-assignment": "error",
      "@typescript-eslint/no-unsafe-call": "error",
      "@typescript-eslint/no-unsafe-member-access": "error",
      "@typescript-eslint/no-unsafe-return": "error",
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
      "t3dock/no-array-lookup-in-loop": "error",
    },
  },

  // Extension host.
  {
    files: ["src/**/*.ts"],
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      "t3dock/no-floating-effect": "error",
      "t3dock/no-console": ["error", { use: "Effect.log*" }],
      "t3dock/no-secret-logging": "error",
    },
  },
  {
    files: ["src/panel/**/*.ts"],
    rules: { "t3dock/no-full-transcript-post": "error" },
  },

  // Panel (webview).
  {
    files: ["webview/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
      "t3dock/no-console": ["error", { use: 'send({ type: "log" })' }],
      "t3dock/no-inline-handler-to-memo": "error",
      "t3dock/no-repainting-animation": "error",
    },
  },
);
