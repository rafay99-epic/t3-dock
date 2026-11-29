import * as vscode from "vscode";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bridgeClipboard } from "./clipboard";
import { startFollow } from "./follow";
import { startProxy } from "./proxy";

const VIEW_TYPE = "t3Dock";

export function activate(ctx: vscode.ExtensionContext) {
  let panel: vscode.WebviewPanel | undefined;
  let proxy: Awaited<ReturnType<typeof startProxy>> | undefined;
  let follow: vscode.Disposable | undefined;

  const config = () => vscode.workspace.getConfiguration("t3Dock");
  const bridgeJs = readFileSync(join(ctx.extensionPath, "media", "bridge.js"), "utf8");

  const ensureProxy = async () => {
    proxy ??= await startProxy(new URL(config().get("url", "http://localhost:3773")), bridgeJs);
    return proxy;
  };

  const render = async (p: vscode.WebviewPanel) => {
    const { origin } = await ensureProxy();
    const src = (await vscode.env.asExternalUri(vscode.Uri.parse(origin))).toString();
    p.webview.html = html(src);
  };

  const adopt = async (p: vscode.WebviewPanel) => {
    panel = p;
    p.webview.options = { enableScripts: true };
    const clipboard = bridgeClipboard(p.webview);
    p.onDidDispose(() => {
      clipboard.dispose();
      panel = undefined;
    });
    await render(p);
  };

  // Files open in whichever side the T3 panel is not on.
  const codeColumn = () =>
    panel?.viewColumn === vscode.ViewColumn.One ? vscode.ViewColumn.Two : vscode.ViewColumn.One;

  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  status.command = "t3Dock.toggleFollow";
  const syncFollow = () => {
    const on = config().get("follow", true);
    if (on && !follow) follow = startFollow(codeColumn);
    if (!on && follow) {
      follow.dispose();
      follow = undefined;
    }
    status.text = on ? "$(eye) T3 follow" : "$(eye-closed) T3 follow";
    status.tooltip = on ? "Editor follows agent edits. Click to stop." : "Click to follow agent edits.";
    status.show();
  };
  syncFollow();

  ctx.subscriptions.push(
    status,
    { dispose: () => follow?.dispose() },
    { dispose: () => proxy?.close() },
    vscode.commands.registerCommand("t3Dock.open", async () => {
      if (panel) return panel.reveal();
      const p = vscode.window.createWebviewPanel(
        VIEW_TYPE,
        "T3",
        { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false },
        { enableScripts: true, retainContextWhenHidden: true },
      );
      await adopt(p);
    }),
    vscode.commands.registerCommand("t3Dock.reload", () => panel && render(panel)),
    vscode.commands.registerCommand("t3Dock.toggleFollow", () =>
      config().update("follow", !config().get("follow", true), vscode.ConfigurationTarget.Global),
    ),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("t3Dock.follow")) syncFollow();
      if (e.affectsConfiguration("t3Dock.url")) {
        proxy?.close();
        proxy = undefined;
        if (panel) void render(panel);
      }
    }),
    // Restore the panel after a window reload.
    vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
      deserializeWebviewPanel: (p) => adopt(p),
    }),
  );
}

export function deactivate() {}

/** Panel shell: the T3 iframe plus a relay between it and the extension (see clipboard.ts). */
function html(src: string): string {
  const frameOrigin = new URL(src).origin;
  const nonce = randomBytes(16).toString("base64");
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${frameOrigin}; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>
  html, body { margin: 0; padding: 0; height: 100%; overflow: hidden; background: #000; }
  iframe { border: 0; width: 100%; height: 100%; display: block; }
</style>
</head>
<body>
<iframe src="${src}" allow="clipboard-read; clipboard-write; microphone"></iframe>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const frame = document.querySelector("iframe");
  window.addEventListener("message", (e) => {
    if (e.data?.t3dock !== true) return;
    if (e.source === frame.contentWindow) vscode.postMessage(e.data);
    else if (e.origin === location.origin || !e.source) frame.contentWindow.postMessage(e.data, ${JSON.stringify(frameOrigin)});
  });
</script>
</body>
</html>`;
}
