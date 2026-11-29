// Bundles the extension host (Node, CommonJS) and the chat webview (browser, IIFE + CSS).
// `--watch` rebuilds on change without minifying.
import { readFileSync } from "node:fs";
import * as esbuild from "esbuild";

const watch = process.argv.includes("--watch");
const common = { bundle: true, sourcemap: watch ? "inline" : false, minify: !watch, logLevel: "info" };

const contexts = await Promise.all([
  esbuild.context({
    ...common,
    entryPoints: ["src/extension.ts"],
    outfile: "out/extension.cjs",
    platform: "node",
    format: "cjs",
    target: "node20",
    external: ["vscode"],
    // The contracts tag this build was synced against, for the server version notice.
    define: { __CONTRACTS_VERSION__: JSON.stringify(readFileSync("vendor/contracts/VERSION", "utf8").trim()) },
  }),
  esbuild.context({
    ...common,
    entryPoints: ["webview/main.tsx"],
    outfile: "out/webview.js",
    platform: "browser",
    format: "iife",
    target: "es2022",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": JSON.stringify(watch ? "development" : "production") },
  }),
]);

if (watch) {
  await Promise.all(contexts.map((c) => c.watch()));
} else {
  await Promise.all(contexts.map((c) => c.rebuild()));
  await Promise.all(contexts.map((c) => c.dispose()));
}
