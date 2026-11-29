// The extension's single source of truth: connection state, the shell (projects + threads),
// the server's model catalog and open threads. Views subscribe to `onDidChange*`; commands go
// through the methods below.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import * as vscode from "vscode";
import { CheckpointId, CheckpointScopeId, CommandId, MessageId, ProjectId, RunId, RuntimeRequestId, ThreadId } from "../vendor/contracts/baseSchemas.ts";
import { ORCHESTRATION_PROTOCOL_HEADER, ORCHESTRATION_PROTOCOL_VERSION_TEXT } from "../vendor/contracts/environment.ts";
import type { ModelSelection } from "../vendor/contracts/modelSelection.ts";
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

/** Stable key for a model across threads and the catalog; round-trips through the webview. */
export const modelKey = (s: Pick<ModelSelection, "instanceId" | "model">) => `${s.instanceId}:${s.model}`;

export interface ModelOption {
  readonly key: string;
  readonly label: string;
  readonly selection: ModelSelection;
}

/** A view's hold on a thread subscription; dispose to release it. */
export interface ThreadHandle {
  readonly state: ThreadState;
  readonly onDidChange: vscode.Event<void>;
  dispose(): void;
}

interface OpenThread {
  readonly state: ThreadState;
  readonly emitter: vscode.EventEmitter<void>;
  refs: number;
  stop: () => void;
}

type DispatchMode = Extract<OrchestrationV2Command, { type: "message.dispatch" }>["dispatchMode"];

export class Session implements vscode.Disposable {
  private readonly connection: T3Connection;
  private readonly connectionEmitter = new vscode.EventEmitter<ConnectionState>();
  private readonly shellEmitter = new vscode.EventEmitter<void>();
  private readonly threads = new Map<string, OpenThread>();
  private stopShell: () => void = () => {};
  private readonly secrets: vscode.SecretStorage;
  private catalog: readonly ModelOption[] = [];
  readonly log = vscode.window.createOutputChannel("T3 Dock", { log: true });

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
          if (state.kind === "offline") this.log.warn(state.message);
          void vscode.commands.executeCommand("setContext", "t3dock.connection", state.kind);
          this.connectionEmitter.fire(state);
        },
        onAuthRejected: () => {
          this.log.warn("T3 rejected the stored token; pair again.");
          void this.secrets.delete(this.tokenKey);
        },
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
    this.log.dispose();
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
    void this.loadCatalog();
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

  /** Installed, enabled providers' models from server.getConfig, so a fresh server can launch. */
  private async loadCatalog(): Promise<void> {
    try {
      const config = await this.connection.call((rpc) => rpc["server.getConfig"]({}));
      this.catalog = config.providers
        .filter((p) => p.enabled && p.installed)
        .flatMap((p) =>
          p.models.map((m): ModelOption => {
            const selection: ModelSelection = { instanceId: p.instanceId, model: m.slug };
            return { key: modelKey(selection), label: `${m.name} (${p.displayName ?? p.instanceId})`, selection };
          }),
        );
      this.shellEmitter.fire();
    } catch (error) {
      this.log.warn(`Couldn't load the model catalog: ${String(error)}`);
    }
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
      (message) => this.log.error(`Shell stream ended: ${message}`),
    );
  }

  thread(threadId: string): ThreadShell | undefined {
    return this.shell.threads.get(threadId);
  }

  /** The folder a thread works in: its worktree, else its project's root. */
  workspaceRoot(threadId: string): string | null {
    const thread = this.thread(threadId);
    if (!thread) return null;
    return thread.worktreePath ?? this.shell.projects.get(thread.projectId)?.workspaceRoot ?? null;
  }

  /** Subscribes to a thread while at least one view holds it. */
  openThread(threadId: string): ThreadHandle {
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
      (message) => this.log.error(`Thread ${threadId} stream ended: ${message}`),
    );
  }

  private dispatch(command: OrchestrationV2Command) {
    return this.connection.call((rpc) => rpc["orchestration.dispatchCommand"](command));
  }

  /** Sends a prompt. With no run active every mode starts a turn; otherwise `auto` steers. */
  async send(threadId: string, text: string, mode: SendMode): Promise<void> {
    const activeRunId = this.thread(threadId)?.activeRunId ?? null;
    const dispatchMode = ((): DispatchMode => {
      if (activeRunId === null) return { type: "start_immediately" };
      const targetRunId = RunId.make(activeRunId);
      switch (mode) {
        case "auto":
        case "steer":
          return { type: "steer_active", targetRunId };
        case "restart":
          return { type: "restart_active", targetRunId };
        case "queue":
          return { type: "queue_after_active" };
        case "startNow":
          return { type: "start_immediately" };
      }
    })();
    const commandId = newCommandId();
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
    const root = this.shell.projects.get(input.projectId)?.workspaceRoot;
    const workspaceStrategy = input.worktree && root ? { type: "worktree" as const, baseRef: await defaultBranch(root), startFromOrigin: true } : { type: "root" as const };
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
        workspaceStrategy,
        initialMessage: { messageId: MessageId.make(commandId), text: input.text, attachments: [] },
      }),
    );
    return result.threadId;
  }

  /** Models for the launch form: recently used first, then the server's catalog. */
  modelOptions(): readonly ModelOption[] {
    const seen = new Map<string, ModelOption>();
    const add = (o: ModelOption) => {
      if (!seen.has(o.key)) seen.set(o.key, o);
    };
    const recent = [...this.shell.threads.values()].sort((a, b) => DateTime.toEpochMillis(b.updatedAt) - DateTime.toEpochMillis(a.updatedAt));
    for (const t of recent.slice(0, 200)) add({ key: modelKey(t.modelSelection), label: t.modelSelection.model, selection: t.modelSelection });
    for (const o of this.catalog) add(o);
    return [...seen.values()];
  }

  /** The whole thread's patch from T3's checkpoint store. */
  async threadDiff(threadId: string): Promise<string> {
    const toTurnCount = this.threads.get(threadId)?.state.projection?.checkpoints.length ?? 0;
    const result = await this.connection.call((rpc) => rpc["orchestration.getFullThreadDiff"]({ threadId: ThreadId.make(threadId), toTurnCount }));
    return [result.diff, ...(result.repositories ?? []).map((r) => r.diff)].filter(Boolean).join("\n");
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
    const page = await Schema.decodeUnknownPromise(Schema.toCodecJson(OrchestrationV2ThreadHistoryPage))(await res.json());
    open.state.mutate((s) => applyThreadHistoryPage(s, cursor, page));
    open.emitter.fire();
  }
}

/** The repo's default branch (origin/HEAD), for new worktrees. Falls back to "main". */
async function defaultBranch(root: string): Promise<string> {
  try {
    const { stdout } = await promisify(execFile)("git", ["-C", root, "symbolic-ref", "--short", "refs/remotes/origin/HEAD"], { timeout: 5000 });
    return stdout.trim().replace(/^origin\//, "") || "main";
  } catch {
    return "main";
  }
}
