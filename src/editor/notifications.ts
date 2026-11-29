// Notifications driven by the shell stream, for this window's threads: watched PR checks that finished
// or failed, and (setting-gated) runs finishing in threads you opened while the window is in the
// background. Clicking "Open thread" opens it in the panel.
import * as vscode from "vscode";
import type { Session } from "../session.ts";
import type { ShellState, ThreadShell } from "../state/shell.ts";
import { checksOutcomes } from "./pullRequests.ts";
import { endedRuns } from "./runs.ts";

const openThread = (threadId: string) => vscode.commands.executeCommand("t3Dock.openThread", threadId);

export class ShellNotifier implements vscode.Disposable {
  private readonly session: Session;
  private readonly inScope: (thread: ThreadShell) => boolean;
  /** Threads opened in the panel this session: only their runs report finishing. */
  private readonly opened: ReadonlySet<string>;
  private readonly subscription: vscode.Disposable;
  private prev: ShellState;

  constructor(session: Session, inScope: (thread: ThreadShell) => boolean, opened: ReadonlySet<string>) {
    this.session = session;
    this.inScope = inScope;
    this.opened = opened;
    this.prev = session.shell;
    this.subscription = session.onDidChangeShell(() => this.check());
  }

  dispose(): void {
    this.subscription.dispose();
  }

  private check(): void {
    const next = this.session.shell;
    const prev = this.prev;
    this.prev = next;
    // The first snapshot (and each one after a reconnect) is a baseline, not news.
    if (prev.sequence < 0) return;
    const scoped = (id: string) => {
      const thread = next.threads.get(id);
      return thread !== undefined && this.inScope(thread);
    };

    for (const o of checksOutcomes(prev.threads, next.threads)) {
      if (!scoped(o.threadId)) continue;
      const text = `PR #${o.pullRequest.number} checks ${o.outcome} in "${o.threadTitle}"`;
      const show = o.outcome === "failed" ? vscode.window.showWarningMessage : vscode.window.showInformationMessage;
      void show(text, "Open thread", "Open PR").then((choice) => {
        if (choice === "Open thread") void openThread(o.threadId);
        if (choice === "Open PR") void vscode.env.openExternal(vscode.Uri.parse(o.pullRequest.url));
      });
    }

    if (!vscode.workspace.getConfiguration("t3Dock").get("notifyRunFinished", true) || vscode.window.state.focused) return;
    for (const run of endedRuns(prev.threads, next.threads)) {
      if (run.backgroundWake || !this.opened.has(run.threadId) || !scoped(run.threadId)) continue;
      if (run.status !== "completed" && run.status !== "failed") continue;
      const show = run.status === "failed" ? vscode.window.showWarningMessage : vscode.window.showInformationMessage;
      void show(`"${run.title}" ${run.status === "failed" ? "failed" : "finished"}`, "Open thread").then((choice) => {
        if (choice === "Open thread") void openThread(run.threadId);
      });
    }
  }
}
