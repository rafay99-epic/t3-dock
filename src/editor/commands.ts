import * as path from "node:path";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as vscode from "vscode";
import { describeError } from "../errors.ts";
import { workspaceProjects } from "../model/projects.ts";
import { threadRows } from "../model/threadList.ts";
import type { ThreadRowView } from "../panel/protocol.ts";
import type { T3Runtime } from "../runtime.ts";
import type { Session } from "../session.ts";
import type { ThreadShell } from "../state/shell.ts";
import { Threads } from "../t3/threads.ts";
import { ApprovalNotifier } from "../views/approvals.ts";
import { DiffDocuments, openPatchSources } from "../views/diff.ts";
import { StatusBar } from "../views/statusBar.ts";
import { InlineReview } from "./inlineReview.ts";
import { ShellNotifier } from "./notifications.ts";
import { threadPatches } from "./turnDiff.ts";

export interface PanelLink {
  readonly openThreadId: () => string | null;
  readonly isShowing: (threadId: string) => boolean;
  readonly onDidChangeOpenThread: vscode.Event<string | null>;
}

export interface EditorDeps {
  readonly runtime: T3Runtime;
  readonly session: Session;
  readonly panel: PanelLink;
  readonly reveal: (threadId: string) => void;
}

const folders = () => (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);
const setting = (key: string, fallback: boolean) => vscode.workspace.getConfiguration("t3Dock").get(key, fallback);

const ICONS: Record<ThreadRowView["state"], string> = { running: "play-circle", "needs-input": "bell-dot", failed: "error", idle: "circle-outline" };

function ago(ms: number): string {
  const minutes = Math.round((Date.now() - ms) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

export function registerEditor({ runtime, session, panel, reveal }: EditorDeps): vscode.Disposable {
  const inScope = (thread: ThreadShell) => workspaceProjects(session.shell, folders()).some((p) => p.id === thread.projectId);
  const opened = new Set<string>();
  const statusBar = new StatusBar(session);
  const docs = new DiffDocuments();
  const panelView = /cursor/i.test(vscode.env.appName) ? "t3dock.panel" : "t3dock.panelRight";

  let review: InlineReview | undefined;
  const syncReview = () => {
    const on = setting("inlineReview", true);
    if (on && !review) review = new InlineReview(runtime, session, inScope);
    if (!on && review) {
      review.dispose();
      review = undefined;
    }
  };
  syncReview();

  const threadCwd = (threadId: string) => {
    const thread = session.thread(threadId);
    return thread ? (thread.worktreePath ?? session.shell.projects.get(thread.projectId)?.workspaceRoot ?? null) : null;
  };

  const pickThread = async (placeHolder: string): Promise<string | undefined> => {
    const shell = session.shell;
    const projects = workspaceProjects(shell, folders());
    const rows = projects.flatMap((p) => threadRows(shell, p.id, Date.now()).map((row) => ({ row, project: p.title })));
    if (!rows.length) {
      void vscode.window.showInformationMessage("No T3 threads in this workspace yet.");
      return undefined;
    }
    type Item = vscode.QuickPickItem & { readonly threadId?: string };
    const live = (r: ThreadRowView) => r.state === "needs-input" || r.state === "running";
    const groups: [string, typeof rows][] = [
      ["Needs you or running", rows.filter((r) => live(r.row))],
      ["Active", rows.filter((r) => !live(r.row) && r.row.shelf === "active")],
      ["Snoozed", rows.filter((r) => !live(r.row) && r.row.shelf === "snoozed")],
      ["Settled", rows.filter((r) => !live(r.row) && r.row.shelf === "settled")],
    ];
    const items: Item[] = groups.flatMap(([label, list]) =>
      list.length === 0
        ? []
        : [
            { label, kind: vscode.QuickPickItemKind.Separator },
            ...list.map(({ row, project }): Item => {
              const word = row.state === "running" ? "running" : row.state === "needs-input" ? (row.attention ?? "needs you") : row.state === "failed" ? "failed" : ago(row.updatedAt);
              const pr = row.pullRequest ? ` · PR #${row.pullRequest.number} ${row.pullRequest.state}` : "";
              return {
                label: `$(${ICONS[row.state]}) ${row.title}`,
                description: `${word}${row.unread ? " · unread" : ""}${pr}${projects.length > 1 ? ` · ${project}` : ""}`,
                threadId: row.id,
              };
            }),
          ],
    );
    return (await vscode.window.showQuickPick(items, { placeHolder, matchOnDescription: true }))?.threadId;
  };

  const recentCommands = (threadId: string) =>
    runtime.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const state = yield* (yield* Threads).watch(threadId);
          const loaded = yield* SubscriptionRef.changes(state).pipe(
            Stream.filter((s) => s.projection !== null),
            Stream.runHead,
            Effect.timeoutOption("10 seconds"),
          );
          const projection = Option.isSome(loaded) && Option.isSome(loaded.value) ? loaded.value.value.projection : null;
          const inputs = (projection?.turnItems ?? []).flatMap((item) => (item.type === "command_execution" && item.input.trim() ? [item.input.trim()] : []));
          return [...new Set(inputs.reverse())].slice(0, 50);
        }),
      ),
    );

  const command = (id: string, run: (...args: unknown[]) => unknown) =>
    vscode.commands.registerCommand(id, async (...args: unknown[]) => {
      try {
        await run(...args);
      } catch (error) {
        runtime.runFork(Effect.logError(`Command ${id} failed`, error));
        void vscode.window.showErrorMessage(`T3: ${describeError(error)}`);
      }
    });
  const hunkId = (arg: unknown) => (typeof arg === "string" ? arg : undefined);

  return vscode.Disposable.from(
    statusBar,
    docs,
    new ApprovalNotifier(session, panel.isShowing, reveal, inScope),
    new ShellNotifier(session, inScope, opened),
    { dispose: () => review?.dispose() },
    panel.onDidChangeOpenThread((threadId) => {
      if (threadId !== null) opened.add(threadId);
      statusBar.focus(threadId);
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("t3Dock.inlineReview")) syncReview();
    }),

    command("t3Dock.showPanel", () => vscode.commands.executeCommand(`${panelView}.focus`)),
    command("t3Dock.switchThread", async () => {
      const threadId = await pickThread("Switch to a T3 thread");
      if (threadId) reveal(threadId);
    }),
    command("t3Dock.openThreadDiff", async () => {
      const threadId = panel.openThreadId() ?? (await pickThread("Open the diff of a T3 thread"));
      if (!threadId) return;
      const title = session.thread(threadId)?.title ?? "Thread";
      const sources = await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: "Loading the thread's diff" }, () => runtime.runPromise(threadPatches(threadId)));
      await openPatchSources(docs, title, sources);
    }),
    command("t3Dock.runInTerminal", async (arg) => {
      const threadId = panel.openThreadId();
      const typeOne = "$(edit) Type a command...";
      let text = typeof arg === "string" ? arg : undefined;
      if (text === undefined) {
        const recent = threadId === null ? [] : await recentCommands(threadId);
        const picked = recent.length ? await vscode.window.showQuickPick([typeOne, ...recent], { placeHolder: "Run one of the agent's commands in a terminal" }) : typeOne;
        text = picked === typeOne ? await vscode.window.showInputBox({ title: "Run in terminal", prompt: "A command to run in the thread's folder", placeHolder: "pnpm test" }) : picked;
      }
      if (!text) return;
      const cwd = (threadId === null ? null : threadCwd(threadId)) ?? folders()[0];
      const name = cwd ? `T3: ${path.basename(cwd)}` : "T3";
      const terminal = vscode.window.terminals.find((t) => t.name === name && t.exitStatus === undefined) ?? vscode.window.createTerminal(cwd ? { name, cwd } : { name });
      terminal.show();
      terminal.sendText(text, false);
    }),
    command("t3Dock.keepHunk", (arg) => review?.keep(hunkId(arg))),
    command("t3Dock.undoHunk", (arg) => review?.undo(hunkId(arg))),
    command("t3Dock.keepAllHunks", () => review?.keepAll()),
  );
}
