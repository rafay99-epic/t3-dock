// The T3 tab: one editor tab running T3's UI (webview/app). The webview is a T3 client of its own;
// this side hands it the server URL and token, opens files in the editor, and reports which thread
// it shows (status bar timer, notification suppression).
import * as vscode from "vscode";
import type { TabHostMessage, TabWebviewMessage } from "../t3tab/protocol.ts";
import type { Session } from "../session.ts";
import { type DiffDocuments, openPatch } from "./diff.ts";

export class T3Tab implements vscode.Disposable {
  private panel: vscode.WebviewPanel | null = null;
  private ready = false;
  private shownThreadId: string | null = null;
  private pendingThreadId: string | null = null;
  private pendingNewThread = false;
  private readonly changed = new vscode.EventEmitter<string | null>();
  private readonly session: Session;
  private readonly diffs: DiffDocuments;
  private readonly extensionUri: vscode.Uri;
  private readonly subscriptions: vscode.Disposable[];
  /** Fires with the thread the tab shows. */
  readonly onDidChangeThread = this.changed.event;

  constructor(session: Session, diffs: DiffDocuments, extensionUri: vscode.Uri) {
    this.session = session;
    this.diffs = diffs;
    this.extensionUri = extensionUri;
    // A new pairing (or a forgotten token) restarts the tab's client with the new credential.
    this.subscriptions = [this.changed, session.onDidChangeConnection((state) => {
      if (state.kind === "connecting" || state.kind === "unpaired") void this.sendInit();
    })];
  }

  /** Opens (or reveals) the tab, showing `threadId` if given. */
  open(threadId: string | null): void {
    if (this.panel) {
      this.panel.reveal(undefined, false);
      if (threadId) this.post({ type: "openThread", threadId });
      return;
    }
    this.pendingThreadId = threadId;
    this.ready = false;
    const panel = vscode.window.createWebviewPanel("t3dock.tab", "T3", vscode.ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "out")],
    });
    panel.iconPath = vscode.Uri.joinPath(this.extensionUri, "media", "t3.svg");
    panel.webview.html = this.html(panel.webview);
    panel.webview.onDidReceiveMessage((m: TabWebviewMessage) => void this.handle(m));
    panel.onDidDispose(() => {
      this.panel = null;
      this.setShown(null);
    });
    this.panel = panel;
  }

  /** Opens the tab on T3's new-thread draft. */
  newThread(): void {
    const existing = this.panel !== null;
    this.open(null);
    if (existing) this.post({ type: "newThread" });
    else this.pendingNewThread = true;
  }

  get currentThreadId(): string | null {
    return this.shownThreadId;
  }

  /** True when the visible tab shows this thread, so a notification would be noise. */
  isShowing(threadId: string): boolean {
    return this.panel?.visible === true && this.shownThreadId === threadId;
  }

  dispose(): void {
    this.panel?.dispose();
    for (const d of this.subscriptions) d.dispose();
  }

  private async handle(m: TabWebviewMessage): Promise<void> {
    switch (m.type) {
      case "ready":
        this.ready = true;
        return this.sendInit();
      case "authRejected":
        return this.session.forget();
      case "connect":
        await vscode.commands.executeCommand("t3Dock.connect");
        return;
      case "focusThread":
        return this.setShown(m.threadId);
      case "openDiff":
        return openPatch(this.diffs, m);
      case "openFile": {
        const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(m.path));
        const line = Math.max(0, (m.line ?? 1) - 1);
        await vscode.window.showTextDocument(doc, {
          viewColumn: vscode.ViewColumn.Beside,
          preview: true,
          selection: new vscode.Range(line, 0, line, 0),
        });
        return;
      }
    }
  }

  private async sendInit(): Promise<void> {
    if (!this.panel || !this.ready) return;
    const token = await this.session.token();
    if (!token) return this.post({ type: "unpaired" });
    const threadId = this.pendingThreadId;
    this.pendingThreadId = null;
    this.post({
      type: "init",
      baseUrl: this.session.baseUrl,
      token,
      workspaceFolders: (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath),
      threadId,
    });
    if (this.pendingNewThread) {
      this.pendingNewThread = false;
      this.post({ type: "newThread" });
    }
  }

  private setShown(threadId: string | null): void {
    if (threadId === this.shownThreadId) return;
    this.shownThreadId = threadId;
    this.changed.fire(threadId);
  }

  private post(message: TabHostMessage): void {
    void this.panel?.webview.postMessage(message);
  }

  private html(webview: vscode.Webview): string {
    const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const asset = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "out", name)).toString();
    const server = new URL(this.session.baseUrl);
    const socket = `${server.protocol === "https:" ? "wss:" : "ws:"}//${server.host}`;
    // The tab talks to T3 directly (T3 allows any origin), so its server is the only remote it may reach.
    const csp = [
      "default-src 'none'",
      `script-src 'nonce-${nonce}'`,
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `font-src ${webview.cspSource} data:`,
      `img-src ${webview.cspSource} ${server.origin} data: blob:`,
      `connect-src ${server.origin} ${socket}`,
    ].join("; ");
    return `<!doctype html>
<html lang="en" class="dark">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${asset("t3.css")}">
</head>
<body>
<div id="root"></div>
<script nonce="${nonce}" src="${asset("t3.js")}"></script>
</body>
</html>`;
  }
}
