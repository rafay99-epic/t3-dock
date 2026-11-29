// The tab's own T3 client: one socket (src/connection/client.ts, shared with the host), the shell
// stream, and ref-counted thread streams reduced with T3's own reducer. State lives in one zustand
// store; components read it with useT3(selector).
import * as Schema from "effect/Schema";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import {
  CommandId,
  ORCHESTRATION_PROTOCOL_HEADER,
  ORCHESTRATION_PROTOCOL_VERSION_TEXT,
  OrchestrationV2ThreadHistoryPage,
  ThreadId,
} from "@t3tools/contracts";
import {
  applyThreadHistoryPage,
  applyThreadStreamItem,
  initialThreadStreamState,
  type ThreadStreamState,
} from "@t3tools/client-runtime/state/thread-stream";
import { T3Connection, type T3Rpc } from "../../../src/connection/client.ts";
import type { ConnectionState } from "../../../src/protocol.ts";
import { applyShellItem, emptyShell, type ShellState } from "../../../src/state/shell.ts";
import { toHost } from "../host.ts";
import type * as Effect from "effect/Effect";
import type * as Stream from "effect/Stream";

export interface T3State {
  readonly connection: ConnectionState;
  readonly baseUrl: string;
  readonly shell: ShellState;
  /** Threads with a live subscription, keyed by id. */
  readonly threads: ReadonlyMap<string, ThreadStreamState>;
  readonly activeThreadId: string | null;
  /** A child thread (subagent, delegated, side chat) open beside the active one. */
  readonly sideThreadId: string | null;
  readonly workspaceFolders: readonly string[];
  /** The project the tab shows when several open folders are T3 projects; null picks the first. */
  readonly projectId: string | null;
  /** A new thread being written in this project (T3's draft screen), shown instead of a thread. */
  readonly draft: { readonly projectId: string } | null;
}

export const t3Store = createStore<T3State>(() => ({
  connection: { kind: "connecting" },
  baseUrl: "",
  shell: emptyShell,
  threads: new Map(),
  activeThreadId: null,
  sideThreadId: null,
  workspaceFolders: [],
  draft: null,
  projectId: null,
}));

export function useT3<T>(selector: (state: T3State) => T): T {
  return useStore(t3Store, selector);
}

const set = (patch: Partial<T3State>) => t3Store.setState(patch);

interface Subscription {
  count: number;
  stop: () => void;
}

class T3Client {
  private connection: T3Connection | null = null;
  private token = "";
  private stopShell: () => void = () => {};
  private readonly subscriptions = new Map<string, Subscription>();

  /** (Re)starts with credentials from the host. */
  init(baseUrl: string, token: string, workspaceFolders: readonly string[]): void {
    this.connection?.dispose();
    this.token = token;
    set({ baseUrl, workspaceFolders, shell: emptyShell, threads: new Map() });
    this.connection = new T3Connection(
      { baseUrl: () => baseUrl, token: async () => this.token },
      {
        onState: (connection) => set({ connection }),
        onConnected: () => this.onConnected(),
        onAuthRejected: () => toHost({ type: "authRejected" }),
      },
    );
    this.connection.start();
  }

  retry(): void {
    this.connection?.restart();
  }

  call<A, E>(f: (rpc: T3Rpc) => Effect.Effect<A, E>): Promise<A> {
    if (!this.connection) return Promise.reject(new Error("Not connected to T3"));
    return this.connection.call(f);
  }

  /** Runs a stream (e.g. live command output) on the current socket; returns the stop function. */
  subscribe<A, E>(f: (rpc: T3Rpc) => Stream.Stream<A, E>, onItem: (item: A) => void, onError?: (message: string) => void): () => void {
    return this.connection?.subscribe(f, onItem, onError) ?? (() => {});
  }

  /** The bearer token, for HTTP calls components make themselves (uploads, history). */
  get authorization(): string {
    return `Bearer ${this.token}`;
  }

  /**
   * Stops a thread: its run, background work and delegated tasks (T3's thread.stop, which
   * interruptThreadTurn uses on servers with the threadStop capability).
   */
  async stopThread(threadId: string): Promise<void> {
    await this.call((rpc) =>
      rpc["orchestration.dispatchCommand"]({ type: "thread.stop", commandId: CommandId.make(crypto.randomUUID()), threadId: ThreadId.make(threadId) }),
    );
  }

  /** Keeps a thread's stream open while held; returns the release function. */
  retainThread(threadId: string): () => void {
    const existing = this.subscriptions.get(threadId);
    if (existing) existing.count++;
    else this.subscriptions.set(threadId, { count: 1, stop: this.subscribeThread(threadId) });
    return () => {
      const sub = this.subscriptions.get(threadId);
      if (!sub || --sub.count > 0) return;
      sub.stop();
      this.subscriptions.delete(threadId);
      const threads = new Map(t3Store.getState().threads);
      threads.delete(threadId);
      set({ threads });
    };
  }

  /** Loads the next page of older turns ("Load earlier turns"). */
  async loadOlder(threadId: string): Promise<void> {
    const { baseUrl, threads } = t3Store.getState();
    const cursor = threads.get(threadId)?.historyCursor;
    if (!cursor) return;
    const url = new URL(`/api/orchestration/threads/${encodeURIComponent(threadId)}/history`, baseUrl);
    url.searchParams.set("cursor", cursor);
    const res = await fetch(url, {
      headers: { authorization: `Bearer ${this.token}`, [ORCHESTRATION_PROTOCOL_HEADER]: ORCHESTRATION_PROTOCOL_VERSION_TEXT },
    });
    if (!res.ok) throw new Error(`T3 returned ${res.status} loading history`);
    const page = await Schema.decodeUnknownPromise(Schema.toCodecJson(OrchestrationV2ThreadHistoryPage))(await res.json());
    this.updateThread(threadId, (state) => applyThreadHistoryPage(state, cursor, page));
  }

  private onConnected(): void {
    this.subscribeShell();
    for (const [threadId, sub] of this.subscriptions) {
      sub.stop();
      sub.stop = this.subscribeThread(threadId);
    }
  }

  private subscribeShell(): void {
    this.stopShell();
    this.stopShell =
      this.connection?.subscribe(
        (rpc) => rpc["orchestration.subscribeShell"]({}),
        (item) => {
          if (item.kind === "snapshot-required") return this.subscribeShell();
          const { shell } = t3Store.getState();
          const next = applyShellItem(shell, item);
          if (next !== shell) set({ shell: next });
        },
      ) ?? (() => {});
  }

  private subscribeThread(threadId: string): () => void {
    return (
      this.connection?.subscribe(
        (rpc) => rpc["orchestration.subscribeThread"]({ threadId: ThreadId.make(threadId), acceptBoundedSnapshot: true }),
        (item) => this.updateThread(threadId, (state) => applyThreadStreamItem(state, item)),
      ) ?? (() => {})
    );
  }

  private updateThread(threadId: string, f: (state: ThreadStreamState) => ThreadStreamState): void {
    const { threads } = t3Store.getState();
    const current = threads.get(threadId) ?? initialThreadStreamState;
    const next = f(current);
    if (next === current) return;
    set({ threads: new Map(threads).set(threadId, next) });
  }
}

export const t3 = new T3Client();
