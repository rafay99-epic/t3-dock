// T3 Dock: a native editor client for a T3 Code server. Wires the session to the views.
import * as vscode from "vscode";
import { parsePairingInput } from "./connection/pairingInput.ts";
import { startFollow } from "./follow.ts";
import { Session } from "./session.ts";
import { runStateOf } from "./state/shell.ts";
import { ApprovalNotifier } from "./views/approvals.ts";
import { ChatController } from "./views/chatView.ts";
import { DiffDocuments, openThreadChanges } from "./views/diff.ts";
import { StatusBar } from "./views/statusBar.ts";
import { ThreadsTree } from "./views/threadsTree.ts";

/** Commands receive a thread id (string) or a tree node ({ thread: { id } }). */
function threadIdFrom(arg: unknown): string | null {
  if (typeof arg === "string") return arg;
  if (typeof arg === "object" && arg !== null && "thread" in arg) {
    const thread = (arg as { thread: unknown }).thread;
    if (typeof thread === "object" && thread !== null && "id" in thread && typeof thread.id === "string") return thread.id;
  }
  return null;
}

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function activate(ctx: vscode.ExtensionContext): void {
  const session = new Session(ctx.secrets);
  const diffs = new DiffDocuments();
  const chat = new ChatController(session, diffs, ctx.extensionUri);
  const tree = new ThreadsTree(session);
  const statusBar = new StatusBar(session);
  const notifier = new ApprovalNotifier(session, (id) => chat.isShowing(id), (id) => void chat.open(id));

  let follow: vscode.Disposable | undefined;
  const syncFollow = () => {
    const on = vscode.workspace.getConfiguration("t3Dock").get("follow", true);
    if (on && !follow) {
      follow = startFollow(
        () => vscode.window.activeTextEditor?.viewColumn ?? vscode.ViewColumn.One,
        () => [...session.shell.threads.values()].some((t) => t.activeRunId !== null),
      );
    }
    if (!on && follow) {
      follow.dispose();
      follow = undefined;
    }
  };
  syncFollow();

  const command = (id: string, run: (...args: unknown[]) => unknown) =>
    vscode.commands.registerCommand(id, async (...args: unknown[]) => {
      try {
        await run(...args);
      } catch (e) {
        void vscode.window.showErrorMessage(`T3: ${errorMessage(e)}`);
      }
    });

  ctx.subscriptions.push(
    session,
    diffs,
    chat,
    tree,
    statusBar,
    notifier,
    { dispose: () => follow?.dispose() },
    chat.onDidChangeThread((id) => {
      statusBar.focus(id);
      if (id) void tree.reveal(id);
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("t3Dock.follow")) syncFollow();
      if (e.affectsConfiguration("t3Dock.url")) session.reconnect();
    }),

    command("t3Dock.connect", async () => {
      const raw = await vscode.window.showInputBox({
        title: "Connect to T3",
        prompt: "In T3: Settings, Authorized clients, Create link. Paste the link or code.",
        placeHolder: "Pairing link or code",
        password: true,
        ignoreFocusOut: true,
      });
      if (!raw) return;
      const target = parsePairingInput(raw);
      if (!target) throw new Error("That doesn't look like a T3 pairing link or code.");
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "Pairing with T3" }, () => session.pair(target));
      void vscode.window.showInformationMessage(`T3 Dock is connected to ${session.baseUrl}.`);
    }),
    command("t3Dock.disconnect", async () => {
      const ok = await vscode.window.showWarningMessage(
        "Disconnect from T3 and forget the token?",
        { modal: true, detail: "You can revoke this client in T3 under Settings, Authorized clients." },
        "Disconnect",
      );
      if (ok === "Disconnect") await session.forget();
    }),
    command("t3Dock.refresh", () => session.reconnect()),
    command("t3Dock.newThread", () => chat.open(null)),
    command("t3Dock.openThread", (arg) => chat.open(threadIdFrom(arg))),
    command("t3Dock.openChatInEditor", (arg) => chat.openInEditor(threadIdFrom(arg) ?? chat.currentThreadId)),
    command("t3Dock.openThreadDiff", async () => {
      const id = chat.currentThreadId;
      if (id) await openThreadChanges(session, diffs, id);
    }),
    command("t3Dock.focusAttention", async () => {
      const waiting = [...session.shell.threads.values()].find((t) => runStateOf(t) === "needs-input");
      if (waiting) await chat.open(waiting.id);
    }),
    command("t3Dock.toggleFollow", () => {
      const config = vscode.workspace.getConfiguration("t3Dock");
      return config.update("follow", !config.get("follow", true), vscode.ConfigurationTarget.Global);
    }),
  );

  session.start();
}

export function deactivate(): void {}
