// Messages between the extension host and the chat webview. Plain JSON only: the host maps T3's
// projection into these view types (src/state/chatModel.ts) so the webview never sees raw T3 data.

export type RunState = "idle" | "running" | "needs-input" | "failed";

export type ConnectionState =
  | { readonly kind: "unpaired" }
  | { readonly kind: "connecting" }
  | { readonly kind: "online" }
  | { readonly kind: "offline"; readonly message: string; readonly retryInSec: number };

export type ItemStatus = "running" | "done" | "failed";

export type ChatItem =
  | { readonly kind: "user"; readonly id: string; readonly text: string; readonly files: readonly string[] }
  | { readonly kind: "assistant"; readonly id: string; readonly markdown: string; readonly streaming: boolean }
  | { readonly kind: "reasoning"; readonly id: string; readonly text: string; readonly streaming: boolean; readonly seconds: number | null }
  | {
      readonly kind: "command";
      readonly id: string;
      readonly command: string;
      readonly status: ItemStatus;
      readonly exitCode: number | null;
      readonly durationMs: number | null;
      /** Last lines of output; set for failed commands, expandable for others. */
      readonly output: string | null;
    }
  | {
      /** Consecutive file_change turn items grouped into one block. */
      readonly kind: "files";
      readonly id: string;
      readonly files: readonly FileRow[];
    }
  | { readonly kind: "tool"; readonly id: string; readonly name: string; readonly status: ItemStatus; readonly durationMs: number | null }
  | { readonly kind: "search"; readonly id: string; readonly web: boolean; readonly query: string; readonly results: number | null }
  | { readonly kind: "todo"; readonly id: string; readonly steps: readonly TodoStep[] }
  | { readonly kind: "plan"; readonly id: string; readonly markdown: string; readonly streaming: boolean }
  | {
      readonly kind: "approval";
      readonly id: string;
      readonly requestId: string;
      readonly title: string;
      /** Command line, file path or tool name the agent wants to use. */
      readonly detail: string;
      readonly status: "pending" | "approved" | "denied" | "expired";
    }
  | {
      readonly kind: "input";
      readonly id: string;
      readonly requestId: string;
      readonly questions: readonly InputQuestion[];
      readonly status: "pending" | "answered" | "dismissed";
    }
  | { readonly kind: "subagent"; readonly id: string; readonly title: string; readonly status: ItemStatus; readonly childThreadId: string | null }
  | { readonly kind: "notice"; readonly id: string; readonly level: "info" | "warning" | "error"; readonly text: string }
  | { readonly kind: "checkpoint"; readonly id: string; readonly ordinal: number; readonly files: number };

export interface FileRow {
  /** Turn item id; the host resolves it back to the patch when opening a diff. */
  readonly itemId: string;
  readonly path: string;
  readonly additions: number;
  readonly deletions: number;
}

export interface TodoStep {
  readonly id: string;
  readonly text: string;
  readonly state: "done" | "active" | "pending";
}

export interface InputQuestion {
  readonly id: string;
  readonly prompt: string;
  readonly options: readonly string[];
}

export interface ThreadView {
  readonly threadId: string;
  readonly title: string;
  readonly project: string;
  readonly branch: string | null;
  readonly state: RunState;
  /** Epoch ms when the active run started; drives the elapsed timer. */
  readonly runStartedAt: number | null;
  readonly model: string;
  /** Raw server value; the webview labels it (src/format.ts runtimeLabel). */
  readonly runtimeMode: string;
  readonly items: readonly ChatItem[];
  /** True while older turns exist on the server that are not loaded. */
  readonly hasMoreHistory: boolean;
}

export interface LaunchOptions {
  readonly projects: readonly { readonly id: string; readonly title: string }[];
  readonly defaultProjectId: string | null;
  /** Models seen on this server; `key` round-trips to the host. */
  readonly models: readonly { readonly key: string; readonly label: string }[];
  readonly defaultModelKey: string | null;
  readonly runtimeModes: readonly RuntimeModeOption[];
}

/** T3's runtime modes, in the order the launch form offers them. */
export const RUNTIME_MODES = ["full-access", "auto", "auto-accept-edits", "approval-required"] as const;
export type RuntimeModeOption = (typeof RUNTIME_MODES)[number];

/** How a prompt is delivered while a turn runs. `auto` = start now when idle. */
export type SendMode = "auto" | "steer" | "queue" | "startNow" | "restart";

export type ApprovalDecision = "accept" | "acceptForSession" | "acceptAlways" | "decline";

export type HostMessage =
  | { readonly type: "connection"; readonly state: ConnectionState }
  /** `null` view means no thread is open: show the new thread form. */
  | { readonly type: "thread"; readonly view: ThreadView | null }
  | { readonly type: "launchOptions"; readonly options: LaunchOptions }
  | { readonly type: "follow"; readonly on: boolean }
  | { readonly type: "error"; readonly message: string };

export type WebviewMessage =
  | { readonly type: "ready" }
  | { readonly type: "send"; readonly text: string; readonly mode: SendMode }
  | { readonly type: "stop" }
  | { readonly type: "respond"; readonly requestId: string; readonly decision: ApprovalDecision }
  | { readonly type: "answer"; readonly requestId: string; readonly answers: Readonly<Record<string, string>> }
  | { readonly type: "openFileDiff"; readonly itemId: string }
  | { readonly type: "openThreadDiff" }
  | { readonly type: "restore"; readonly checkpointItemId: string }
  | { readonly type: "openThread"; readonly threadId: string }
  | { readonly type: "loadOlder" }
  | { readonly type: "toggleFollow" }
  | { readonly type: "retryConnection" }
  | {
      readonly type: "launch";
      readonly projectId: string;
      readonly worktree: boolean;
      readonly modelKey: string;
      readonly runtimeMode: RuntimeModeOption;
      readonly text: string;
    };
