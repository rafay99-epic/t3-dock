// Approvals and questions as editor notifications, for requests the chat view isn't showing.
import * as vscode from "vscode";
import type { Session } from "../session.ts";

const VERBS: Readonly<Record<string, string>> = {
  command: "run a command",
  "file-change": "edit files",
  "file-read": "read a file",
  user_input: "ask you a question",
  "mcp-elicitation": "answer a tool request",
};
const ANSWERABLE = new Set(["command", "file-change", "file-read"]);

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
      if (this.isShowing(t.id)) continue;
      void this.notify(t.id, t.title, t.modelSelection.model, req.id, req.kind);
    }
  }

  private async notify(threadId: string, title: string, model: string, requestId: string, kind: string): Promise<void> {
    const actions = ANSWERABLE.has(kind) ? ["Approve", "Deny", "Open thread"] : ["Open thread"];
    const choice = await vscode.window.showWarningMessage(`${model} wants to ${VERBS[kind] ?? "do something that needs approval"} in "${title}"`, ...actions);
    // The request may have been answered elsewhere (chat, T3 web) while the toast was open.
    if (this.session.thread(threadId)?.pendingRuntimeRequest?.id !== requestId && choice !== "Open thread") return;
    try {
      if (choice === "Approve") await this.session.respond(threadId, requestId, "accept");
      else if (choice === "Deny") await this.session.respond(threadId, requestId, "decline");
      else if (choice === "Open thread") this.openThread(threadId);
    } catch (error) {
      void vscode.window.showErrorMessage(`T3: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
