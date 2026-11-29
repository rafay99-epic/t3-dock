import * as vscode from "vscode";
import type { Session } from "../session.ts";
import type { ThreadShell } from "../state/shell.ts";

type Request = NonNullable<ThreadShell["pendingRuntimeRequest"]>;

const VERBS: Partial<Record<Request["kind"], string>> = {
  command: "run a command",
  "file-change": "edit files",
  "file-read": "read a file",
  permission: "use a permission",
  user_input: "ask you a question",
  "mcp-elicitation": "answer a tool request",
};
const ANSWERABLE: ReadonlySet<Request["kind"]> = new Set<Request["kind"]>(["command", "file-change", "file-read"]);

export class ApprovalNotifier implements vscode.Disposable {
  private readonly seen = new Set<string>();
  private readonly subscription: vscode.Disposable;
  private readonly session: Session;
  private readonly isShowing: (threadId: string) => boolean;
  private readonly inScope: (thread: ThreadShell) => boolean;
  private readonly openThread: (threadId: string) => void;

  constructor(session: Session, isShowing: (threadId: string) => boolean, openThread: (threadId: string) => void, inScope: (thread: ThreadShell) => boolean = () => true) {
    this.session = session;
    this.isShowing = isShowing;
    this.inScope = inScope;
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
      const showing = this.isShowing(t.id) && vscode.window.state.focused;
      if (!showing && this.inScope(t)) void this.notify(t, req);
    }
  }

  private async notify(thread: ThreadShell, req: Request): Promise<void> {
    const title = thread.title || "Untitled thread";
    const message = req.userOnly
      ? `"${title}" needs a key from you`
      : `${thread.modelSelection.model} wants to ${VERBS[req.kind] ?? "do something that needs approval"} in "${title}"`;
    const actions = !req.userOnly && ANSWERABLE.has(req.kind) ? ["Approve", "Deny", "Open thread"] : ["Open thread"];
    const choice = await vscode.window.showWarningMessage(message, ...actions);
    if (choice === "Open thread") return this.openThread(thread.id);
    if (!choice || this.session.thread(thread.id)?.pendingRuntimeRequest?.id !== req.id) return;
    try {
      await this.session.respond(thread.id, req.id, choice === "Approve" ? "accept" : "decline");
    } catch (error) {
      void vscode.window.showErrorMessage(`T3: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
