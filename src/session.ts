// The editor side's view of T3: connection state, the token, and the shell (projects + threads) for
// the tree, status bar and approval notifications. The T3 tab runs its own client for everything else.
import { randomUUID } from "node:crypto";
import * as vscode from "vscode";
import { CommandId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import { T3Connection, exchangePairingCode, fetchServerVersion } from "./connection/client.ts";
import type { PairingTarget } from "./connection/pairingInput.ts";
import type { ApprovalDecision, ConnectionState } from "./protocol.ts";
import { applyShellItem, emptyShell, type ShellState, type ThreadShell } from "./state/shell.ts";

declare const __CONTRACTS_VERSION__: string;
const CONTRACTS_VERSION = typeof __CONTRACTS_VERSION__ === "string" ? __CONTRACTS_VERSION__ : "dev";
const CLIENT_LABEL = `T3 Dock (${vscode.env.appName})`;

export class Session implements vscode.Disposable {
  private readonly connection: T3Connection;
  private readonly connectionEmitter = new vscode.EventEmitter<ConnectionState>();
  private readonly shellEmitter = new vscode.EventEmitter<void>();
  private stopShell: () => void = () => {};
  private readonly secrets: vscode.SecretStorage;
  readonly log = vscode.window.createOutputChannel("T3 Dock", { log: true });

  connectionState: ConnectionState = { kind: "connecting" };
  shell: ShellState = emptyShell;
  /** Set when the server's version differs from the T3 code this build vendored. */
  versionNotice: string | null = null;

  readonly onDidChangeConnection = this.connectionEmitter.event;
  readonly onDidChangeShell = this.shellEmitter.event;

  constructor(secrets: vscode.SecretStorage) {
    this.secrets = secrets;
    this.connection = new T3Connection(
      { baseUrl: () => this.baseUrl, token: () => this.token() },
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
        onConnected: () => {
          void this.checkVersion();
          this.subscribeShell();
        },
      },
    );
  }

  get baseUrl(): string {
    return vscode.workspace.getConfiguration("t3Dock").get("url", "http://localhost:3773").replace(/\/+$/, "");
  }

  private get tokenKey(): string {
    return `t3Dock.token:${this.baseUrl}`;
  }

  /** The stored bearer token for the current server, if paired. */
  async token(): Promise<string | undefined> {
    return this.secrets.get(this.tokenKey);
  }

  start(): void {
    this.connection.start();
  }

  reconnect(): void {
    this.connection.restart();
  }

  dispose(): void {
    this.stopShell();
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

  thread(threadId: string): ThreadShell | undefined {
    return this.shell.threads.get(threadId);
  }

  /** Answers an approval from an editor notification. */
  async respond(threadId: string, requestId: string, decision: ApprovalDecision): Promise<void> {
    await this.connection.call((rpc) =>
      rpc["orchestration.dispatchCommand"]({
        type: "runtime-request.respond",
        commandId: CommandId.make(randomUUID()),
        threadId: ThreadId.make(threadId),
        requestId: RuntimeRequestId.make(requestId),
        decision,
      }),
    );
  }

  private async checkVersion(): Promise<void> {
    const server = await fetchServerVersion(this.baseUrl);
    const ours = CONTRACTS_VERSION.replace(/^v/, "");
    this.versionNotice =
      server && ours !== "dev" && server !== ours
        ? `T3 ${server} differs from this build's vendored T3 code (${ours}). Most things work; resync if something breaks.`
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
      (message) => this.log.error(`Shell stream ended: ${message}`),
    );
  }
}
