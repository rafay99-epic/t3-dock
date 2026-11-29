// A plain (non-Effect) view of the runtime's state for the classic editor pieces: status bar, approval
// notifications, follow mode. It mirrors the connection state and shell into fields and fires events.
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as vscode from "vscode";
import { CommandId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import type { ApprovalDecision, ConnectionState } from "./protocol.ts";
import type { T3Runtime } from "./runtime.ts";
import { emptyShell, type ShellState, type ThreadShell } from "./state/shell.ts";
import { Connection } from "./t3/connection.ts";
import { Shell } from "./t3/shell.ts";

export class Session implements vscode.Disposable {
  private readonly runtime: T3Runtime;
  private readonly connectionEmitter = new vscode.EventEmitter<ConnectionState>();
  private readonly shellEmitter = new vscode.EventEmitter<void>();
  private readonly fibers: Fiber.Fiber<unknown, unknown>[];

  connectionState: ConnectionState = { kind: "connecting" };
  shell: ShellState = emptyShell;

  readonly onDidChangeConnection = this.connectionEmitter.event;
  readonly onDidChangeShell = this.shellEmitter.event;

  constructor(runtime: T3Runtime) {
    this.runtime = runtime;
    this.fibers = [
      runtime.runFork(
        Effect.gen({ self: this }, function* () {
          const connection = yield* Connection;
          yield* SubscriptionRef.changes(connection.state).pipe(
            Stream.runForEach((state) =>
              Effect.sync(() => {
                this.connectionState = state;
                void vscode.commands.executeCommand("setContext", "t3dock.connection", state.kind);
                this.connectionEmitter.fire(state);
              }),
            ),
          );
        }),
      ),
      runtime.runFork(
        Effect.gen({ self: this }, function* () {
          const shell = yield* Shell;
          yield* SubscriptionRef.changes(shell.state).pipe(
            Stream.runForEach((state) =>
              Effect.sync(() => {
                this.shell = state;
                this.shellEmitter.fire();
              }),
            ),
          );
        }),
      ),
    ];
  }

  thread(threadId: string): ThreadShell | undefined {
    return this.shell.threads.get(threadId);
  }

  /** Answers an approval from an editor notification. */
  respond(threadId: string, requestId: string, decision: ApprovalDecision): Promise<void> {
    return this.runtime.runPromise(
      Effect.gen(function* () {
        const connection = yield* Connection;
        yield* connection.call((rpc) =>
          rpc["orchestration.dispatchCommand"]({
            type: "runtime-request.respond",
            commandId: CommandId.make(crypto.randomUUID()),
            threadId: ThreadId.make(threadId),
            requestId: RuntimeRequestId.make(requestId),
            decision,
          }),
        );
      }),
    );
  }

  dispose(): void {
    for (const fiber of this.fibers) this.runtime.runFork(Fiber.interrupt(fiber));
    this.connectionEmitter.dispose();
    this.shellEmitter.dispose();
  }
}
