// The Threads view: projects, then threads with a state icon and a word (never color alone).
import * as DateTime from "effect/DateTime";
import * as vscode from "vscode";
import type { RunState } from "../protocol.ts";
import type { Session } from "../session.ts";
import { groupForTree, runStateOf, type TreeGroup, type ThreadShell } from "../state/shell.ts";

/** Most threads a project shows; T3 web remains the place for deep history. */
const THREADS_PER_PROJECT = 50;

type Node =
  /** `retry` banners (offline) reconnect on click; others (version notice) only inform. */
  | { readonly kind: "banner"; readonly text: string; readonly retry: boolean }
  | { readonly kind: "project"; readonly group: TreeGroup }
  | { readonly kind: "thread"; readonly thread: ThreadShell }
  | { readonly kind: "more"; readonly count: number };

const STATE_ICON: Record<RunState, vscode.ThemeIcon> = {
  idle: new vscode.ThemeIcon("circle-large-outline", new vscode.ThemeColor("descriptionForeground")),
  running: new vscode.ThemeIcon("play-circle", new vscode.ThemeColor("charts.blue")),
  "needs-input": new vscode.ThemeIcon("shield", new vscode.ThemeColor("editorWarning.foreground")),
  failed: new vscode.ThemeIcon("error", new vscode.ThemeColor("errorForeground")),
};

/** "8m", "3h", "4d": compact age for idle threads. */
export function age(ms: number, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - ms) / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h}h` : `${Math.round(h / 24)}d`;
}

export class ThreadsTree implements vscode.TreeDataProvider<Node>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly view: vscode.TreeView<Node>;
  private readonly subscriptions: vscode.Disposable[];
  private readonly session: Session;

  constructor(session: Session) {
    this.session = session;
    this.view = vscode.window.createTreeView("t3dock.threads", { treeDataProvider: this, showCollapseAll: true });
    this.subscriptions = [
      this.view,
      this.changed,
      session.onDidChangeShell(() => this.refresh()),
      session.onDidChangeConnection(() => this.refresh()),
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.refresh()),
    ];
  }

  dispose(): void {
    for (const d of this.subscriptions) d.dispose();
  }

  private refresh(): void {
    const waiting = [...this.session.shell.threads.values()].filter((t) => runStateOf(t) === "needs-input").length;
    this.view.badge = waiting ? { value: waiting, tooltip: `${waiting} waiting on you` } : undefined;
    this.changed.fire(undefined);
  }

  getChildren(node?: Node): Node[] {
    if (!node) {
      const { connectionState: c, shell, versionNotice } = this.session;
      if (c.kind === "unpaired" || (c.kind === "connecting" && shell.threads.size === 0)) return [];
      const banners: Node[] = [];
      if (c.kind === "offline") banners.push({ kind: "banner", text: `${c.message}. Retrying in ${c.retryInSec}s`, retry: true });
      if (versionNotice) banners.push({ kind: "banner", text: versionNotice, retry: false });
      const folders = (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);
      // Like the T3 tab: only the projects open in this window, unless none of them is a T3 project.
      const groups = groupForTree(shell, folders);
      const scoped = groups.some((g) => g.open) ? groups.filter((g) => g.open) : groups;
      return [...banners, ...scoped.map((group): Node => ({ kind: "project", group }))];
    }
    if (node.kind !== "project") return [];
    const { threads } = node.group;
    const shown = threads.slice(0, THREADS_PER_PROJECT).map((thread): Node => ({ kind: "thread", thread }));
    return threads.length > THREADS_PER_PROJECT ? [...shown, { kind: "more", count: threads.length - THREADS_PER_PROJECT }] : shown;
  }

  getTreeItem(node: Node): vscode.TreeItem {
    switch (node.kind) {
      case "banner": {
        const item = new vscode.TreeItem(node.text);
        item.iconPath = new vscode.ThemeIcon("warning", new vscode.ThemeColor("editorWarning.foreground"));
        item.tooltip = node.text;
        if (node.retry) item.command = { command: "t3Dock.refresh", title: "Retry now" };
        return item;
      }
      case "project": {
        const { project, open, threads } = node.group;
        const item = new vscode.TreeItem(project.title, open ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed);
        item.id = `project:${project.id}`;
        item.iconPath = new vscode.ThemeIcon("folder");
        item.description = String(threads.length);
        item.tooltip = project.workspaceRoot;
        item.contextValue = "project";
        return item;
      }
      case "thread": {
        const t = node.thread;
        const state = runStateOf(t);
        const item = new vscode.TreeItem(t.title || "Untitled thread");
        item.id = `thread:${t.id}`;
        item.iconPath = STATE_ICON[state];
        item.description =
          state === "needs-input" ? (t.pendingRuntimeRequest?.kind === "user_input" ? "question" : "approval") : state === "running" ? "running" : state === "failed" ? "failed" : age(DateTime.toEpochMillis(t.updatedAt));
        item.tooltip = new vscode.MarkdownString(`**${t.title}**\n\n${t.modelSelection.model}${t.branch ? ` · \`${t.branch}\`` : ""}`);
        item.contextValue = `thread:${state}`;
        item.command = { command: "t3Dock.openThread", title: "Open thread", arguments: [t.id] };
        return item;
      }
      case "more": {
        const item = new vscode.TreeItem(`${node.count} older threads`);
        item.description = "open in T3 to browse";
        return item;
      }
    }
  }

  getParent(node: Node): Node | undefined {
    if (node.kind !== "thread") return undefined;
    const folders = (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);
    const group = groupForTree(this.session.shell, folders).find((g) => g.project.id === node.thread.projectId);
    return group ? { kind: "project", group } : undefined;
  }

  /** Reveals a thread in the tree, e.g. after opening it from a notification. */
  async reveal(threadId: string): Promise<void> {
    const thread = this.session.thread(threadId);
    if (thread && this.view.visible) await this.view.reveal({ kind: "thread", thread }, { select: true, focus: false }).then(undefined, () => {});
  }
}
