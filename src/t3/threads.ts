// Open threads: one shared subscription per thread while anything watches it (an RcMap), reduced with
// T3's own thread stream reducer. Opening asks for a bounded snapshot (the latest turns only); older
// turns load a page at a time through T3's history route ("Load earlier turns").
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as RcMap from "effect/RcMap";
import * as Schedule from "effect/Schedule";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { ThreadId } from "@t3tools/contracts";
import { applyThreadHistoryPage, applyThreadStreamItem, initialThreadStreamState, type ThreadStreamState } from "@t3tools/client-runtime/state/thread-stream";
import { NotConnected } from "../errors.ts";
import { Connection } from "./connection.ts";
import { fetchHistoryPage } from "./http.ts";

export class Threads extends Context.Service<
  Threads,
  {
    /** The live state of a thread, held open for the calling scope. */
    readonly watch: (threadId: string) => Effect.Effect<SubscriptionRef.SubscriptionRef<ThreadStreamState>, never, Scope.Scope>;
    /** Loads the next page of older turns into a watched thread. No-op when fully loaded. */
    readonly loadOlder: (threadId: string) => Effect.Effect<void, unknown>;
  }
>()("t3dock/Threads") {}

/** Keeps a thread open this long after the last watcher leaves, so flipping back is instant. */
const IDLE_TTL = "30 seconds";

export const threadsLayer = Layer.effect(
  Threads,
  Effect.gen(function* () {
    const connection = yield* Connection;
    const open = yield* RcMap.make({
      idleTimeToLive: IDLE_TTL,
      lookup: (threadId: string) =>
        Effect.gen(function* () {
          const state = yield* SubscriptionRef.make(initialThreadStreamState);
          const items = connection.stream((rpc) => rpc["orchestration.subscribeThread"]({ threadId: ThreadId.make(threadId), acceptBoundedSnapshot: true })).pipe(
            Stream.tap((item) => SubscriptionRef.update(state, (current) => applyThreadStreamItem(current, item))),
            Stream.tapError((error) => Effect.logWarning("Thread stream restarted", { threadId, reason: String(error) })),
            Stream.retry(Schedule.spaced("1 second")),
          );
          yield* Effect.forkScoped(Stream.runDrain(items));
          yield* Effect.logDebug("Watching thread", { threadId });
          yield* Effect.addFinalizer(() => Effect.logDebug("Stopped watching thread", { threadId }));
          return state;
        }),
    });

    return Threads.of({
      watch: (threadId) => RcMap.get(open, threadId),
      loadOlder: (threadId) =>
        Effect.scoped(
          Effect.gen(function* () {
            const state = yield* RcMap.get(open, threadId);
            const cursor = (yield* SubscriptionRef.get(state)).historyCursor;
            if (!cursor) return;
            const token = yield* connection.token;
            if (!token) return yield* new NotConnected();
            const page = yield* fetchHistoryPage(connection.baseUrl(), token, threadId, cursor);
            yield* SubscriptionRef.update(state, (current) => applyThreadHistoryPage(current, cursor, page));
            yield* Effect.logDebug("Loaded earlier turns", { threadId, items: page.items.length });
          }),
        ),
    });
  }),
);
