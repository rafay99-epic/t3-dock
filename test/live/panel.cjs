// Live check of the built extension against a running T3 server, with a stand-in for the VS Code API.
// Activates out/extension.cjs, resolves the panel, opens a thread, and reports what the panel received.
// Saves every message to $T3DOCK_MESSAGES (default /tmp/t3dock-panel-messages.json) for test/live/preview.mjs.
//   pnpm build && T3DOCK_FOLDER=~/code/manzil-web [T3DOCK_THREAD=<id>] node test/live/panel.cjs
// Uses ~/.t3-dock-dev-token. Read-only: it never sends, approves or stops anything.
const Module = require("node:module");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const token = fs.readFileSync(path.join(os.homedir(), ".t3-dock-dev-token"), "utf8").trim();
const folder = process.env.T3DOCK_FOLDER ?? path.join(os.homedir(), "code/manzil-web");
const out = process.env.T3DOCK_MESSAGES ?? "/tmp/t3dock-panel-messages.json";
const disposable = () => ({ dispose() {} });
class EventEmitter {
  constructor() { this.listeners = new Set(); this.event = (fn) => { this.listeners.add(fn); return { dispose: () => this.listeners.delete(fn) }; }; }
  fire(v) { for (const l of [...this.listeners]) l(v); }
  dispose() { this.listeners.clear(); }
}
const record = { context: {}, providers: {}, posted: [], logs: [], status: null };
const channel = Object.fromEntries(["error", "warn", "info", "debug", "trace"].map((level) => [level, (m) => record.logs.push(`${level}: ${m}`)]));
const vscode = {
  EventEmitter,
  Disposable: { from: (...ds) => ({ dispose: () => ds.forEach((d) => d.dispose?.()) }) },
  // Editor features (CodeLens review, decorations) register here; the harness only needs them not to throw.
  languages: new Proxy({}, { get: () => () => disposable() }),
  CodeLens: class {},
  ThemeColor: class { constructor(id) { this.id = id; } },
  Uri: { joinPath: (u, ...p) => ({ fsPath: path.join(u.fsPath, ...p), toString: () => path.join(u.fsPath, ...p) }), file: (p) => ({ fsPath: p, toString: () => p }) },
  StatusBarAlignment: { Left: 1, Right: 2 },
  ViewColumn: { One: 1, Beside: -2 },
  ConfigurationTarget: { Global: 1 },
  ProgressLocation: { Notification: 15 },
  OverviewRulerLane: { Left: 1 },
  TextEditorRevealType: { InCenterIfOutsideViewport: 2 },
  TextEditorSelectionChangeKind: { Keyboard: 1, Mouse: 2, Command: 3 },
  Range: class {},
  version: "1.0.0-fake",
  env: { appName: "Fake Code", clipboard: { writeText: async () => {} } },
  commands: {
    registerCommand: () => disposable(),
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
    workspaceFolders: [{ uri: { fsPath: folder } }],
    fs: { readFile: async () => new Uint8Array() },
  },
  window: {
    createStatusBarItem: () => { const item = { show() {}, dispose() {} }; record.status = item; return item; },
    createTextEditorDecorationType: () => ({ dispose() {} }),
    createOutputChannel: () => ({ ...channel, show() {}, dispose() {} }),
    registerWebviewViewProvider: (id, provider) => { record.providers[id] = provider; return disposable(); },
    onDidChangeTextEditorSelection: () => disposable(),
    showErrorMessage: (m) => record.logs.push(`showError: ${m}`),
    showWarningMessage: async () => undefined,
    showInformationMessage: async () => undefined,
    activeTextEditor: undefined,
  },
};
// Anything else the extension subscribes to: onDid* events become no-ops, editor lists are empty.
const lenient = (o) =>
  new Proxy(o, {
    get: (t, k) =>
      k in t ? t[k] : k === "tabGroups" ? { all: [], onDidChangeTabs: () => disposable() } : k === "visibleTextEditors" ? [] : () => disposable(),
  });
vscode.window = lenient(vscode.window);
vscode.workspace = lenient(vscode.workspace);
vscode.commands = lenient(vscode.commands);
const load = Module._load;
Module._load = function (request, ...rest) { return request === "vscode" ? vscode : load.call(this, request, ...rest); };

// T3DOCK_OUT=<dir>: a build made with scripts/build.mjs --out=<dir>.
const bundle = process.env.T3DOCK_OUT ?? path.join(__dirname, "../../out");
const ext = require(path.join(bundle, "extension.cjs"));
const logDir = fs.mkdtempSync(path.join(os.tmpdir(), "t3dock-logs-"));
ext.activate({
  subscriptions: [],
  extensionUri: { fsPath: path.join(__dirname, "../..") },
  logUri: { fsPath: logDir },
  extension: { packageJSON: { version: "test" } },
  secrets: { get: async () => token, store: async () => {}, delete: async () => {} },
});

let receive;
const view = {
  webview: { options: {}, html: "", cspSource: "vscode-webview:", asWebviewUri: (u) => u, postMessage: async (m) => { record.posted.push(m); return true; }, onDidReceiveMessage: (fn) => { receive = fn; return disposable(); } },
  onDidDispose: () => disposable(),
};
record.providers["t3dock.panelRight"].resolveWebviewView(view);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const last = (type) => record.posted.filter((m) => m.type === type).at(-1);

(async () => {
  receive({ type: "ready" });
  await sleep(5000);
  const scope = last("scope")?.scope;
  const threads = last("threads")?.rows ?? [];
  console.log("connection:", last("connection")?.state.kind);
  console.log("scope:", scope?.kind, scope?.kind === "project" ? scope.project.title : "");
  console.log("threads:", threads.length, threads.slice(0, 4).map((t) => `${t.title} [${t.state}${t.shelf !== "active" ? `, ${t.shelf}` : ""}]`).join(" | "));
  const threadId = process.env.T3DOCK_THREAD ?? threads[0]?.id;
  if (threadId) {
    receive({ type: "openThread", threadId });
    await sleep(4000);
    const header = last("thread")?.header;
    const rows = new Map();
    let order = [];
    for (const m of record.posted.filter((m) => m.type === "rows" && m.threadId === threadId)) {
      for (const id of m.patch.remove) rows.delete(id);
      for (const r of m.patch.upsert) rows.set(r.id, r);
      if (m.patch.order) order = m.patch.order;
    }
    const kinds = {};
    for (const id of order) { const k = rows.get(id)?.kind ?? "?"; kinds[k] = (kinds[k] ?? 0) + 1; }
    console.log("thread:", header ? `"${header.title}" model ${header.model?.label} running=${header.running} earlier=${header.hasEarlier} crumbs=${header.breadcrumb.length}` : "none");
    console.log("rows:", order.length, JSON.stringify(kinds));
    console.log("patches:", record.posted.filter((m) => m.type === "rows").length);
  }
  fs.writeFileSync(out, JSON.stringify(record.posted));
  const problems = record.logs.filter((l) => /^(error|warn|showError)/.test(l));
  console.log("log problems:", problems.length ? problems.slice(0, 8) : "none");
  console.log("log file:", fs.readdirSync(path.join(logDir, "t3-dock")).join(", "));
  process.exit(0);
})();
