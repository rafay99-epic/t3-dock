// One live socket to T3: token -> single-use ticket -> typed RPC over T3's contracts. A background
// loop keeps it up: it reconnects with backoff (1s doubling to 30s, a fresh ticket each time), waits
// for a token when unpaired, and restarts on demand. Callers never hold a socket: `call` runs one RPC
// on the current one, and `stream` (re)subscribes on every new socket.
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as Schedule from "effect/Schedule";
import * as RpcClient from "effect/rpc/RpcClient";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as Socket from "effect/socket/Socket";
import { ORCHESTRATION_PROTOCOL_QUERY_PARAM, ORCHESTRATION_PROTOCOL_VERSION, WsRpcGroup } from "@t3tools/contracts";
import type { ConnectionState } from "../protocol.ts";
import { AuthRejected, NotConnected, describeError } from "../errors.ts";
import { backoffDelayMs } from "../connection/backoff.ts";
import { fetchSocketTicket } from "./http.ts";
import { TokenStore } from "./tokens.ts";

const makeRpc = RpcClient.make(WsRpcGroup);
/** The typed T3 RPC client: one method per WS method, e.g. rpc["orchestration.subscribeShell"]. */
export type T3Rpc = Effect.Success<typeof makeRpc>;

export class Connection extends Context.Service<
  Connection,
  {
    readonly baseUrl: () => string;
    readonly state: SubscriptionRef.SubscriptionRef<ConnectionState>;
    /** The live client, None while (re)connecting. A new socket is a new value. */
    readonly client: SubscriptionRef.SubscriptionRef<Option.Option<T3Rpc>>;
    /** The stored token for the current server. */
    readonly token: Effect.Effect<string | undefined>;
    /** Runs one RPC on the current socket. */
    readonly call: <A, E>(f: (rpc: T3Rpc) => Effect.Effect<A, E>) => Effect.Effect<A, E | NotConnected>;
    /** A stream that subscribes on every new socket and pauses while disconnected. */
    readonly stream: <A, E>(f: (rpc: T3Rpc) => Stream.Stream<A, E>) => Stream.Stream<A, E>;
    /** Drops the socket and connects again now (Retry, URL or token change). */
    readonly restart: Effect.Effect<void>;
  }
>()("t3dock/Connection") {}

type Attempt = "lost" | "restart";

export const connectionLayer = (baseUrl: () => string) =>
  Layer.effect(
    Connection,
    Effect.gen(function* () {
      const tokens = yield* TokenStore;
      const state = yield* SubscriptionRef.make<ConnectionState>({ kind: "connecting" });
      const client = yield* SubscriptionRef.make(Option.none<T3Rpc>());
      const restarts = yield* Queue.unbounded<void>();
      const tokenChanges = yield* PubSub.subscribe(tokens.changes);
      const kicked = Effect.raceFirst(Queue.take(restarts), PubSub.take(tokenChanges)).pipe(Effect.asVoid);

      /** One socket's life: resolves when it drops or a restart is asked for. */
      const connectOnce = Effect.gen(function* () {
        const url = baseUrl();
        yield* SubscriptionRef.set(state, { kind: "connecting" });
        const token = yield* tokens.get(url);
        if (!token) {
          yield* SubscriptionRef.set(state, { kind: "unpaired" });
          yield* Effect.logInfo("No token for this server; waiting to be paired", { server: url });
          yield* kicked;
          return "restart" satisfies Attempt;
        }
        const ticket = yield* fetchSocketTicket(url, token);
        const socketUrl = new URL("/ws", url.replace(/^http/, "ws"));
        socketUrl.searchParams.set("wsTicket", ticket);
        socketUrl.searchParams.set(ORCHESTRATION_PROTOCOL_QUERY_PARAM, String(ORCHESTRATION_PROTOCOL_VERSION));

        const disconnected = yield* Deferred.make<void>();
        const hooks = RpcClient.ConnectionHooks.of({
          onConnect: Effect.void,
          onDisconnect: Deferred.succeed(disconnected, undefined).pipe(Effect.asVoid),
        });
        const protocol = RpcClient.layerProtocolSocket({ retryTransientErrors: false, retryPolicy: Schedule.recurs(0) }).pipe(
          Layer.provide(Socket.layerWebSocket(socketUrl.toString())),
          Layer.provide(Socket.layerWebSocketConstructorGlobal),
          Layer.provide(RpcSerialization.layerJson),
          Layer.provide(Layer.succeed(RpcClient.ConnectionHooks, hooks)),
        );
        return yield* Effect.scoped(
          Effect.gen(function* () {
            const rpc = yield* makeRpc;
            yield* SubscriptionRef.set(client, Option.some(rpc));
            yield* SubscriptionRef.set(state, { kind: "online" });
            yield* Effect.logInfo("Connected to T3", { server: url });
            const ended: Attempt = yield* Effect.raceFirst(
              Deferred.await(disconnected).pipe(Effect.as<Attempt>("lost")),
              kicked.pipe(Effect.as<Attempt>("restart")),
            );
            return ended;
          }).pipe(
            Effect.provide(protocol),
            Effect.ensuring(SubscriptionRef.set(client, Option.none())),
          ),
        );
      });

      /** Waits out the backoff (showing a countdown), or less if a restart is asked for. */
      const backoff = (attempt: number, message: string) =>
        Effect.gen(function* () {
          const ms = backoffDelayMs(attempt);
          yield* SubscriptionRef.set(state, { kind: "offline", message, retryInSec: Math.round(ms / 1000) });
          yield* Effect.logWarning(message, { retryInMs: ms });
          yield* Effect.raceFirst(Effect.sleep(Duration.millis(ms)), kicked);
        });

      const loop = Effect.gen(function* () {
        let attempt = 0;
        while (true) {
          const outcome = yield* connectOnce.pipe(Effect.result);
          if (outcome._tag === "Success") {
            if (outcome.success === "lost") yield* backoff((attempt = 0), "Lost the connection to T3");
            attempt = 0;
            continue;
          }
          const error = outcome.failure;
          if (error instanceof AuthRejected) {
            yield* Effect.logWarning("T3 rejected the stored token; pair again", { status: error.status });
            yield* tokens.forget(baseUrl());
            continue;
          }
          yield* backoff(attempt++, describeError(error));
        }
      });
      yield* Effect.forkScoped(loop);

      const current = SubscriptionRef.get(client).pipe(
        Effect.flatMap(Option.match({ onNone: () => Effect.fail(new NotConnected()), onSome: Effect.succeed })),
      );
      return Connection.of({
        baseUrl,
        state,
        client,
        token: Effect.suspend(() => tokens.get(baseUrl())),
        call: (f) => current.pipe(Effect.flatMap(f)),
        stream: (f) =>
          SubscriptionRef.changes(client).pipe(
            Stream.switchMap(Option.match({ onNone: () => Stream.empty, onSome: f })),
          ),
        restart: Queue.offer(restarts, undefined).pipe(Effect.asVoid),
      });
    }),
  );
