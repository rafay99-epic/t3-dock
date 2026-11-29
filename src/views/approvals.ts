// Approvals and questions as editor notifications, for requests the chat view isn't showing.
import * as vscode from "vscode";
import type { Session } from "../session.ts";
import type { ThreadShell } from "../state/shell.ts";

type RequestKind = NonNullable<ThreadShell["pendingRuntimeRequest"]>["kind"];

const VERBS: Partial<Record<RequestKind, string>> = {
  command: "run a command",
  "file-change": "edit files",
  "file-read": "read a file",
  user_input: "ask you a question",
  "mcp-elicitation": "answer a tool request",
};
/** Kinds a plain Approve/Deny can answer; the rest need the chat. */
const ANSWERABLE: ReadonlySet<RequestKind> = new Set<RequestKind>(["command", "file-change", "file-read"]);

export class ApprovalNotifier implements vscode.Disposable {
  private readonly seen = new Set<string>();
  private readonly subscription: vscode.Disposable;
  private readonly session: Session;
  private readonly isShowing: (threadId: string) => boolean;
  private readonly openThread: (threadId: string) => void;

  constructor(session: Session, isShowing: (threadId: string) => boolean, openThread: (threadId: string) => void) {
    this.session = session;
    this.isShowing = isShowing;
    this.openThread = openThread;
    this.subscription = session.onDidChangeShell(() => this.check());
  }

  dispose(): void {
    this.subscription.dispose();
  }

  private check(): void {
    for (const t of this.session.shell.threads.values()) {
      const req = t.pendingRuntimeRequest;
      if (!req || this.seen.has(req.id)) continue;
      this.seen.add(req.id);
      if (!this.isShowing(t.id)) void this.notify(t, req.id, req.kind);
    }
  }

  private async notify(thread: ThreadShell, requestId: string, kind: RequestKind): Promise<void> {
    const actions = ANSWERABLE.has(kind) ? ["Approve", "Deny", "Open thread"] : ["Open thread"];
    const what = VERBS[kind] ?? "do something that needs approval";
    const choice = await vscode.window.showWarningMessage(`${thread.modelSelection.model} wants to ${what} in "${thread.title}"`, ...actions);
    if (choice === "Open thread") return this.openThread(thread.id);
    // The request may have been answered elsewhere (chat, T3 web) while the toast was open.
    if (!choice || this.session.thread(thread.id)?.pendingRuntimeRequest?.id !== requestId) return;
    try {
      await this.session.respond(thread.id, requestId, choice === "Approve" ? "accept" : "decline");
    } catch (error) {
      void vscode.window.showErrorMessage(`T3: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
