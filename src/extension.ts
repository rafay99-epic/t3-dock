// T3 Dock: a Cursor-style sidebar for a T3 Code server. Builds the Effect runtime and logger, registers
// the panel (right sidebar in VS Code, left in Cursor), the classic editor pieces and the commands.
import * as Effect from "effect/Effect";
import * as vscode from "vscode";
import { config } from "./config.ts";
import { parsePairingInput } from "./connection/pairingInput.ts";
import { describeError } from "./errors.ts";
import { startFollow } from "./follow.ts";
import { LogSink } from "./log/sink.ts";
import { PanelProvider } from "./panel/provider.ts";
import { makeRuntime } from "./runtime.ts";
import { Session } from "./session.ts";
import { runStateOf } from "./state/shell.ts";
import { Connection } from "./t3/connection.ts";
import { exchangePairingCode, fetchServerVersion } from "./t3/http.ts";
import { TokenStore } from "./t3/tokens.ts";
import { registerEditor } from "./editor/commands.ts";

declare const __CONTRACTS_VERSION__: string;
const CONTRACTS_VERSION = typeof __CONTRACTS_VERSION__ === "string" ? __CONTRACTS_VERSION__ : "dev";

export function activate(ctx: vscode.ExtensionContext): void {
  const channel = vscode.window.createOutputChannel("T3 Dock", { log: true });
  const sink = new LogSink(channel, vscode.Uri.joinPath(ctx.logUri, "t3-dock").fsPath);
  const runtime = makeRuntime(ctx.secrets, sink);
  const session = new Session(runtime);
  const panel = new PanelProvider(runtime, ctx.extensionUri);
  const reveal = (threadId: string) => {
    panel.openThread(threadId);
    void vscode.commands.executeCommand(isCursor ? "t3dock.panel.focus" : "t3dock.panelRight.focus");
  };
  // Cursor rejects extension views in its right sidebar: the panel starts in the activity bar, and
  // "T3: Move Panel Next to Cursor's Agent" moves it beside the agent (Cursor remembers the move).
  const isCursor = /cursor/i.test(vscode.env.appName);
  void vscode.commands.executeCommand("setContext", "t3dock.cursor", isCursor);

  let follow: vscode.Disposable | undefined;
  const syncFollow = () => {
    if (config.follow() && !follow) {
      follow = startFollow(
        () => vscode.window.activeTextEditor?.viewColumn ?? vscode.ViewColumn.One,
        () => [...session.shell.threads.values()].some((t) => t.activeRunId !== null),
      );
    }
    if (!config.follow() && follow) {
      follow.dispose();
      follow = undefined;
    }
  };
  syncFollow();

  const command = (id: string, run: (...args: unknown[]) => unknown) =>
    vscode.commands.registerCommand(id, async (...args: unknown[]) => {
      try {
        await run(...args);
      } catch (error) {
        runtime.runFork(Effect.logError(`Command ${id} failed`, error));
        void vscode.window.showErrorMessage(`T3: ${describeError(error)}`);
      }
    });

  ctx.subscriptions.push(
    channel,
    session,
    registerEditor({ runtime, session, panel, reveal }),
    {
      dispose: () => {
        follow?.dispose();
      },
    },
    { dispose: () => void runtime.dispose() },
    vscode.window.registerWebviewViewProvider("t3dock.panel", panel, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.window.registerWebviewViewProvider("t3dock.panelRight", panel, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("t3Dock.follow")) syncFollow();
      if (e.affectsConfiguration("t3Dock.url")) runtime.runFork(Effect.gen(function* () {
        const connection = yield* Connection;
        yield* connection.restart;
      }));
      if (e.affectsConfiguration("t3Dock.logLevel")) void vscode.window.showInformationMessage("T3 Dock: reload the window to apply the new log level.");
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
      if (target.baseUrl && target.baseUrl !== config.serverUrl()) {
        await vscode.workspace.getConfiguration("t3Dock").update("url", target.baseUrl, vscode.ConfigurationTarget.Global);
      }
      const baseUrl = config.serverUrl();
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "Pairing with T3" }, () =>
        runtime.runPromise(
          Effect.gen(function* () {
            const token = yield* exchangePairingCode(baseUrl, target.credential, `T3 Dock (${vscode.env.appName})`);
            const tokens = yield* TokenStore;
            yield* tokens.set(baseUrl, token);
            yield* Effect.logInfo("Paired with T3", { server: baseUrl });
          }),
        ),
      );
      void vscode.window.showInformationMessage(`T3 Dock is connected to ${baseUrl}.`);
    }),
    command("t3Dock.disconnect", async () => {
      const ok = await vscode.window.showWarningMessage(
        "Disconnect from T3 and forget the token?",
        { modal: true, detail: "You can revoke this client in T3 under Settings, Authorized clients." },
        "Disconnect",
      );
      if (ok !== "Disconnect") return;
      await runtime.runPromise(Effect.gen(function* () {
        const tokens = yield* TokenStore;
        yield* tokens.forget(config.serverUrl());
      }));
    }),
    command("t3Dock.refresh", () => runtime.runPromise(Effect.gen(function* () {
      const connection = yield* Connection;
      yield* connection.restart;
    }))),
    command("t3Dock.openBeside", () => {
      panel.openBeside();
    }),
    // Cursor rejects extension views in its right sidebar, but lets the user move one there and remembers it.
    // Focus the panel, then open Cursor's own "Move View" picker; choose "New Secondary Side Bar Entry".
    command("t3Dock.moveToAgentSide", async () => {
      await vscode.commands.executeCommand("t3dock.panel.focus");
      await vscode.commands.executeCommand("workbench.action.moveFocusedView", "t3dock.panel");
    }),
    command("t3Dock.openThread", (arg) => {
      if (typeof arg === "string") reveal(arg);
    }),
    command("t3Dock.focusAttention", () => {
      const waiting = [...session.shell.threads.values()].find((t) => runStateOf(t) === "needs-input");
      if (waiting) reveal(waiting.id);
    }),
    command("t3Dock.toggleFollow", () => vscode.workspace.getConfiguration("t3Dock").update("follow", !config.follow(), vscode.ConfigurationTarget.Global)),
    command("t3Dock.showLogs", async () => {
      channel.show(true);
      if (sink.filePath) await vscode.window.showTextDocument(vscode.Uri.file(sink.filePath), { preview: true });
    }),
    command("t3Dock.copyDiagnostics", async () => {
      const server = await runtime.runPromise(fetchServerVersion(config.serverUrl()).pipe(Effect.orElseSucceed(() => null)));
      const lines = [
        `T3 Dock ${extensionVersion(ctx)} (${vscode.env.appName} ${vscode.version})`,
        `Server ${config.serverUrl()}: ${server ?? "unreachable"}; vendored ${CONTRACTS_VERSION}`,
        `Connection: ${JSON.stringify(session.connectionState)}`,
        `Threads: ${session.shell.threads.size}, projects: ${session.shell.projects.size}`,
        `Log file: ${sink.filePath ?? "none"}`,
      ];
      await vscode.env.clipboard.writeText(lines.join("\n"));
      void vscode.window.showInformationMessage("T3 Dock diagnostics copied.");
    }),
  );
}

/** The extension's version from its manifest (typed as any by vscode). */
function extensionVersion(ctx: vscode.ExtensionContext): string {
  const manifest: unknown = ctx.extension.packageJSON;
  return typeof manifest === "object" && manifest !== null && "version" in manifest && typeof manifest.version === "string" ? manifest.version : "unknown";
}

export function deactivate(): void {}
