// Renders the built panel (out/panel.js + panel.css + codicons) in a standalone page, replaying the
// host messages test/live/panel.cjs recorded, with VS Code's dark theme variables. For screenshots:
//   node test/live/panel.cjs && node test/live/preview.mjs [out.html] [messages.json]
//   node test/live/screenshot.mjs /tmp/t3dock-preview.html shot.png 3000 420 900
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const [out = "/tmp/t3dock-preview.html", messagesPath = "/tmp/t3dock-panel-messages.json"] = process.argv.slice(2);
const messages = readFileSync(messagesPath, "utf8");
const asset = (name) => `file://${path.join(process.env.T3DOCK_OUT ?? path.join(root, "out"), name)}`;

// A subset of VS Code's Dark Modern theme variables, enough to see the panel as it looks in the editor.
const theme = `
  --vscode-font-family: -apple-system, BlinkMacSystemFont, sans-serif; --vscode-font-size: 13px;
  --vscode-editor-font-family: Menlo, monospace; --vscode-editor-font-size: 12px;
  --vscode-foreground: #cccccc; --vscode-descriptionForeground: #9d9d9d; --vscode-sideBar-background: #181818;
  --vscode-editor-background: #1f1f1f; --vscode-panel-border: #2b2b2b; --vscode-widget-border: #313131;
  --vscode-list-hoverBackground: #2a2d2e; --vscode-list-activeSelectionBackground: #04395e;
  --vscode-input-background: #313131; --vscode-input-foreground: #cccccc; --vscode-input-border: #3c3c3c;
  --vscode-focusBorder: #0078d4; --vscode-textCodeBlock-background: #2b2b2b; --vscode-editorWidget-background: #202020;
  --vscode-charts-blue: #3794ff; --vscode-charts-green: #89d185; --vscode-editorWarning-foreground: #cca700;
  --vscode-errorForeground: #f85149; --vscode-textLink-foreground: #4daafc; --vscode-button-background: #0078d4;
  --vscode-button-foreground: #ffffff; --vscode-button-hoverBackground: #026ec1; --vscode-toolbar-hoverBackground: #5a5d5e50;`;

writeFileSync(
  out,
  `<!doctype html><html lang="en"><head><meta charset="utf-8">
<link rel="stylesheet" href="${asset("codicon.css")}"><link rel="stylesheet" href="${asset("panel.css")}">
<style>html{${theme}}</style></head><body class="vscode-dark"><div id="root"></div>
<script>
const recorded = ${messages.replace(/<\/script/gi, "<\\/script")};
window.acquireVsCodeApi = () => ({ postMessage(m) {
  if (m.type === "ready") for (const message of recorded) window.postMessage(message, "*");
  else console.log("intent", JSON.stringify(m));
} });
</script>
<script src="${asset("panel.js")}"></script></body></html>`,
);
console.log(out);
