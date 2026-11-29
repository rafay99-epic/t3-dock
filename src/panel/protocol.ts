// The contract between the extension host and the panel. The host owns T3 and builds this view model
// (src/model/*); the panel renders it and sends intents back. Plain JSON on the wire: times are epoch
// milliseconds, never DateTime objects.
//
// Host -> panel messages are typed only (we produce them). Panel -> host intents cross a trust boundary,
// so they are Effect Schemas, decoded before anything acts on them.
import * as Schema from "effect/Schema";
import type { ConnectionState, RunState } from "../protocol.ts";

// ---------------------------------------------------------------------------------------------------
// View model (host -> panel)

export interface ProjectView {
  readonly id: string;
  readonly title: string;
  readonly root: string;
}

/** What the panel shows at the top level. */
export type ProjectScope =
  | { readonly kind: "loading" }
  | { readonly kind: "noFolder" }
  /** The open folder isn't a T3 project; offer to add it. */
  | { readonly kind: "notAProject"; readonly folderName: string; readonly folderPath: string }
  | { readonly kind: "project"; readonly project: ProjectView; readonly others: readonly ProjectView[] };

export interface PullRequestView {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly state: "open" | "draft" | "merged" | "closed";
  readonly checks: "passing" | "failing" | "running" | "none";
  readonly watching: boolean;
}

export interface ThreadRowView {
  readonly id: string;
  readonly title: string;
  readonly state: RunState;
  /** "approval" / "question" / "key needed" when state is needs-input. */
  readonly attention: string | null;
  readonly updatedAt: number;
  readonly unread: boolean;
  readonly shelf: "active" | "snoozed" | "settled";
  readonly branch: string | null;
  /** Child agents (subagents, delegated threads) still running. */
  readonly liveAgents: number;
  readonly pullRequest: PullRequestView | null;
}

export interface ModelRef {
  readonly instanceId: string;
  readonly model: string;
  /** Display name, e.g. "Opus 5.5". */
  readonly label: string;
  /** Provider driver kind for the icon, e.g. "claudeAgent", "codex", "opencode". */
  readonly provider: string;
  readonly effort: string | null;
}

export interface AttachmentView {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly kind: "image" | "file";
}

export interface ContextChipView {
  readonly kind: "thread" | "skill" | "file" | "selection" | "terminal" | "other";
  readonly label: string;
  /** For thread chips: opens that thread. */
  readonly threadId?: string;
  readonly path?: string;
}

export type WorkEntryView =
  | { readonly kind: "command"; readonly id: string; readonly command: string; readonly status: ItemStatus; readonly exitCode: number | null; readonly durationMs: number | null; readonly outputTail: string | null }
  | { readonly kind: "edit"; readonly id: string; readonly path: string; readonly additions: number; readonly deletions: number; readonly status: ItemStatus }
  | { readonly kind: "read"; readonly id: string; readonly paths: readonly string[]; readonly status: ItemStatus }
  | { readonly kind: "search"; readonly id: string; readonly query: string; readonly web: boolean; readonly status: ItemStatus }
  | { readonly kind: "tool"; readonly id: string; readonly title: string; readonly detail: string | null; readonly status: ItemStatus };

export type ItemStatus = "running" | "done" | "failed";

export interface AgentCardView {
  readonly id: string;
  readonly kind: "subagent" | "delegated";
  readonly title: string;
  readonly model: ModelRef | null;
  /** Agent type for provider subagents ("Explore", "Plan"), else null. */
  readonly agentType: string | null;
  readonly status: "queued" | "running" | "waiting" | "done" | "failed" | "stopped";
  /** Live progress while running, result summary once done. */
  readonly line: string | null;
  readonly startedAt: number | null;
  readonly completedAt: number | null;
  /** Open target: the child thread, when there is one. */
  readonly childThreadId: string | null;
}

export interface QuestionView {
  readonly id: string;
  readonly header: string;
  readonly question: string;
  readonly multiSelect: boolean;
  readonly options: readonly { readonly label: string; readonly description: string | null }[];
}

/** One transcript row. `id` is stable across updates so patches can target it. */
export type TranscriptRow =
  | { readonly kind: "user"; readonly id: string; readonly at: number; readonly text: string; readonly attachments: readonly AttachmentView[]; readonly contexts: readonly ContextChipView[]; readonly steer: boolean }
  | { readonly kind: "assistant"; readonly id: string; readonly at: number; readonly markdown: string; readonly streaming: boolean }
  | { readonly kind: "reasoning"; readonly id: string; readonly at: number; readonly text: string; readonly durationMs: number | null; readonly streaming: boolean }
  | { readonly kind: "work"; readonly id: string; readonly at: number; readonly summary: string; readonly status: ItemStatus; readonly entries: readonly WorkEntryView[]; readonly durationMs: number | null }
  | { readonly kind: "agents"; readonly id: string; readonly at: number; readonly cards: readonly AgentCardView[] }
  | { readonly kind: "approval"; readonly id: string; readonly at: number; readonly requestId: string; readonly title: string; readonly detail: string | null; readonly status: "pending" | "approved" | "denied" | "expired" }
  | { readonly kind: "question"; readonly id: string; readonly at: number; readonly requestId: string; readonly questions: readonly QuestionView[]; readonly status: "pending" | "answered" | "expired"; readonly answers: Readonly<Record<string, string>> | null }
  | { readonly kind: "secret"; readonly id: string; readonly at: number; readonly requestId: string; readonly title: string; readonly fields: readonly { readonly name: string; readonly label: string; readonly secret: boolean }[]; readonly status: "pending" | "answered" | "ended" }
  | { readonly kind: "plan"; readonly id: string; readonly at: number; readonly planId: string; readonly title: string; readonly markdown: string; readonly accepted: boolean }
  | { readonly kind: "divider"; readonly id: string; readonly at: number; readonly icon: "compaction" | "model" | "handoff" | "fork" | "interrupt" | "info"; readonly text: string }
  | { readonly kind: "turn"; readonly id: string; readonly at: number; readonly runId: string; readonly durationMs: number | null; readonly filesChanged: number; readonly interrupted: boolean }
  | { readonly kind: "notice"; readonly id: string; readonly at: number; readonly tone: "info" | "warning" | "error"; readonly text: string }
  /** A turn item kind this build doesn't know (a newer server): shown neutrally, logged by the host. */
  | { readonly kind: "unknown"; readonly id: string; readonly at: number; readonly itemType: string };

export interface ThreadHeaderView {
  readonly id: string;
  readonly title: string;
  readonly projectTitle: string;
  readonly model: ModelRef | null;
  readonly runtimeMode: string;
  readonly interactionMode: "default" | "plan";
  readonly running: boolean;
  /** Epoch ms the current run started, for the elapsed timer. */
  readonly runStartedAt: number | null;
  /** Parent chain for a child thread (subagent, delegated, side chat): oldest first. */
  readonly breadcrumb: readonly { readonly id: string; readonly title: string }[];
  /** More turns exist above the loaded window ("Load earlier turns"). */
  readonly hasEarlier: boolean;
  readonly pullRequest: PullRequestView | null;
  /** Messages queued behind the active run. */
  readonly queued: readonly { readonly id: string; readonly text: string }[];
  /** True for provider-native subagents, which can't be messaged. */
  readonly readOnly: boolean;
}

/** Ordered keyed list patch: rows whose content changed, ids removed, and the order when it changed. */
export interface RowsPatch {
  readonly upsert: readonly TranscriptRow[];
  readonly remove: readonly string[];
  readonly order: readonly string[] | null;
}

export interface ModelOptionView extends ModelRef {
  readonly providerLabel: string;
  readonly efforts: readonly string[];
}

export type HostToPanel =
  | { readonly type: "connection"; readonly state: ConnectionState; readonly versionNotice: string | null }
  | { readonly type: "scope"; readonly scope: ProjectScope }
  | { readonly type: "threads"; readonly rows: readonly ThreadRowView[] }
  /** The open thread changed (or closed: null). Resets the transcript. */
  | { readonly type: "thread"; readonly header: ThreadHeaderView | null }
  | { readonly type: "rows"; readonly threadId: string; readonly patch: RowsPatch }
  | { readonly type: "models"; readonly options: readonly ModelOptionView[]; readonly skills: readonly string[] }
  | { readonly type: "devtools"; readonly enabled: boolean }
  | { readonly type: "error"; readonly message: string };

// ---------------------------------------------------------------------------------------------------
// Intents (panel -> host), decoded with these schemas

const ThreadIdField = Schema.String.check(Schema.isMinLength(1));

export const PanelIntent = Schema.Union([
  Schema.Struct({ type: Schema.Literal("ready") }),
  Schema.Struct({ type: Schema.Literal("connect") }),
  Schema.Struct({ type: Schema.Literal("retry") }),
  Schema.Struct({ type: Schema.Literal("addProject"), path: Schema.String }),
  Schema.Struct({ type: Schema.Literal("switchProject"), projectId: Schema.String }),
  Schema.Struct({ type: Schema.Literal("openThread"), threadId: ThreadIdField }),
  Schema.Struct({ type: Schema.Literal("closeThread") }),
  Schema.Struct({ type: Schema.Literal("loadEarlier") }),
  Schema.Struct({ type: Schema.Literal("openFile"), path: Schema.String, line: Schema.optional(Schema.Number) }),
  Schema.Struct({ type: Schema.Literal("openEditDiff"), itemId: Schema.String }),
  Schema.Struct({ type: Schema.Literal("openTurnDiff"), runId: Schema.String }),
  Schema.Struct({ type: Schema.Literal("respondApproval"), requestId: Schema.String, decision: Schema.Literals(["accept", "acceptForSession", "acceptAlways", "decline"]) }),
  Schema.Struct({ type: Schema.Literal("answerQuestion"), requestId: Schema.String, answers: Schema.Record(Schema.String, Schema.String) }),
  Schema.Struct({ type: Schema.Literal("answerSecret"), requestId: Schema.String, values: Schema.Record(Schema.String, Schema.String) }),
  Schema.Struct({ type: Schema.Literal("stop") }),
  Schema.Struct({ type: Schema.Literal("runInTerminal"), command: Schema.String }),
  Schema.Struct({ type: Schema.Literal("copy"), text: Schema.String }),
  Schema.Struct({ type: Schema.Literal("log"), level: Schema.Literals(["error", "warn", "info", "debug"]), message: Schema.String }),
]);
export type PanelIntent = typeof PanelIntent.Type;

/** Decodes an intent from the panel, or null (logged by the caller) when it doesn't match. */
export const decodePanelIntent = Schema.decodeUnknownOption(PanelIntent);
