// Loads the built out/extension.cjs with a minimal fake `vscode` module and activates it against a
// live T3 server, then prints what the tree, status bar and chat webview would show.
//   pnpm build && node test/live/activate.cjs        (uses ~/.t3-dock-dev-token)
const Module = require("node:module");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const token = fs.readFileSync(path.join(os.homedir(), ".t3-dock-dev-token"), "utf8").trim();
const disposable = () => ({ dispose() {} });
class EventEmitter {
  constructor() { this.listeners = new Set(); this.event = (fn) => { this.listeners.add(fn); return { dispose: () => this.listeners.delete(fn) }; }; }
  fire(v) { for (const l of [...this.listeners]) l(v); }
  dispose() { this.listeners.clear(); }
}
const record = { context: {}, status: null, tree: null, posted: [], errors: [], view: null, commands: {}, panels: [] };
class ThemeIcon { constructor(id) { this.id = id; } }
class TreeItem { constructor(label, state) { this.label = label; this.collapsibleState = state; } }
const vscode = {
  EventEmitter, ThemeIcon, TreeItem,
  Disposable: { from: (...ds) => ({ dispose: () => ds.forEach((d) => d.dispose?.()) }) },
  ThemeColor: class { constructor(id) { this.id = id; } },
  MarkdownString: class { constructor(v) { this.value = v; } },
  Uri: { joinPath: (u, ...p) => ({ fsPath: path.join(u.fsPath, ...p), toString: () => path.join(u.fsPath, ...p) }), file: (p) => ({ fsPath: p, toString: () => p }), from: (x) => ({ ...x, toString: () => `${x.scheme}:${x.path}` }) },
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  StatusBarAlignment: { Left: 1, Right: 2 },
  ViewColumn: { One: 1, Beside: -2 },
  ConfigurationTarget: { Global: 1 },
  ProgressLocation: { Notification: 15 },
  OverviewRulerLane: { Left: 1 },
  TextEditorRevealType: { InCenterIfOutsideViewport: 2 },
  TextEditorSelectionChangeKind: { Keyboard: 1, Mouse: 2, Command: 3 },
  Range: class {},
  env: { appName: "Fake Code" },
  commands: {
    registerCommand: (id, fn) => { record.commands[id] = fn; return disposable(); },
    executeCommand: async (id, key, value) => { if (id === "setContext") record.context[key] = value; },
  },
  workspace: {
    getConfiguration: () => ({ get: (k, d) => d, update: async () => {} }),
    onDidChangeConfiguration: () => disposable(),
    onDidChangeWorkspaceFolders: () => disposable(),
    onDidOpenTextDocument: () => disposable(),
    onDidSaveTextDocument: () => disposable(),
    registerTextDocumentContentProvider: () => disposable(),
    createFileSystemWatcher: () => ({ onDidChange: () => disposable(), onDidCreate: () => disposable(), dispose() {} }),
    textDocuments: [],
    workspaceFolders: [{ uri: { fsPath: "/Users/prometheus/code/t3-dock" } }],
    getWorkspaceFolder: () => undefined,
    fs: { readFile: async () => new Uint8Array() },
  },
  window: {
    createTreeView: (id, opts) => { record.tree = opts.treeDataProvider; return { dispose() {}, visible: false, reveal: async () => {}, set badge(b) { record.badge = b; } }; },
    createStatusBarItem: () => { const item = { show() {}, dispose() {} }; record.status = item; return item; },
    createTextEditorDecorationType: () => ({ dispose() {} }),
    createOutputChannel: () => ({ info() {}, warn: (m) => record.errors.push("log.warn: " + m), error: (m) => record.errors.push("log.error: " + m), dispose() {} }),
    createWebviewPanel: (type, title) => {
      const panel = { title, active: true, visible: true, viewColumn: 2, reveals: 0, reveal() { this.reveals++; }, onDidDispose: () => disposable(), onDidChangeViewState: () => disposable(), dispose() {} };
      panel.webview = makeWebview();
      record.panels.push(panel);
      return panel;
    },
    registerWebviewViewProvider: (id, provider) => { record.chatProvider = provider; return disposable(); },
    onDidChangeTextEditorSelection: () => disposable(),
    showErrorMessage: (m) => record.errors.push(m),
    showWarningMessage: async (m) => { record.errors.push("warn: " + m); return undefined; },
    showInformationMessage: async () => undefined,
    activeTextEditor: undefined,
  },
};
const load = Module._load;
Module._load = function (request, ...rest) { return request === "vscode" ? vscode : load.call(this, request, ...rest); };

const ext = require(path.join(__dirname, "../../out/extension.cjs"));
const ctx = { subscriptions: [], extensionUri: { fsPath: path.join(__dirname, "../..") }, secrets: { get: async () => token, store: async () => {}, delete: async () => {} } };
ext.activate(ctx);

function makeWebview() {
  return { options: {}, html: "", cspSource: "vscode-webview:", asWebviewUri: (u) => u, postMessage: async (m) => { record.posted.push(m); return true; }, onDidReceiveMessage: (fn) => { record.fromWebview = fn; return disposable(); } };
}

setTimeout(async () => {
  const roots = record.tree.getChildren();
  console.log("context", JSON.stringify(record.context));
  console.log("status bar:", record.status.text, "|", record.status.command);
  console.log("tree roots:", roots.length, roots.slice(0, 3).map((n) => record.tree.getTreeItem(n).label + " (" + record.tree.getTreeItem(n).description + ")").join(", "));
  const first = roots.find((n) => n.kind === "project");
  const kids = first ? record.tree.getChildren(first).slice(0, 3) : [];
  console.log("first project threads:", kids.map((n) => { const i = record.tree.getTreeItem(n); return `${i.iconPath?.id} ${i.label} [${i.description}]`; }).join(" | "));
  // Open a thread from the tree: the tab opens, says ready, and gets the credential and thread.
  const threads = [...roots.filter((n) => n.kind === "project").flatMap((p) => record.tree.getChildren(p))].filter((n) => n.kind === "thread");
  const target = threads.find((n) => n.thread.activeRunId) ?? threads[0];
  await record.commands["t3Dock.openThread"](target.thread.id);
  await record.fromWebview({ type: "ready" });
  setTimeout(async () => {
    const init = record.posted.find((m) => m.type === "init");
    console.log("tab:", record.panels.length, "panel(s)", record.panels[0]?.webview.html.includes("connect-src http://localhost:3773 ws://localhost:3773") ? "CSP allows T3" : "CSP MISSING T3");
    console.log("init:", init ? `${init.baseUrl}, token ${init.token ? "present" : "MISSING"}, thread "${target.thread.title}" ${init.threadId === target.thread.id ? "matches" : "MISMATCH"}` : "not posted");
    await record.fromWebview({ type: "focusThread", threadId: target.thread.id });
    console.log("status bar after focus:", record.status.text);
    console.log("errors:", record.errors.length ? record.errors : "none");
    process.exit(0);
  }, 3000);
}, 4000);
