import { defineConfig, globalIgnores } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";
import t3dock from "./eslint/plugin.ts";

export default defineConfig(
  globalIgnores(["vendor/**", "out/**", "eslint/fixture/**", "**/*.vsix"]),

  {
    files: ["**/*.{ts,tsx,mjs,cjs,js}"],
    plugins: { t3dock },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "t3dock/no-comments": "error",
      "t3dock/no-em-dash": "error",
      "t3dock/no-inner-html": "error",
    },
  },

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
