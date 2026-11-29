// Bundles the extension host (Node, CommonJS) and the panel (browser, IIFE), and copies the panel's CSS
// and codicons into out/. `--watch` rebuilds on change; `--dev` builds once unminified with source maps.
import { copyFileSync, globSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import * as esbuild from "esbuild";

const watch = process.argv.includes("--watch");
// --dev: readable output with source maps, for debugging (F5 and the live harness use it).
const dev = watch || process.argv.includes("--dev");
const common = { bundle: true, sourcemap: dev ? "inline" : false, minify: !dev, logLevel: "warning", legalComments: "none" };

// --out=<dir>: build somewhere else (parallel work without clobbering out/).
const outDir = process.argv.find((a) => a.startsWith("--out="))?.slice(6) ?? "out";
mkdirSync(outDir, { recursive: true });
/** panel.css first, then each feature's stylesheet (webview/components/<feature>/<feature>.css). */
const copyAssets = () => {
  const sheets = ["webview/panel.css", ...globSync("webview/components/**/*.css").sort()];
  writeFileSync(`${outDir}/panel.css`, sheets.map((f) => `/* ${f} */\n${readFileSync(f, "utf8")}`).join("\n"));
  copyFileSync("node_modules/@vscode/codicons/dist/codicon.css", `${outDir}/codicon.css`);
  copyFileSync("node_modules/@vscode/codicons/dist/codicon.ttf", `${outDir}/codicon.ttf`);
};

const contexts = await Promise.all([
  esbuild.context({
    ...common,
    entryPoints: ["src/extension.ts"],
    outfile: `${outDir}/extension.cjs`,
    platform: "node",
    format: "cjs",
    target: "node20",
    external: ["vscode"],
    // The T3 tag this build vendored, for the server version notice and diagnostics.
    define: { __CONTRACTS_VERSION__: JSON.stringify(readFileSync("vendor/t3/VERSION", "utf8").trim()) },
  }),
  esbuild.context({
    ...common,
    entryPoints: ["webview/main.tsx"],
    outfile: `${outDir}/panel.js`,
    platform: "browser",
    format: "iife",
    target: "es2022",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": JSON.stringify(dev ? "development" : "production") },
    plugins: [{ name: "assets", setup: (build) => build.onEnd(copyAssets) }],
  }),
]);

if (watch) await Promise.all(contexts.map((c) => c.watch()));
else {
  await Promise.all(contexts.map((c) => c.rebuild()));
  await Promise.all(contexts.map((c) => c.dispose()));
}
