// Right side of the status bar: idle, running with elapsed time, approval needed, offline.
// Clicking always goes somewhere useful: connect, retry, the waiting thread, the running one (or a
// pick of them when several run), else the panel.
import * as DateTime from "effect/DateTime";
import * as vscode from "vscode";
import { formatElapsed } from "../format.ts";
import type { Session } from "../session.ts";
import { runStateOf, type ThreadShell } from "../state/shell.ts";

export class StatusBar implements vscode.Disposable {
  private readonly item = vscode.window.createStatusBarItem("t3dock.status", vscode.StatusBarAlignment.Right, 100);
  private readonly subscriptions: vscode.Disposable[];
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly session: Session;
  /** The thread the chat view has open; its run wins when several are running. */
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
    const focused = running.find((t) => t.id === this.focusedThreadId);
    // The run to time: the one the chat shows, else the only one.
    const timed: ThreadShell | undefined = focused ?? (running.length === 1 ? running[0] : undefined);
    this.item.backgroundColor = undefined;

    if (c.kind === "unpaired") this.set("$(plug) T3", "Connect to T3", { command: "t3Dock.connect", title: "Connect" });
    else if (c.kind === "offline") this.set("$(debug-disconnect) T3 offline", `${c.message}. Click to retry now.`, { command: "t3Dock.refresh", title: "Retry" });
    else if (c.kind === "connecting") this.set("$(sync) T3", "Connecting to T3", undefined);
    else if (waiting.length) {
      this.set(`$(shield) T3 ${waiting.length > 1 ? `${waiting.length} waiting` : "approval needed"}`, `Waiting on you:\n${waiting.map((t) => t.title).join("\n")}`, {
        command: "t3Dock.focusAttention",
        title: "Go to thread",
      });
      this.item.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
    } else if (timed?.activityRunStartedAt) {
      const elapsed = formatElapsed(Date.now() - DateTime.toEpochMillis(timed.activityRunStartedAt));
      const others = running.length > 1 ? ` +${running.length - 1}` : "";
      this.set(`$(play-circle) T3 running ${elapsed}${others}`, timed.title, { command: "t3Dock.openThread", title: "Open thread", arguments: [timed.id] });
    } else if (running.length) {
      this.set(`$(play-circle) T3 ${running.length} running`, running.map((t) => t.title).join("\n"), { command: "t3Dock.switchThread", title: "Pick a thread" });
    } else this.set("$(comment-discussion) T3", "Show T3 threads", { command: "t3Dock.showPanel", title: "Show threads" });

    // Tick only while showing an elapsed time; it's a text update, not an animation.
    const ticking = c.kind === "online" && !waiting.length && Boolean(timed);
    if (ticking && !this.timer) this.timer = setInterval(() => this.render(), 1000);
    if (!ticking && this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  private set(text: string, tooltip: string, command: vscode.Command | undefined): void {
    this.item.text = text;
    this.item.tooltip = tooltip;
    this.item.command = command;
  }
}
