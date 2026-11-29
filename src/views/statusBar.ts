// Right side of the status bar: idle, running with elapsed time, approval needed, offline.
import * as DateTime from "effect/DateTime";
import * as vscode from "vscode";
import type { Session } from "../session.ts";
import { runStateOf } from "../state/shell.ts";

const elapsed = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};

export class StatusBar implements vscode.Disposable {
  private readonly item = vscode.window.createStatusBarItem("t3dock.status", vscode.StatusBarAlignment.Right, 100);
  private readonly subscriptions: vscode.Disposable[];
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly session: Session;
  /** The thread the chat view has open; its run gets the elapsed timer. */
  private focusedThreadId: string | null = null;

  constructor(session: Session) {
    this.session = session;
    this.item.name = "T3";
    this.subscriptions = [this.item, session.onDidChangeShell(() => this.render()), session.onDidChangeConnection(() => this.render())];
    this.render();
    this.item.show();
  }

  focus(threadId: string | null): void {
    this.focusedThreadId = threadId;
    this.render();
  }

  dispose(): void {
    clearInterval(this.timer);
    for (const d of this.subscriptions) d.dispose();
  }

  private render(): void {
    const { connectionState: c, shell } = this.session;
    const threads = [...shell.threads.values()];
    const waiting = threads.filter((t) => runStateOf(t) === "needs-input");
    const running = threads.filter((t) => runStateOf(t) === "running");
    const focused = this.focusedThreadId ? shell.threads.get(this.focusedThreadId) : undefined;
    this.item.backgroundColor = undefined;

    if (c.kind === "unpaired") this.set("$(plug) T3", "Connect to T3", "t3Dock.connect");
    else if (c.kind === "offline") this.set("$(debug-disconnect) T3 offline", `${c.message}. Click to retry now.`, "t3Dock.refresh");
    else if (c.kind === "connecting") this.set("$(sync) T3", "Connecting to T3", undefined);
    else if (waiting.length) {
      this.set(`$(shield) T3 ${waiting.length > 1 ? `${waiting.length} approvals` : "approval needed"}`, "Go to the thread waiting on you", "t3Dock.focusAttention");
      this.item.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
    } else if (focused?.activeRunId && focused.activityRunStartedAt) {
      const started = DateTime.toEpochMillis(focused.activityRunStartedAt);
      this.set(`$(play-circle) T3 running ${elapsed(Date.now() - started)}`, focused.title, "t3dock.chat.focus");
    } else if (running.length) this.set(`$(play-circle) T3 ${running.length} running`, running.map((t) => t.title).join("\n"), "t3dock.chat.focus");
    else this.set("$(comment-discussion) T3", "Open T3 chat", "t3dock.chat.focus");

    // Tick only while showing an elapsed time; it's a text update, not an animation.
    const ticking = c.kind === "online" && !waiting.length && Boolean(focused?.activeRunId);
    if (ticking && !this.timer) this.timer = setInterval(() => this.render(), 1000);
    if (!ticking && this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  private set(text: string, tooltip: string, command: string | undefined): void {
    this.item.text = text;
    this.item.tooltip = tooltip;
    this.item.command = command;
  }
}
