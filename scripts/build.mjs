// Bundles the extension host (Node, CommonJS), the chat webview, and the T3 tab (browser, IIFE),
// and builds the T3 tab's CSS with Tailwind from T3 web's vendored index.css.
// `--watch` rebuilds on change without minifying.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import * as esbuild from "esbuild";

/** T3 web's `~/` import alias, pointing at the vendored apps/web/src. */
const t3WebAlias = {
  name: "t3-web-alias",
  setup(build) {
    const webSrc = path.resolve("vendor/t3/apps/web/src");
    build.onResolve({ filter: /^~\// }, (args) => build.resolve("./" + args.path.slice(2), { resolveDir: webSrc, kind: args.kind }));
  },
};

const watch = process.argv.includes("--watch");
// `--tab-only --out=<dir>` builds just the T3 tab into <dir> (parallel work without clobbering out/).
const tabOnly = process.argv.includes("--tab-only");
const outDir = process.argv.find((a) => a.startsWith("--out="))?.slice(6) ?? "out";
const common = { bundle: true, sourcemap: watch ? "inline" : false, minify: !watch, logLevel: "info" };

const contexts = await Promise.all([
  ...(tabOnly ? [] : [esbuild.context({
    ...common,
    entryPoints: ["src/extension.ts"],
    outfile: "out/extension.cjs",
    platform: "node",
    format: "cjs",
    target: "node20",
    external: ["vscode"],
    // The contracts tag this build was synced against, for the server version notice.
    define: { __CONTRACTS_VERSION__: JSON.stringify(readFileSync("vendor/t3/VERSION", "utf8").trim()) },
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
  })]),
  esbuild.context({
    ...common,
    entryPoints: ["webview/app/main.tsx"],
    outfile: `${outDir}/t3.js`,
    platform: "browser",
    format: "iife",
    target: "es2022",
    jsx: "automatic",
    plugins: [t3WebAlias],
    define: { "process.env.NODE_ENV": JSON.stringify(watch ? "development" : "production") },
  }),
]);

const tailwind = (extra) =>
  new Promise((resolve, reject) => {
    const child = spawn("node_modules/.bin/tailwindcss", ["-i", "webview/app/app.css", "-o", `${outDir}/t3.css`, ...(watch ? [] : ["--minify"]), ...extra], { stdio: "inherit" });
    child.on("exit", (code) => (code === 0 || watch ? resolve() : reject(new Error(`tailwindcss exited ${code}`))));
  });

if (watch) {
  await Promise.all([...contexts.map((c) => c.watch()), tailwind(["--watch"])]);
} else {
  await Promise.all([...contexts.map((c) => c.rebuild()), tailwind([])]);
  await Promise.all(contexts.map((c) => c.dispose()));
}
