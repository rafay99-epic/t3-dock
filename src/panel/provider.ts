// The chat panel (a webview view). Per resolved view, one Effect program streams the view model to the
// panel (connection, project scope, thread list, the open thread as row patches) and handles its
// intents. Intents are schema-decoded first; anything else is logged and dropped.
import * as Effect from "effect/Effect";
import * as Cause from "effect/Cause";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import type { ThreadStreamState } from "@t3tools/client-runtime/state/thread-stream";
import * as vscode from "vscode";
import { config } from "../config.ts";
import { describeError } from "../errors.ts";
import { projectScope } from "../model/projects.ts";
import { diffRows, emptyRowsSnapshot, isEmptyPatch, type RowsSnapshot } from "../model/patch.ts";
import { threadHeader } from "../model/header.ts";
import { threadRows } from "../model/threadList.ts";
import { transcriptRows } from "../model/transcript.ts";
import type { T3Runtime } from "../runtime.ts";
import { Connection } from "../t3/connection.ts";
import { Shell } from "../t3/shell.ts";
import { Threads } from "../t3/threads.ts";
import { decodePanelIntent, type HostToPanel, type PanelIntent } from "./protocol.ts";
import { handleIntent, type PanelContext, type PanelSurface } from "./intents.ts";

/** One render per animation frame at most while a thread streams. */
const FRAME_MS = 16;

const folders = () => (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);

export class PanelProvider implements vscode.WebviewViewProvider {
  private readonly runtime: T3Runtime;
  private readonly extensionUri: vscode.Uri;
  /** Each live panel's open-thread ref, so editor commands (notifications, palette) can open threads. */
  private readonly openRefs = new Set<SubscriptionRef.SubscriptionRef<string | null>>();
  private pendingOpen: string | null = null;
  private readonly openEmitter = new vscode.EventEmitter<string | null>();
  private readonly shown = new Map<PanelSurface, string | null>();
  /** Fires with the thread a panel shows (null when back on the thread list). */
  readonly onDidChangeOpenThread = this.openEmitter.event;

  /** The thread a visible panel shows, else any panel's, else null. */
  openThreadId(): string | null {
    for (const [view, id] of this.shown) if (view.visible && id !== null) return id;
    return [...this.shown.values()].find((id) => id !== null) ?? null;
  }

  /** True when a visible panel shows this thread, so a notification would be noise. */
  isShowing(threadId: string): boolean {
    for (const [view, id] of this.shown) if (view.visible && id === threadId) return true;
    return false;
  }

  constructor(runtime: T3Runtime, extensionUri: vscode.Uri) {
    this.runtime = runtime;
    this.extensionUri = extensionUri;
  }

  /** Shows a thread in every open panel (or the next one to open). */
  openThread(threadId: string): void {
    if (this.openRefs.size === 0) this.pendingOpen = threadId;
    for (const ref of this.openRefs) Effect.runSync(SubscriptionRef.set(ref, threadId));
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.attach(view);
  }

  /**
   * Opens the panel as an editor tab beside the current editor ("the other side"): the same UI, its own
   * open thread. In Cursor this puts T3 on the right, where extensions can't add a sidebar.
   */
  openBeside(): vscode.WebviewPanel {
    const tab = vscode.window.createWebviewPanel("t3dock.tab", "T3", { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false }, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "out")],
    });
    tab.iconPath = vscode.Uri.joinPath(this.extensionUri, "media", "t3.svg");
    this.attach(tab);
    return tab;
  }

  private attach(view: PanelSurface): void {
    view.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "out")] };
    view.webview.html = this.html(view.webview);
    const intents = Effect.runSync(Queue.unbounded<PanelIntent>());
    const received = view.webview.onDidReceiveMessage((raw: unknown) => {
      const intent = decodePanelIntent(raw);
      if (Option.isSome(intent)) Queue.offerUnsafe(intents, intent.value);
      else this.runtime.runFork(Effect.logWarning("Dropped a panel message that doesn't match the protocol", { raw }));
    });
    const fiber = this.runtime.runFork(this.program(view, intents));
    view.onDidDispose(() => {
      received.dispose();
      this.runtime.runFork(Fiber.interrupt(fiber));
    });
  }

  private program(view: PanelSurface, intents: Queue.Queue<PanelIntent>) {
    return Effect.gen({ self: this }, function* () {
      const connection = yield* Connection;
      const shell = yield* Shell;
      const threads = yield* Threads;
      const post = (message: HostToPanel) => Effect.sync(() => void view.webview.postMessage(message));

      // Wait for the panel's script before sending anything.
      yield* Queue.take(intents).pipe(Effect.repeat({ until: (intent) => intent.type === "ready" }));
      yield* Effect.logDebug("Panel ready");

      const chosenProject = yield* SubscriptionRef.make<string | null>(null);
      const openThread = yield* SubscriptionRef.make<string | null>(this.pendingOpen);
      this.pendingOpen = null;
      this.openRefs.add(openThread);
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          this.shown.delete(view);
        }),
      );
      yield* SubscriptionRef.changes(openThread).pipe(
        Stream.changes,
        Stream.runForEach((id) =>
          Effect.sync(() => {
            this.shown.set(view, id);
            this.openEmitter.fire(id);
          }),
        ),
        Effect.forkScoped,
      );
      yield* Effect.addFinalizer(() => Effect.sync(() => this.openRefs.delete(openThread)));
      const workspace = yield* SubscriptionRef.make(folders());
      const folderListener = vscode.workspace.onDidChangeWorkspaceFolders(() => Effect.runSync(SubscriptionRef.set(workspace, folders())));
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          folderListener.dispose();
        }),
      );

      yield* post({ type: "devtools", enabled: config.devtools() });

      // Connection state.
      yield* SubscriptionRef.changes(connection.state).pipe(
        Stream.runForEach((state) => post({ type: "connection", state, versionNotice: null })),
        Effect.forkScoped,
      );

      // Project scope and its thread list.
      let lastScope = "";
      let lastRows = "";
      yield* Stream.zipLatestAll(SubscriptionRef.changes(shell.state), SubscriptionRef.changes(workspace), SubscriptionRef.changes(chosenProject)).pipe(
        Stream.runForEach(([state, open, chosen]) =>
          Effect.gen(function* () {
            const scope = projectScope(state, open, chosen);
            const scopeJson = JSON.stringify(scope);
            if (scopeJson !== lastScope) {
              lastScope = scopeJson;
              yield* post({ type: "scope", scope });
            }
            const rows = scope.kind === "project" ? threadRows(state, scope.project.id, Date.now()) : [];
            const rowsJson = JSON.stringify(rows);
            if (rowsJson !== lastRows) {
              lastRows = rowsJson;
              yield* post({ type: "threads", rows });
            }
          }),
        ),
        Effect.forkScoped,
      );

      // The open thread: header + row patches, coalesced to one render per frame.
      yield* SubscriptionRef.changes(openThread).pipe(
        Stream.changes,
        Stream.switchMap((threadId) =>
          threadId === null
            ? Stream.fromEffect(post({ type: "thread", header: null }))
            : Stream.unwrap(
                Effect.gen(function* () {
                  const state = yield* threads.watch(threadId);
                  let snapshot: RowsSnapshot = emptyRowsSnapshot;
                  let lastHeader = "";
                  let pending: ThreadStreamState | null = null;
                  let timer: ReturnType<typeof setTimeout> | undefined;
                  const render = (current: ThreadStreamState) => {
                    const projection = current.projection;
                    if (projection === null) return;
                    const shellNow = Effect.runSync(SubscriptionRef.get(shell.state));
                    const header = threadHeader(projection, current, shellNow);
                    const headerJson = JSON.stringify(header);
                    if (headerJson !== lastHeader) {
                      lastHeader = headerJson;
                      void view.webview.postMessage({ type: "thread", header } satisfies HostToPanel);
                      snapshot = emptyRowsSnapshot;
                    }
                    const { patch, next } = diffRows(snapshot, transcriptRows(projection, { shell: shellNow }));
                    snapshot = next;
                    if (!isEmptyPatch(patch)) void view.webview.postMessage({ type: "rows", threadId, patch } satisfies HostToPanel);
                  };
                  yield* Effect.addFinalizer(() => Effect.sync(() => clearTimeout(timer)));
                  return SubscriptionRef.changes(state).pipe(
                    Stream.tap((current) =>
                      Effect.sync(() => {
                        pending = current;
                        timer ??= setTimeout(() => {
                          timer = undefined;
                          if (pending) render(pending);
                        }, FRAME_MS);
                      }),
                    ),
                  );
                }),
              ),
        ),
        Stream.runDrain,
        Effect.forkScoped,
      );

      // Intents.
      const ctx: PanelContext = { view, chosenProject, openThread, post };
      yield* Stream.fromQueue(intents).pipe(
        Stream.runForEach((intent) =>
          handleIntent(intent, ctx).pipe(
            Effect.annotateLogs({ intent: intent.type }),
            Effect.catchCause((cause) =>
              Effect.gen(function* () {
                yield* Effect.logError("Panel action failed", cause);
                yield* post({ type: "error", message: describeError(Cause.squash(cause)) });
              }),
            ),
          ),
        ),
      );
    }).pipe(Effect.scoped);
  }

  private html(webview: vscode.Webview): string {
    const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const asset = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "out", name)).toString();
    const server = new URL(config.serverUrl()).origin;
    const csp = [
      "default-src 'none'",
      `script-src 'nonce-${nonce}'`,
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `font-src ${webview.cspSource}`,
      // Attachment images are signed T3 URLs; the panel never opens sockets or fetches anything itself.
      `img-src ${webview.cspSource} ${server} data: blob:`,
    ].join("; ");
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${asset("codicon.css")}">
<link rel="stylesheet" href="${asset("panel.css")}">
</head>
<body>
<div id="root"></div>
<script nonce="${nonce}" src="${asset("panel.js")}"></script>
</body>
</html>`;
  }
}
