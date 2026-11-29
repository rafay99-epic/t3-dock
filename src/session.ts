// The extension's single source of truth: connection state, the shell (projects + threads) and
// open threads. Views subscribe to `onDidChange*`; commands go through the methods below.
import { randomUUID } from "node:crypto";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import * as vscode from "vscode";
import { CheckpointId, CheckpointScopeId, CommandId, MessageId, ProjectId, RunId, RuntimeRequestId, ThreadId } from "../vendor/contracts/baseSchemas.ts";
import { ORCHESTRATION_PROTOCOL_HEADER, ORCHESTRATION_PROTOCOL_VERSION_TEXT } from "../vendor/contracts/environment.ts";
import { OrchestrationV2ThreadHistoryPage, type OrchestrationV2Command } from "../vendor/contracts/orchestrationV2.ts";
import { applyThreadHistoryPage } from "../vendor/client/threadStream.ts";
import { T3Connection, exchangePairingCode, fetchServerVersion } from "./connection/client.ts";
import type { PairingTarget } from "./connection/pairingInput.ts";
import type { ApprovalDecision, ConnectionState, RuntimeModeOption, SendMode } from "./protocol.ts";
import { applyShellItem, emptyShell, type ShellState, type ThreadShell } from "./state/shell.ts";
import { ThreadState } from "./state/thread.ts";

declare const __CONTRACTS_VERSION__: string;
const CONTRACTS_VERSION = typeof __CONTRACTS_VERSION__ === "string" ? __CONTRACTS_VERSION__ : "dev";
const CLIENT_LABEL = `T3 Dock (${vscode.env.appName})`;
const newCommandId = () => CommandId.make(randomUUID());

interface OpenThread {
  readonly state: ThreadState;
  readonly emitter: vscode.EventEmitter<void>;
  refs: number;
  stop: () => void;
}

export class Session implements vscode.Disposable {
  private readonly connection: T3Connection;
  private readonly connectionEmitter = new vscode.EventEmitter<ConnectionState>();
  private readonly shellEmitter = new vscode.EventEmitter<void>();
  private readonly threads = new Map<string, OpenThread>();
  private stopShell: () => void = () => {};
  private readonly secrets: vscode.SecretStorage;

  connectionState: ConnectionState = { kind: "connecting" };
  shell: ShellState = emptyShell;
  /** Set when the server's version differs from the contracts this build was synced against. */
  versionNotice: string | null = null;

  readonly onDidChangeConnection = this.connectionEmitter.event;
  readonly onDidChangeShell = this.shellEmitter.event;

  constructor(secrets: vscode.SecretStorage) {
    this.secrets = secrets;
    this.connection = new T3Connection(
      { baseUrl: () => this.baseUrl, token: () => Promise.resolve(this.secrets.get(this.tokenKey)) },
      {
        onState: (state) => {
          this.connectionState = state;
          void vscode.commands.executeCommand("setContext", "t3dock.connection", state.kind);
          this.connectionEmitter.fire(state);
        },
        onAuthRejected: () => void this.secrets.delete(this.tokenKey),
        onConnected: () => this.onConnected(),
      },
    );
  }

  get baseUrl(): string {
    return vscode.workspace.getConfiguration("t3Dock").get("url", "http://localhost:3773").replace(/\/+$/, "");
  }

  private get tokenKey(): string {
    return `t3Dock.token:${this.baseUrl}`;
  }

  start(): void {
    this.connection.start();
  }

  reconnect(): void {
    this.connection.restart();
  }

  dispose(): void {
    this.stopShell();
    for (const t of this.threads.values()) t.stop();
    this.connection.dispose();
  }

  /** Pairs with a code or link; a link naming another server switches `t3Dock.url` first. */
  async pair(target: PairingTarget): Promise<void> {
    if (target.baseUrl && target.baseUrl !== this.baseUrl) {
      await vscode.workspace.getConfiguration("t3Dock").update("url", target.baseUrl, vscode.ConfigurationTarget.Global);
    }
    const token = await exchangePairingCode(this.baseUrl, target.credential, CLIENT_LABEL);
    await this.secrets.store(this.tokenKey, token);
    this.connection.restart();
  }

  async forget(): Promise<void> {
    await this.secrets.delete(this.tokenKey);
    this.shell = emptyShell;
    this.shellEmitter.fire();
    this.connection.restart();
  }

  private onConnected(): void {
    void this.checkVersion();
    this.subscribeShell();
    for (const [threadId, open] of this.threads) {
      open.stop();
      open.stop = this.subscribeThread(threadId, open);
    }
  }

  private async checkVersion(): Promise<void> {
    const server = await fetchServerVersion(this.baseUrl);
    const ours = CONTRACTS_VERSION.replace(/^v/, "");
    this.versionNotice =
      server && ours !== "dev" && server !== ours
        ? `T3 ${server} differs from this build's contracts (${ours}). Most things work; resync if something breaks.`
        : null;
    this.shellEmitter.fire();
  }

  private subscribeShell(): void {
    this.stopShell();
    this.stopShell = this.connection.subscribe(
      (rpc) => rpc["orchestration.subscribeShell"]({}),
      (item) => {
        if (item.kind === "snapshot-required") return this.subscribeShell();
        const next = applyShellItem(this.shell, item);
        if (next === this.shell) return;
        this.shell = next;
        this.shellEmitter.fire();
      },
    );
  }

  thread(threadId: string): ThreadShell | undefined {
    return this.shell.threads.get(threadId);
  }

  /** Subscribes to a thread while at least one view holds it. Dispose the handle to release. */
  openThread(threadId: string): { readonly state: ThreadState; readonly onDidChange: vscode.Event<void>; dispose(): void } {
    let open = this.threads.get(threadId);
    if (!open) {
      const created: OpenThread = { state: new ThreadState(threadId), emitter: new vscode.EventEmitter<void>(), refs: 0, stop: () => {} };
      created.stop = this.subscribeThread(threadId, created);
      this.threads.set(threadId, created);
      open = created;
    }
    open.refs++;
    const held = open;
    return {
      state: held.state,
      onDidChange: held.emitter.event,
      dispose: () => {
        if (--held.refs > 0) return;
        held.stop();
        held.emitter.dispose();
        this.threads.delete(threadId);
      },
    };
  }

  private subscribeThread(threadId: string, open: OpenThread): () => void {
    return this.connection.subscribe(
      (rpc) => rpc["orchestration.subscribeThread"]({ threadId: ThreadId.make(threadId), acceptBoundedSnapshot: true }),
      (item) => {
        open.state.apply(item);
        open.emitter.fire();
      },
    );
  }

  private dispatch(command: OrchestrationV2Command) {
    return this.connection.call((rpc) => rpc["orchestration.dispatchCommand"](command));
  }

  /** Sends a prompt. `auto` starts a turn when idle; the other modes act on the running turn. */
  async send(threadId: string, text: string, mode: SendMode): Promise<void> {
    const activeRunId = this.thread(threadId)?.activeRunId ?? null;
    const commandId = newCommandId();
    const dispatchMode: Extract<OrchestrationV2Command, { type: "message.dispatch" }>["dispatchMode"] =
      activeRunId === null || mode === "auto"
        ? activeRunId === null ? { type: "start_immediately" } : { type: "steer_active", targetRunId: RunId.make(activeRunId) }
        : mode === "steer"
          ? { type: "steer_active", targetRunId: RunId.make(activeRunId) }
          : mode === "restart"
            ? { type: "restart_active", targetRunId: RunId.make(activeRunId) }
            : mode === "queue"
              ? { type: "queue_after_active" }
              : { type: "start_immediately" };
    await this.dispatch({
      type: "message.dispatch",
      commandId,
      threadId: ThreadId.make(threadId),
      messageId: MessageId.make(commandId),
      text,
      attachments: [],
      dispatchMode,
      createdBy: "user",
      creationSource: "web",
    });
  }

  async stop(threadId: string): Promise<void> {
    const runId = this.thread(threadId)?.activeRunId;
    if (!runId) return;
    await this.dispatch({ type: "run.interrupt", commandId: newCommandId(), threadId: ThreadId.make(threadId), runId: RunId.make(runId) });
  }

  async respond(threadId: string, requestId: string, decision: ApprovalDecision): Promise<void> {
    await this.dispatch({
      type: "runtime-request.respond",
      commandId: newCommandId(),
      threadId: ThreadId.make(threadId),
      requestId: RuntimeRequestId.make(requestId),
      decision,
    });
  }

  async answer(threadId: string, requestId: string, answers: Readonly<Record<string, string>>): Promise<void> {
    await this.dispatch({
      type: "runtime-request.respond",
      commandId: newCommandId(),
      threadId: ThreadId.make(threadId),
      requestId: RuntimeRequestId.make(requestId),
      answers,
    });
  }

  async restore(threadId: string, checkpointId: string, scopeId: string): Promise<void> {
    await this.dispatch({
      type: "checkpoint.rollback",
      commandId: newCommandId(),
      threadId: ThreadId.make(threadId),
      checkpointId: CheckpointId.make(checkpointId),
      scopeId: CheckpointScopeId.make(scopeId),
      restoreFiles: true,
    });
  }

  /** Starts a thread with its first prompt. Returns the new thread id. */
  async launch(input: { projectId: string; worktree: boolean; modelKey: string; runtimeMode: RuntimeModeOption; text: string }): Promise<string> {
    const model = this.modelOptions().find((m) => m.key === input.modelKey)?.selection;
    if (!model) throw new Error("Pick a model first");
    const commandId = newCommandId();
    const result = await this.connection.call((rpc) =>
      rpc["orchestration.launchThread"]({
        commandId,
        projectId: ProjectId.make(input.projectId),
        title: input.text.split("\n")[0]?.slice(0, 80) || "New thread",
        generateTitle: true,
        modelSelection: model,
        runtimeMode: input.runtimeMode,
        interactionMode: "default",
        workspaceStrategy: input.worktree ? { type: "worktree", baseRef: "main", startFromOrigin: true } : { type: "root" },
        initialMessage: { messageId: MessageId.make(commandId), text: input.text, attachments: [] },
      }),
    );
    return result.threadId;
  }

  /** Models seen on this server (project defaults and recent threads), newest first. */
  modelOptions(): { key: string; label: string; selection: ThreadShell["modelSelection"] }[] {
    const seen = new Map<string, { key: string; label: string; selection: ThreadShell["modelSelection"] }>();
    const add = (s: ThreadShell["modelSelection"] | null) => {
      if (!s) return;
      const key = `${s.instanceId}:${s.model}`;
      if (!seen.has(key)) seen.set(key, { key, label: s.model, selection: s });
    };
    const recent = [...this.shell.threads.values()].sort((a, b) => DateTime.toEpochMillis(b.updatedAt) - DateTime.toEpochMillis(a.updatedAt));
    for (const t of recent.slice(0, 200)) add(t.modelSelection);
    for (const p of this.shell.projects.values()) add(p.defaultModelSelection);
    return [...seen.values()];
  }

  /** Turn or whole-thread patch from T3's checkpoint store. */
  async diff(threadId: string, range: { from: number; to: number } | "thread"): Promise<string> {
    const id = ThreadId.make(threadId);
    const result =
      range === "thread"
        ? await this.connection.call((rpc) => rpc["orchestration.getFullThreadDiff"]({ threadId: id, toTurnCount: this.turnCount(threadId) }))
        : await this.connection.call((rpc) => rpc["orchestration.getTurnDiff"]({ threadId: id, fromTurnCount: range.from, toTurnCount: range.to }));
    return [result.diff, ...(result.repositories ?? []).map((r) => r.diff)].filter(Boolean).join("\n");
  }

  /** Completed checkpoints in the open thread, which is the turn count diffs are keyed on. */
  turnCount(threadId: string): number {
    return this.threads.get(threadId)?.state.projection?.checkpoints.length ?? 0;
  }

  /** Loads the next page of older turns through T3's HTTP history route. */
  async loadOlder(threadId: string): Promise<void> {
    const open = this.threads.get(threadId);
    const cursor = open?.state.historyCursor;
    const token = await this.secrets.get(this.tokenKey);
    if (!open || !cursor || !token) return;
    const url = new URL(`/api/orchestration/threads/${encodeURIComponent(threadId)}/history`, this.baseUrl);
    url.searchParams.set("cursor", cursor);
    const res = await fetch(url, { headers: { authorization: `Bearer ${token}`, [ORCHESTRATION_PROTOCOL_HEADER]: ORCHESTRATION_PROTOCOL_VERSION_TEXT } });
    if (!res.ok) throw new Error(`T3 returned ${res.status} loading history`);
    const page = await Schema.decodeUnknownPromise(OrchestrationV2ThreadHistoryPage)(await res.json());
    open.state.mutate((s) => applyThreadHistoryPage(s, cursor, page));
    open.emitter.fire();
  }
}
