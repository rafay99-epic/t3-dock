// Writes a standalone page that runs the built T3 tab (out/t3.js + out/t3.css) against a live
// server, with a stand-in for the VS Code webview API. For looking at the real UI in a browser.
//   pnpm build && node test/live/preview.mjs [threadId] [out.html]
// T3DOCK_OUT=<dir> reads the bundle from <dir> instead of out/ (see build.mjs --tab-only --out=).
// Uses ~/.t3-dock-dev-token. The page holds the token, so it is written outside the repo.
import { readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { tabContentSecurityPolicy } from "../../src/t3tab/csp.ts";

const root = path.resolve(import.meta.dirname, "../..");
const [threadId = null, out = path.join(tmpdir(), "t3dock-preview.html")] = process.argv.slice(2);
const token = readFileSync(path.join(homedir(), ".t3-dock-dev-token"), "utf8").trim();
// T3DOCK_FOLDER=<path> previews as if that folder were open in the editor (the tab shows its project).
const init = { type: "init", baseUrl: "http://localhost:3773", token, workspaceFolders: [process.env.T3DOCK_FOLDER ?? root], threadId };

// "</script" would end the inline script early; in JS strings and regexes "<\/script" means the same.
const bundle = process.env.T3DOCK_OUT ?? path.join(root, "out");
const js = readFileSync(path.join(bundle, "t3.js"), "utf8").replace(/<\/script/gi, "<\\/script");
// A fixed height: preview frames that grow to fit their content can't take viewport units.
const css = readFileSync(path.join(bundle, "t3.css"), "utf8").replace(/\b[0-9.]+[dsl]?vh\b/g, "900px") + "html,body,#root{height:900px}";
writeFileSync(
  out,
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>T3 Dock preview</title>
<meta http-equiv="Content-Security-Policy" content="${tabContentSecurityPolicy({ nonce: "preview", assetSource: "file:", serverUrl: init.baseUrl })}">
<style>${css}</style></head>
<body><div id="root"></div>
<script nonce="preview">
window.acquireVsCodeApi = () => ({ postMessage(m) {
  console.log("to host", JSON.stringify(m));
  if (m.type === "ready") window.postMessage(${JSON.stringify(init)}, "*");
} });
</script>
<script nonce="preview">${js}</script></body></html>`,
);
console.log(out);
