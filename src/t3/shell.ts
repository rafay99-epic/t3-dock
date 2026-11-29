// Projects and thread shells, kept live from orchestration.subscribeShell on every socket. A
// "snapshot-required" item (the server dropped our cursor) resubscribes from a fresh snapshot.
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schedule from "effect/Schedule";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { applyShellItem, emptyShell, type ShellState } from "../state/shell.ts";
import { Connection } from "./connection.ts";

export class Shell extends Context.Service<Shell, { readonly state: SubscriptionRef.SubscriptionRef<ShellState> }>()("t3dock/Shell") {}

class SnapshotRequired {
  readonly _tag = "SnapshotRequired";
}

export const shellLayer = Layer.effect(
  Shell,
  Effect.gen(function* () {
    const connection = yield* Connection;
    const state = yield* SubscriptionRef.make(emptyShell);
    const items = connection.stream((rpc) => rpc["orchestration.subscribeShell"]({})).pipe(
      Stream.tap((item) =>
        item.kind === "snapshot-required"
          ? Effect.fail(new SnapshotRequired())
          : SubscriptionRef.update(state, (shell) => applyShellItem(shell, item)),
      ),
      // Resubscribe after snapshot-required or a stream error; the socket loop handles disconnects.
      Stream.tapError((error) => Effect.logWarning("Shell stream restarted", { reason: error instanceof SnapshotRequired ? "snapshot-required" : String(error) })),
      Stream.retry(Schedule.spaced("1 second")),
    );
    yield* Effect.forkScoped(Stream.runDrain(items));
    return Shell.of({ state });
  }),
);
