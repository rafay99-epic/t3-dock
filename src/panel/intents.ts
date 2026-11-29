// What the panel's intents do. Each returns an Effect; failures are logged and shown in the panel by
// the provider. Domain handlers (composer, agents, editor) live next to their features and are
// dispatched from here.
import * as Effect from "effect/Effect";
import * as SubscriptionRef from "effect/SubscriptionRef";
import path from "node:path";
import * as vscode from "vscode";
import { CommandId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import { Connection } from "../t3/connection.ts";
import { Shell } from "../t3/shell.ts";
import { Threads } from "../t3/threads.ts";
import type { HostToPanel, PanelIntent } from "./protocol.ts";
import { agentsIntent } from "./handlers/agents.ts";
import { editorIntent } from "./handlers/editor.ts";
import { readingIntent } from "./handlers/reading.ts";
import { writingIntent } from "./handlers/writing.ts";

/** Where a panel lives: the sidebar view or an editor tab; both have a webview, visibility and disposal. */
export interface PanelSurface {
  readonly webview: vscode.Webview;
  readonly visible: boolean;
  readonly onDidDispose: vscode.Event<void>;
}

export interface PanelContext {
  readonly view: PanelSurface;
  readonly chosenProject: SubscriptionRef.SubscriptionRef<string | null>;
  readonly openThread: SubscriptionRef.SubscriptionRef<string | null>;
  readonly post: (message: HostToPanel) => Effect.Effect<void>;
}

export const newCommandId = () => CommandId.make(crypto.randomUUID());

/** The thread the panel has open, or a failure when none is. */
const currentThread = (ctx: PanelContext) =>
  SubscriptionRef.get(ctx.openThread).pipe(Effect.flatMap((id) => (id === null ? Effect.fail(new Error("No thread is open")) : Effect.succeed(id))));

export function handleIntent(intent: PanelIntent, ctx: PanelContext) {
  return Effect.gen(function* () {
    const connection = yield* Connection;
    const threads = yield* Threads;
    const shell = yield* Shell;
    switch (intent.type) {
      case "ready":
        return;
      case "connect":
        yield* Effect.promise(() => Promise.resolve(vscode.commands.executeCommand("t3Dock.connect")));
        return;
      case "retry":
        return yield* connection.restart;
      case "openFolder":
        yield* Effect.promise(() => Promise.resolve(vscode.commands.executeCommand("vscode.openFolder")));
        return;
      case "switchProject":
        return yield* SubscriptionRef.set(ctx.chosenProject, intent.projectId);
      case "openThread":
        return yield* SubscriptionRef.set(ctx.openThread, intent.threadId);
      case "closeThread":
        return yield* SubscriptionRef.set(ctx.openThread, null);
      case "loadEarlier":
        return yield* threads.loadOlder(yield* currentThread(ctx));
      case "openFile": {
        const line = Math.max(0, (intent.line ?? 1) - 1);
        // Agents mostly write paths relative to the thread's folder (worktree or project root).
        const threadId = yield* SubscriptionRef.get(ctx.openThread);
        const state = yield* SubscriptionRef.get(shell.state);
        const thread = threadId ? state.threads.get(threadId) : undefined;
        const root = thread ? (thread.worktreePath ?? state.projects.get(thread.projectId)?.workspaceRoot ?? null) : null;
        const file = path.isAbsolute(intent.path) || root === null ? intent.path : path.join(root, intent.path);
        yield* Effect.promise(() =>
          Promise.resolve(vscode.window.showTextDocument(vscode.Uri.file(file), { preview: true, selection: new vscode.Range(line, 0, line, 0) })),
        );
        return;
      }
      case "insertAtCursor": {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
          void vscode.window.showInformationMessage("T3: open a file and place the cursor to insert there.");
          return;
        }
        yield* Effect.promise(() =>
          Promise.resolve(
            editor.edit((edit) => {
              for (const selection of editor.selections) edit.replace(selection, intent.text);
            }),
          ),
        );
        return;
      }
      case "copy":
        yield* Effect.promise(() => Promise.resolve(vscode.env.clipboard.writeText(intent.text)));
        return;
      case "log": {
        const log = { error: Effect.logError, warn: Effect.logWarning, info: Effect.logInfo, debug: Effect.logDebug }[intent.level];
        return yield* log(`Panel: ${intent.message}`);
      }
      case "stop": {
        const threadId = yield* currentThread(ctx);
        yield* connection.call((rpc) => rpc["orchestration.dispatchCommand"]({ type: "thread.stop", commandId: newCommandId(), threadId: ThreadId.make(threadId) }));
        return;
      }
      case "respondApproval": {
        const threadId = yield* currentThread(ctx);
        yield* connection.call((rpc) =>
          rpc["orchestration.dispatchCommand"]({
            type: "runtime-request.respond",
            commandId: newCommandId(),
            threadId: ThreadId.make(threadId),
            requestId: RuntimeRequestId.make(intent.requestId),
            decision: intent.decision,
          }),
        );
        return;
      }
      case "runInTerminal": {
        const terminal = vscode.window.createTerminal({ name: "T3" });
        terminal.show();
        terminal.sendText(intent.command, false);
        return;
      }
      default: {
        // Feature intents: each feature module handles its own (src/panel/handlers/*).
        const handled = readingIntent(intent, ctx) ?? writingIntent(intent, ctx) ?? agentsIntent(intent, ctx) ?? editorIntent(intent, ctx);
        if (handled) return yield* handled;
        return yield* Effect.logWarning("Panel intent not handled", { intent: intent.type });
      }
    }
  });
}
