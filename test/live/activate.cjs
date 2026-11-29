// Loads the built out/extension.cjs with a minimal fake `vscode` module and activates it against a
// live T3 server, then prints what the tree, status bar and chat webview would show.
//   pnpm build && node test/live/activate.cjs        (uses ~/.t3-dock-dev-token)
//   T3_APP=Cursor node test/live/activate.cjs        (Cursor: threads open in one reused chat tab)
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
const cursor = process.env.T3_APP === "Cursor";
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
  env: { appName: process.env.T3_APP ?? "Fake Code" },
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

// Resolve the chat view like VS Code would (Cursor hides it), capturing messages posted to the webview.
function makeWebview() {
  return { options: {}, html: "", cspSource: "vscode-webview:", asWebviewUri: (u) => u, postMessage: async (m) => { record.posted.push(m); return true; }, onDidReceiveMessage: (fn) => { record.fromWebview = fn; return disposable(); } };
}
if (!cursor) record.chatProvider.resolveWebviewView({ webview: makeWebview(), visible: true, show() {}, onDidDispose: () => disposable(), onDidChangeVisibility: () => disposable() });

setTimeout(async () => {
  const roots = record.tree.getChildren();
  console.log("context", JSON.stringify(record.context));
  console.log("status bar:", record.status.text, "|", record.status.command);
  console.log("tree roots:", roots.length, roots.slice(0, 3).map((n) => record.tree.getTreeItem(n).label + " (" + record.tree.getTreeItem(n).description + ")").join(", "));
  const first = roots.find((n) => n.kind === "project");
  const kids = first ? record.tree.getChildren(first).slice(0, 3) : [];
  console.log("first project threads:", kids.map((n) => { const i = record.tree.getTreeItem(n); return `${i.iconPath?.id} ${i.label} [${i.description}]`; }).join(" | "));
  const launch = record.posted.filter((m) => m.type === "launchOptions").at(-1);
  console.log("launch options:", launch ? `${launch.options.projects.length} projects, ${launch.options.models.length} models, default model ${launch.options.defaultModelKey}` : "none");

  // Open a running (or recent) thread in the chat and see what the webview receives.
  const threads = [...roots.filter((n) => n.kind === "project").flatMap((p) => record.tree.getChildren(p))].filter((n) => n.kind === "thread");
  const target = threads.find((n) => n.thread.activeRunId) ?? threads[0];
  record.posted.length = 0;
  if (cursor) {
    // Click two threads in the tree: the first opens a tab, the second reuses it.
    await record.commands["t3Dock.openThread"](threads.find((n) => n !== target).thread.id);
    await record.commands["t3Dock.openThread"](target.thread.id);
    const p = record.panels;
    console.log("chat tabs:", p.length, p.map((x) => `"${x.title}" (revealed ${x.reveals}x)`).join(", "));
  } else await record.fromWebview({ type: "openThread", threadId: target.thread.id });
  setTimeout(() => {
    const views = record.posted.filter((m) => m.type === "thread" && m.view);
    const last = views.at(-1)?.view;
    console.log("chat thread:", last ? `"${last.title}" [${last.state}] ${last.items.length} items, model ${last.model}` : "no view posted");
    console.log("errors:", record.errors.length ? record.errors : "none");
    process.exit(0);
  }, 3000);
}, 4000);
