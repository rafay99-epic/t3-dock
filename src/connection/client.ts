// The connection to one T3 server: token -> ticket -> typed RPC socket, with reconnects.
// Uses T3's own contracts (vendor/contracts), so calls and stream items are fully typed.
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Schedule from "effect/Schedule";
import * as Stream from "effect/Stream";
import * as RpcClient from "effect/rpc/RpcClient";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as Socket from "effect/socket/Socket";
import {
  AuthAccessTokenResult,
  AuthAccessTokenType,
  AuthEnvironmentBootstrapTokenType,
  AuthTokenExchangeGrantType,
  AuthWebSocketTicketResult,
} from "../../vendor/contracts/auth.ts";
import { ORCHESTRATION_PROTOCOL_QUERY_PARAM, ORCHESTRATION_PROTOCOL_VERSION } from "../../vendor/contracts/environment.ts";
import { WsRpcGroup } from "../../vendor/contracts/rpc.ts";
import type { ConnectionState } from "../protocol.ts";
import { backoffDelayMs } from "./backoff.ts";

const makeRpc = RpcClient.make(WsRpcGroup);
/** The typed T3 RPC client: one method per WS method name, e.g. rpc["orchestration.subscribeShell"]. */
export type T3Rpc = Effect.Success<typeof makeRpc>;

/** The server refused the token: it expired or was revoked. Pair again. */
export class AuthRejectedError extends Error {}

const HTTP_TIMEOUT_MS = 10_000;

/** POSTs and decodes the JSON reply with T3's own response schema (via its JSON codec). */
async function post<A, I>(schema: Schema.Codec<A, I>, url: string, init: RequestInit): Promise<A> {
  const res = await fetch(url, { ...init, method: "POST", signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
  if (res.status === 401 || res.status === 403) throw new AuthRejectedError(`T3 rejected the credential (${res.status})`);
  if (!res.ok) throw new Error(`T3 returned ${res.status}`);
  return Schema.decodeUnknownPromise(Schema.toCodecJson(schema))(await res.json());
}

/** Exchanges a one-time pairing code for a 30 day bearer token (T3's token-exchange grant). */
export async function exchangePairingCode(baseUrl: string, credential: string, label: string): Promise<string> {
  const body = await post(AuthAccessTokenResult, `${baseUrl}/oauth/token`, {
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: AuthTokenExchangeGrantType,
      subject_token: credential,
      subject_token_type: AuthEnvironmentBootstrapTokenType,
      requested_token_type: AuthAccessTokenType,
      client_label: label,
      client_device_type: "desktop",
    }),
  });
  return body.access_token;
}

/** `serverVersion` from the unauthenticated environment descriptor, or null if unreachable. */
export async function fetchServerVersion(baseUrl: string): Promise<string | null> {
  try {
    const res = await fetch(`${baseUrl}/.well-known/t3/environment`, { signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
    if (!res.ok) return null;
    const body = (await res.json()) as { serverVersion?: unknown };
    return typeof body.serverVersion === "string" ? body.serverVersion : null;
  } catch {
    return null;
  }
}

export interface ConnectionEvents {
  readonly onState: (state: ConnectionState) => void;
  /** A fresh socket is up; (re)subscribe streams. */
  readonly onConnected: () => void;
  readonly onAuthRejected: () => void;
}

/**
 * Keeps one socket open. Each attempt mints a new single-use ticket, so reconnects happen here
 * (with backoff) rather than inside the RPC protocol, whose own retries would reuse the ticket.
 */
export class T3Connection {
  private fiber: Fiber.Fiber<unknown, unknown> | null = null;
  private rpc: T3Rpc | null = null;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private generation = 0;
  private disposed = false;

  private readonly config: { readonly baseUrl: () => string; readonly token: () => Promise<string | undefined> };
  private readonly events: ConnectionEvents;

  constructor(config: T3Connection["config"], events: ConnectionEvents) {
    this.config = config;
    this.events = events;
  }

  start(): void {
    void this.connect();
  }

  /** Drop the socket and connect again immediately (Retry now, settings or token changes). */
  restart(): void {
    this.attempt = 0;
    this.teardown();
    void this.connect();
  }

  dispose(): void {
    this.disposed = true;
    this.teardown();
  }

  get connected(): boolean {
    return this.rpc !== null;
  }

  /** Runs one RPC call on the live socket. */
  call<A, E>(f: (rpc: T3Rpc) => Effect.Effect<A, E>): Promise<A> {
    if (!this.rpc) return Promise.reject(new Error("Not connected to T3"));
    return Effect.runPromise(f(this.rpc));
  }

  /** Runs a stream until disposed or the socket drops. Returns a stop function. */
  subscribe<A, E>(
    f: (rpc: T3Rpc) => Stream.Stream<A, E>,
    onItem: (item: A) => void,
    onError?: (message: string) => void,
  ): () => void {
    if (!this.rpc) return () => {};
    const fiber = Effect.runFork(Stream.runForEach(f(this.rpc), (item) => Effect.sync(() => onItem(item))));
    fiber.addObserver((exit) => {
      if (exit._tag === "Failure" && !Cause.hasInterruptsOnly(exit.cause)) onError?.(Cause.pretty(exit.cause).split("\n")[0] ?? "Stream failed");
    });
    return () => void Effect.runFork(Fiber.interrupt(fiber));
  }

  private teardown(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.generation++;
    this.rpc = null;
    const fiber = this.fiber;
    this.fiber = null;
    if (fiber) void Effect.runFork(Fiber.interrupt(fiber));
  }

  private async connect(): Promise<void> {
    if (this.disposed) return;
    const generation = ++this.generation;
    this.events.onState({ kind: "connecting" });
    const token = await this.config.token();
    if (generation !== this.generation) return;
    if (!token) return this.events.onState({ kind: "unpaired" });

    const baseUrl = this.config.baseUrl();
    let ticket: string;
    try {
      const body = await post(AuthWebSocketTicketResult, `${baseUrl}/api/auth/websocket-ticket/rpc`, {
        headers: { authorization: `Bearer ${token}` },
      });
      ticket = Redacted.value(body.ticket);
    } catch (error) {
      if (generation !== this.generation) return;
      if (error instanceof AuthRejectedError) {
        this.events.onAuthRejected();
        return this.events.onState({ kind: "unpaired" });
      }
      // fetch() rejects with TypeError on network failure; anything else is a real server answer.
      const message = error instanceof TypeError ? `Can't reach T3 at ${baseUrl}` : `T3 connection failed: ${error instanceof Error ? error.message : String(error)}`;
      return this.scheduleRetry(generation, message);
    }
    if (generation !== this.generation) return;

    const url = new URL("/ws", baseUrl.replace(/^http/, "ws"));
    url.searchParams.set("wsTicket", ticket);
    url.searchParams.set(ORCHESTRATION_PROTOCOL_QUERY_PARAM, String(ORCHESTRATION_PROTOCOL_VERSION));

    const hooks = RpcClient.ConnectionHooks.of({
      onConnect: Effect.sync(() => {
        if (generation !== this.generation) return;
        this.attempt = 0;
        this.events.onState({ kind: "online" });
      }),
      onDisconnect: Effect.sync(() => this.lost(generation, "Lost the connection to T3")),
    });
    const protocol = RpcClient.layerProtocolSocket({ retryTransientErrors: false, retryPolicy: Schedule.recurs(0) }).pipe(
      Layer.provide(Socket.layerWebSocket(url.toString())),
      Layer.provide(Socket.layerWebSocketConstructorGlobal),
      Layer.provide(RpcSerialization.layerJson),
      Layer.provide(Layer.succeed(RpcClient.ConnectionHooks, hooks)),
    );
    const program = Effect.gen({ self: this }, function* () {
      const rpc = yield* makeRpc;
      if (generation !== this.generation) return;
      this.rpc = rpc;
      this.events.onConnected();
      return yield* Effect.never;
    }).pipe(Effect.scoped, Effect.provide(protocol));

    const fiber = Effect.runFork(program);
    this.fiber = fiber;
    fiber.addObserver((exit) => {
      if (exit._tag === "Failure" && !Cause.hasInterruptsOnly(exit.cause)) this.lost(generation, "Lost the connection to T3");
    });
  }

  private lost(generation: number, message: string): void {
    if (generation !== this.generation || this.disposed) return;
    this.teardown();
    this.scheduleRetry(this.generation, message);
  }

  private scheduleRetry(generation: number, message: string): void {
    if (generation !== this.generation || this.disposed) return;
    const ms = backoffDelayMs(this.attempt++);
    this.events.onState({ kind: "offline", message, retryInSec: Math.round(ms / 1000) });
    this.timer = setTimeout(() => void this.connect(), ms);
  }
}
