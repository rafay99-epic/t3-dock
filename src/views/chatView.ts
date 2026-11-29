// The chat UI host. One ChatSurface drives one webview (the sidebar view or an editor tab):
// it holds the open thread, maps it to protocol messages and runs the webview's requests.
import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { RUNTIME_MODES, type HostMessage, type LaunchOptions, type WebviewMessage } from "../protocol.ts";
import { modelKey, type Session, type ThreadHandle } from "../session.ts";
import { type DiffDocuments, openFileChange, openThreadChanges } from "./diff.ts";

const UPDATE_THROTTLE_MS = 60;

class ChatSurface implements vscode.Disposable {
  private held: ThreadHandle | null = null;
  private heldListener: vscode.Disposable | null = null;
  private readonly subscriptions: vscode.Disposable[] = [];
  private pending: ReturnType<typeof setTimeout> | undefined;
  private readonly session: Session;
  private readonly webview: vscode.Webview;
  private readonly controller: ChatController;
  threadId: string | null = null;

  constructor(controller: ChatController, webview: vscode.Webview, extensionUri: vscode.Uri) {
    this.controller = controller;
    this.session = controller.session;
    this.webview = webview;
    webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(extensionUri, "out")] };
    webview.html = html(webview, extensionUri);
    this.subscriptions.push(
      webview.onDidReceiveMessage((m: WebviewMessage) => void this.handle(m)),
      this.session.onDidChangeConnection((state) => this.post({ type: "connection", state })),
      this.session.onDidChangeShell(() => this.schedule()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration("t3Dock.follow")) this.post({ type: "follow", on: followOn() });
      }),
    );
  }

  setThread(threadId: string | null): void {
    if (threadId === this.threadId && (threadId === null || this.held)) return;
    this.heldListener?.dispose();
    this.held?.dispose();
    this.threadId = threadId;
    this.held = threadId ? this.session.openThread(threadId) : null;
    this.heldListener = this.held ? this.held.onDidChange(() => this.schedule()) : null;
    this.controller.surfaceChanged();
    this.pushAll();
  }

  private pushAll(): void {
    this.post({ type: "connection", state: this.session.connectionState });
    this.post({ type: "follow", on: followOn() });
    this.sendThread();
  }

  /** Coalesces bursts of stream events into one render. */
  private schedule(): void {
    if (this.pending) return;
    this.pending = setTimeout(() => {
      this.pending = undefined;
      this.sendThread();
    }, UPDATE_THROTTLE_MS);
  }

  private sendThread(): void {
    const shell = this.threadId ? this.session.thread(this.threadId) : undefined;
    if (!this.threadId || !this.held) {
      this.post({ type: "thread", view: null });
      this.post({ type: "launchOptions", options: this.launchOptions() });
      return;
    }
    if (!shell || !this.held.state.loaded) return;
    this.post({ type: "thread", view: this.held.state.view(shell, this.session.shell.projects.get(shell.projectId)) });
  }

  private launchOptions(): LaunchOptions {
    const folders = new Set((vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath));
    const active = vscode.window.activeTextEditor?.document.uri;
    const activeFolder = active ? vscode.workspace.getWorkspaceFolder(active)?.uri.fsPath : undefined;
    const projects = [...this.session.shell.projects.values()].sort(
      (a, b) => Number(folders.has(b.workspaceRoot)) - Number(folders.has(a.workspaceRoot)) || a.title.localeCompare(b.title),
    );
    const defaultProject = projects.find((p) => p.workspaceRoot === activeFolder) ?? projects.find((p) => folders.has(p.workspaceRoot)) ?? null;
    const models = this.session.modelOptions();
    const projectModel = defaultProject?.defaultModelSelection;
    const defaultModel = (projectModel && models.find((m) => m.key === modelKey(projectModel))) ?? models[0];
    return {
      projects: projects.map((p) => ({ id: p.id, title: p.title })),
      defaultProjectId: defaultProject?.id ?? null,
      models: models.map(({ key, label }) => ({ key, label })),
      defaultModelKey: defaultModel?.key ?? null,
      runtimeModes: RUNTIME_MODES,
    };
  }

  private post(message: HostMessage): void {
    void this.webview.postMessage(message);
  }

  private async handle(m: WebviewMessage): Promise<void> {
    const threadId = this.threadId;
    try {
      switch (m.type) {
        case "ready":
          return this.pushAll();
        case "send":
          if (threadId) await this.session.send(threadId, m.text, m.mode);
          return;
        case "stop":
          if (threadId) await this.session.stop(threadId);
          return;
        case "respond":
          if (threadId) await this.session.respond(threadId, m.requestId, m.decision);
          return;
        case "answer":
          if (threadId) await this.session.answer(threadId, m.requestId, m.answers);
          return;
        case "openFileDiff": {
          const item = threadId ? this.held?.state.findItem(m.itemId) : undefined;
          if (threadId && item?.type === "file_change") await openFileChange(this.session, this.controller.diffs, threadId, item);
          return;
        }
        case "openThreadDiff":
          if (threadId) await openThreadChanges(this.session, this.controller.diffs, threadId);
          return;
        case "restore": {
          const item = threadId ? this.held?.state.findItem(m.checkpointItemId) : undefined;
          if (!threadId || item?.type !== "checkpoint") return;
          const ok = await vscode.window.showWarningMessage(
            "Restore the workspace to this checkpoint?",
            { modal: true, detail: "Files the agent changed after this point are rolled back." },
            "Restore",
          );
          if (ok === "Restore") await this.session.restore(threadId, item.checkpointId, item.scopeId);
          return;
        }
        case "openThread":
          return this.setThread(m.threadId);
        case "loadOlder":
          if (threadId) await this.session.loadOlder(threadId);
          return;
        case "toggleFollow":
          await vscode.commands.executeCommand("t3Dock.toggleFollow");
          return;
        case "retryConnection":
          return this.session.reconnect();
        case "launch": {
          const id = await this.session.launch(m);
          return this.setThread(id);
        }
        default:
          m satisfies never;
      }
    } catch (error) {
      this.post({ type: "error", message: error instanceof Error ? error.message : String(error) });
    }
  }

  dispose(): void {
    clearTimeout(this.pending);
    this.heldListener?.dispose();
    this.held?.dispose();
    for (const d of this.subscriptions) d.dispose();
  }
}

const followOn = () => vscode.workspace.getConfiguration("t3Dock").get("follow", true);

function html(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const nonce = randomBytes(16).toString("base64");
  const asset = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, "out", name)).toString();
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} https: data:; style-src ${webview.cspSource} 'unsafe-inline'; font-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<link rel="stylesheet" href="${asset("webview.css")}">
</head>
<body>
<div id="root"></div>
<script nonce="${nonce}" src="${asset("webview.js")}"></script>
</body>
</html>`;
}

/**
 * Cursor reserves the secondary sidebar for its own agent and drops our chat view into the Explorer,
 * so there threads open in an editor tab beside the code instead.
 */
const SIDEBAR_CHAT = !/cursor/i.test(vscode.env.appName);

/** Owns the sidebar chat view and any chat editor tabs. */
export class ChatController implements vscode.WebviewViewProvider, vscode.Disposable {
  private sidebar: { readonly view: vscode.WebviewView; readonly surface: ChatSurface } | null = null;
  private readonly panels = new Map<vscode.WebviewPanel, ChatSurface>();
  private readonly changed = new vscode.EventEmitter<string | null>();
  private readonly registration: vscode.Disposable;
  private lastThreadId: string | null = null;
  readonly session: Session;
  readonly diffs: DiffDocuments;
  private readonly extensionUri: vscode.Uri;
  /** Fires with the thread the chat shows (status bar timer, tree selection). */
  readonly onDidChangeThread = this.changed.event;

  constructor(session: Session, diffs: DiffDocuments, extensionUri: vscode.Uri) {
    this.session = session;
    this.diffs = diffs;
    this.extensionUri = extensionUri;
    this.registration = vscode.window.registerWebviewViewProvider("t3dock.chat", this, { webviewOptions: { retainContextWhenHidden: true } });
    void vscode.commands.executeCommand("setContext", "t3dock.sidebarChat", SIDEBAR_CHAT);
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    const surface = new ChatSurface(this, view.webview, this.extensionUri);
    this.sidebar = { view, surface };
    view.onDidDispose(() => {
      surface.dispose();
      this.sidebar = null;
    });
    view.onDidChangeVisibility(() => this.surfaceChanged());
    surface.setThread(this.lastThreadId);
  }

  /** Shows a thread in the sidebar chat (or the chat tab in Cursor), opening it if needed. */
  async open(threadId: string | null): Promise<void> {
    this.lastThreadId = threadId;
    if (!SIDEBAR_CHAT) {
      const [tab] = this.panels;
      if (!tab) return this.openInEditor(threadId);
      tab[1].setThread(threadId);
      tab[0].reveal(tab[0].viewColumn, true);
    } else if (this.sidebar) {
      this.sidebar.surface.setThread(threadId);
      this.sidebar.view.show(true);
    } else {
      // Resolving the view calls resolveWebviewView, which opens lastThreadId.
      await vscode.commands.executeCommand("t3dock.chat.focus");
    }
  }

  /** Opens a thread in its own editor tab (fallback for editors without the secondary sidebar). */
  openInEditor(threadId: string | null): void {
    const panel = vscode.window.createWebviewPanel("t3dock.chatPanel", this.tabTitle(threadId), vscode.ViewColumn.Beside, { retainContextWhenHidden: true });
    panel.iconPath = vscode.Uri.joinPath(this.extensionUri, "media", "t3.svg");
    const surface = new ChatSurface(this, panel.webview, this.extensionUri);
    this.panels.set(panel, surface);
    panel.onDidDispose(() => {
      surface.dispose();
      this.panels.delete(panel);
    });
    panel.onDidChangeViewState(() => this.surfaceChanged());
    surface.setThread(threadId);
  }

  private tabTitle(threadId: string | null): string {
    return threadId ? (this.session.thread(threadId)?.title ?? "T3") : "New T3 thread";
  }

  get currentThreadId(): string | null {
    return this.sidebar?.surface.threadId ?? this.lastThreadId;
  }

  /** True when a visible chat already shows this thread, so a notification would be noise. */
  isShowing(threadId: string): boolean {
    if (this.sidebar?.view.visible && this.sidebar.surface.threadId === threadId) return true;
    for (const [panel, surface] of this.panels) if (panel.visible && surface.threadId === threadId) return true;
    return false;
  }

  /** Called when any chat surface changes thread or visibility: syncs tab titles, context key and listeners. */
  surfaceChanged(): void {
    for (const [panel, surface] of this.panels) panel.title = this.tabTitle(surface.threadId);
    const tab = [...this.panels].find(([panel]) => panel.active) ?? [...this.panels].find(([panel]) => panel.visible);
    const id = this.sidebar?.surface.threadId ?? tab?.[1].threadId ?? null;
    if (this.sidebar || tab) this.lastThreadId = id;
    void vscode.commands.executeCommand("setContext", "t3dock.threadOpen", id !== null);
    this.changed.fire(id);
  }

  dispose(): void {
    this.registration.dispose();
    this.sidebar?.surface.dispose();
    for (const [panel, surface] of this.panels) {
      surface.dispose();
      panel.dispose();
    }
    this.changed.dispose();
  }
}
