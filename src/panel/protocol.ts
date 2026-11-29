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

/** What a needs-input thread waits on: an approval, a question, or a secret only the user can give. */
export type ThreadAttention = "approval" | "question" | "key needed";

export interface ThreadRowView {
  readonly id: string;
  readonly title: string;
  readonly state: RunState;
  /** Set when state is needs-input. */
  readonly attention: ThreadAttention | null;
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
  /** Reading: a signed display URL (assets.createUrl) once the host has one, else null. */
  readonly url: string | null;
}

export interface ContextChipView {
  readonly kind: "thread" | "skill" | "file" | "selection" | "terminal" | "other";
  readonly label: string;
  /** For thread chips: opens that thread. */
  readonly threadId?: string;
  readonly path?: string;
}

export type WorkEntryView =
  | { readonly kind: "command"; readonly id: string; readonly command: string; readonly status: ItemStatus; readonly exitCode: number | null; readonly durationMs: number | null; readonly outputTail: string | null; readonly title?: string; readonly outputOmitted?: boolean }
  | { readonly kind: "edit"; readonly id: string; readonly path: string; readonly additions: number; readonly deletions: number; readonly status: ItemStatus }
  | { readonly kind: "read"; readonly id: string; readonly paths: readonly string[]; readonly status: ItemStatus }
  | { readonly kind: "search"; readonly id: string; readonly query: string; readonly web: boolean; readonly status: ItemStatus }
  | { readonly kind: "tool"; readonly id: string; readonly title: string; readonly detail: string | null; readonly status: ItemStatus; readonly error?: string }
  /** Reading: thinking between tool calls, folded into the work group it belongs to. */
  | { readonly kind: "thought"; readonly id: string; readonly text: string; readonly durationMs: number | null; readonly status: ItemStatus };
// Reading: on command entries, `title` is T3's description of the command and `outputOmitted` means the
// output wasn't sent with the item (fetch it with loadCommandOutput). On a failed tool entry, `error` is
// the start of the tool's error output when T3 sent it with the item.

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
  /** Agents: a running subagent with a record, so Stop (subagent.stop) can reach it. */
  readonly canStop?: boolean;
  /** Agents: findings in a finished reviewer's result (council), when the text gives a count. */
  readonly findings?: number;
}

export interface QuestionView {
  readonly id: string;
  readonly header: string;
  readonly question: string;
  readonly multiSelect: boolean;
  readonly options: readonly { readonly label: string; readonly description: string | null }[];
  /** Reading: the question accepts a typed answer besides its options. */
  readonly allowCustom?: boolean;
}

/** Reading: one button on an approval card. */
export interface ApprovalOptionView {
  readonly decision: "accept" | "acceptForSession" | "acceptAlways" | "decline";
  readonly label: string;
}

/** Reading: one step of a todo list plan. */
export interface PlanStepView {
  readonly text: string;
  readonly status: "pending" | "running" | "completed";
}

// Reading row notes: `work.defaultOpen` is the auto-collapse rule (the panel keeps the user's own toggle
// over it). `turn.foldedIds` are the rows a finished turn folds into "Worked for 4m" until expanded;
// `turn.diffable` means a checkpoint exists for Open diff. `secret.requestId` is the secret request's
// turn item id (secrets.answerRequest takes turnItemId); a request without fields has one field named
// "secret", and answerSecret with empty values means decline.

/** One transcript row. `id` is stable across updates so patches can target it. */
export type TranscriptRow =
  | { readonly kind: "user"; readonly id: string; readonly at: number; readonly text: string; readonly attachments: readonly AttachmentView[]; readonly contexts: readonly ContextChipView[]; readonly steer: boolean }
  | { readonly kind: "assistant"; readonly id: string; readonly at: number; readonly markdown: string; readonly streaming: boolean }
  | { readonly kind: "reasoning"; readonly id: string; readonly at: number; readonly text: string; readonly durationMs: number | null; readonly streaming: boolean }
  | { readonly kind: "work"; readonly id: string; readonly at: number; readonly summary: string; readonly status: ItemStatus; readonly entries: readonly WorkEntryView[]; readonly durationMs: number | null; readonly defaultOpen?: boolean }
  | { readonly kind: "agents"; readonly id: string; readonly at: number; readonly cards: readonly AgentCardView[] }
  | { readonly kind: "approval"; readonly id: string; readonly at: number; readonly requestId: string; readonly title: string; readonly detail: string | null; readonly status: "pending" | "approved" | "denied" | "expired"; readonly options?: readonly ApprovalOptionView[] }
  | { readonly kind: "question"; readonly id: string; readonly at: number; readonly requestId: string; readonly questions: readonly QuestionView[]; readonly status: "pending" | "answered" | "expired"; readonly answers: Readonly<Record<string, string>> | null }
  | { readonly kind: "secret"; readonly id: string; readonly at: number; readonly requestId: string; readonly title: string; readonly fields: readonly { readonly name: string; readonly label: string; readonly secret: boolean }[]; readonly status: "pending" | "answered" | "ended"; readonly reason?: string; readonly link?: string }
  | { readonly kind: "plan"; readonly id: string; readonly at: number; readonly planId: string; readonly title: string; readonly markdown: string; readonly accepted: boolean; readonly steps?: readonly PlanStepView[]; readonly streaming?: boolean }
  | { readonly kind: "divider"; readonly id: string; readonly at: number; readonly icon: "compaction" | "model" | "handoff" | "fork" | "interrupt" | "info"; readonly text: string }
  | { readonly kind: "turn"; readonly id: string; readonly at: number; readonly runId: string; readonly durationMs: number | null; readonly filesChanged: number; readonly interrupted: boolean; readonly failed?: boolean; readonly diffable?: boolean; readonly foldedIds?: readonly string[] }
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
  /** The run waits on the user (same source as the thread row's needs-input); the header shows a bell, not the spinner. */
  readonly attention: ThreadAttention | null;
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

/** Agents: one thread in the open thread's family (orchestration.getThreadFamily), in tree order. */
export interface FamilyMemberView {
  readonly id: string;
  readonly title: string;
  readonly role: "orchestrator" | "delegated" | "subagent" | "fork" | "sideChat";
  /** 0 for the root; children are one deeper than their parent. */
  readonly depth: number;
  readonly status: AgentCardView["status"];
  readonly model: ModelRef | null;
  readonly startedAt: number | null;
  readonly completedAt: number | null;
  /** The thread the panel has open. */
  readonly current: boolean;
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
  /** Reading: a command's output for an expanded entry. replace resets it, append extends it; running false ends it. */
  | { readonly type: "commandOutput"; readonly itemId: string; readonly mode: "replace" | "append"; readonly text: string; readonly truncated: boolean; readonly running: boolean }
  /** Agents: the open thread's family for the Agents overlay (answers openFamily). */
  | { readonly type: "family"; readonly threadId: string; readonly members: readonly FamilyMemberView[] }
  /** Writing: upload progress, attached editor context, send/launch results, new-thread defaults. */
  | { readonly type: "composer"; readonly event: ComposerEvent }
  | { readonly type: "error"; readonly message: string };

/** Writing: what the host tells the composer. */
export type ComposerEvent =
  | { readonly kind: "upload"; readonly localId: string; readonly status: "uploading"; readonly progress: number }
  | { readonly kind: "upload"; readonly localId: string; readonly status: "ready"; readonly image: ComposerImage }
  | { readonly kind: "upload"; readonly localId: string; readonly status: "failed"; readonly error: string }
  /** The active editor's file or selection, ready to show as a chip. */
  | { readonly kind: "context"; readonly context: ComposerContext }
  /** A send or launch finished: error null means it went through (clear the draft). */
  | { readonly kind: "result"; readonly clientId: string; readonly error: string | null }
  /** What a new thread gets when the user picks nothing: the project's default model, else `model`. */
  | { readonly kind: "defaults"; readonly model: ModelRef | null; readonly projectModels: Readonly<Record<string, ModelRef>>; readonly runtimeMode: RuntimeModeValue };

// ---------------------------------------------------------------------------------------------------
// Intents (panel -> host), decoded with these schemas

const ThreadIdField = Schema.String.check(Schema.isMinLength(1));
/** Agents: a model picked from the catalog (the `models` message). */
export const ModelPick = Schema.Struct({ instanceId: Schema.String.check(Schema.isMinLength(1)), model: Schema.String.check(Schema.isMinLength(1)) });
export type ModelPick = typeof ModelPick.Type;
const TextField = Schema.String.check(Schema.isMinLength(1));

// Writing (composer). The panel holds drafts; the host turns them into T3 commands and context records.
const NonEmpty = Schema.String.check(Schema.isMinLength(1));
/** Writing: T3's permission modes (RuntimeMode), most careful first. */
export const RuntimeModeField = Schema.Literals(["approval-required", "auto-accept-edits", "auto", "full-access"]);
export type RuntimeModeValue = typeof RuntimeModeField.Type;
/** Writing: a model plus its effort (null when the model has no effort control or the default is fine). */
export const ComposerModel = Schema.Struct({ instanceId: NonEmpty, model: NonEmpty, effort: Schema.NullOr(Schema.String) });
export type ComposerModel = typeof ComposerModel.Type;
/** Writing: an image already uploaded (attachments.createUploadUrl), by its T3 attachment id. */
export const ComposerImage = Schema.Struct({ attachmentId: NonEmpty, name: NonEmpty, mimeType: NonEmpty, sizeBytes: Schema.Number });
export type ComposerImage = typeof ComposerImage.Type;
/** Writing: one context chip. thread (@), skill ($), mention (a workspace file by path), file (an uploaded snippet). */
export const ComposerContext = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("thread"), threadId: ThreadIdField, title: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("skill"), name: NonEmpty }),
  Schema.Struct({ kind: Schema.Literal("mention"), path: NonEmpty, label: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("file"), attachmentId: NonEmpty, name: NonEmpty, mimeType: NonEmpty, sizeBytes: Schema.Number, label: Schema.String }),
]);
export type ComposerContext = typeof ComposerContext.Type;

export const PanelIntent = Schema.Union([
  Schema.Struct({ type: Schema.Literal("ready") }),
  Schema.Struct({ type: Schema.Literal("connect") }),
  Schema.Struct({ type: Schema.Literal("retry") }),
  Schema.Struct({ type: Schema.Literal("addProject"), path: Schema.String }),
  Schema.Struct({ type: Schema.Literal("openFolder") }),
  Schema.Struct({ type: Schema.Literal("switchProject"), projectId: Schema.String }),
  Schema.Struct({ type: Schema.Literal("openThread"), threadId: ThreadIdField }),
  Schema.Struct({ type: Schema.Literal("closeThread") }),
  Schema.Struct({ type: Schema.Literal("loadEarlier") }),
  Schema.Struct({ type: Schema.Literal("openFile"), path: Schema.String, line: Schema.optional(Schema.Number) }),
  Schema.Struct({ type: Schema.Literal("openEditDiff"), itemId: Schema.String }),
  Schema.Struct({ type: Schema.Literal("openTurnDiff"), runId: Schema.String }),
  // Reading: full command output (getTurnItem), live output while an entry is expanded, image URLs.
  Schema.Struct({ type: Schema.Literal("loadCommandOutput"), itemId: Schema.String }),
  Schema.Struct({ type: Schema.Literal("watchCommandOutput"), itemId: Schema.String, watch: Schema.Boolean }),
  Schema.Struct({ type: Schema.Literal("signAttachments"), ids: Schema.Array(Schema.String) }),
  Schema.Struct({ type: Schema.Literal("respondApproval"), requestId: Schema.String, decision: Schema.Literals(["accept", "acceptForSession", "acceptAlways", "decline"]) }),
  // One answer per question id: a string, or a list for multi-select questions (as T3 expects).
  Schema.Struct({ type: Schema.Literal("answerQuestion"), requestId: Schema.String, answers: Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Array(Schema.String)])) }),
  Schema.Struct({ type: Schema.Literal("answerSecret"), requestId: Schema.String, values: Schema.Record(Schema.String, Schema.String) }),
  Schema.Struct({ type: Schema.Literal("stop") }),
  // Agents: stop one subagent, the family overlay, hand off (delegated_task.request), several models
  // (one launchThread each), fork / side chat from a run (latest when absent), merge a side chat back.
  Schema.Struct({ type: Schema.Literal("stopSubagent"), subagentId: Schema.String }),
  Schema.Struct({ type: Schema.Literal("openFamily") }),
  Schema.Struct({ type: Schema.Literal("delegateTask"), task: TextField, model: ModelPick, title: Schema.optional(Schema.String) }),
  Schema.Struct({ type: Schema.Literal("sendToModels"), text: TextField, models: Schema.Array(ModelPick).check(Schema.isMinLength(1)) }),
  Schema.Struct({ type: Schema.Literal("forkThread"), runId: Schema.optional(Schema.String), sideChat: Schema.Boolean }),
  Schema.Struct({ type: Schema.Literal("mergeBack") }),
  Schema.Struct({ type: Schema.Literal("runInTerminal"), command: Schema.String }),
  // Editor: links (localhost in Simple Browser, else the system browser), and the thread's PR: link one
  // (a URL, 123 or #123), watch or stop watching its checks, sync it now.
  Schema.Struct({ type: Schema.Literal("openUrl"), url: Schema.String }),
  Schema.Struct({ type: Schema.Literal("linkPullRequest"), threadId: ThreadIdField, reference: Schema.String.check(Schema.isMinLength(1)) }),
  Schema.Struct({ type: Schema.Literal("watchPullRequest"), threadId: ThreadIdField, watching: Schema.Boolean }),
  Schema.Struct({ type: Schema.Literal("syncPullRequest"), threadId: ThreadIdField }),
  Schema.Struct({ type: Schema.Literal("copy"), text: Schema.String }),
  /** Inserts text at the active editor's cursor (replacing any selection), e.g. from a code block. */
  Schema.Struct({ type: Schema.Literal("insertAtCursor"), text: Schema.String }),
  /** Implements a proposed plan: leaves plan mode and sends it as T3 web does (sourcePlanRef). */
  Schema.Struct({ type: Schema.Literal("acceptPlan"), planId: Schema.String, markdown: Schema.String }),
  Schema.Struct({ type: Schema.Literal("log"), level: Schema.Literals(["error", "warn", "info", "debug"]), message: Schema.String }),
  // Writing: the model catalog feed, send (mode: send when idle, steer or queue while running), new thread,
  // model/effort, modes, image upload (base64, the host uploads), editor context, queued messages.
  Schema.Struct({ type: Schema.Literal("watchModels") }),
  Schema.Struct({ type: Schema.Literal("send"), clientId: NonEmpty, mode: Schema.Literals(["send", "steer", "queue"]), text: Schema.String, images: Schema.Array(ComposerImage), contexts: Schema.Array(ComposerContext) }),
  Schema.Struct({
    type: Schema.Literal("launch"),
    clientId: NonEmpty,
    projectId: NonEmpty,
    text: TextField,
    images: Schema.Array(ComposerImage),
    contexts: Schema.Array(ComposerContext),
    model: Schema.NullOr(ComposerModel),
    runtimeMode: Schema.NullOr(RuntimeModeField),
    interactionMode: Schema.Literals(["default", "plan"]),
    workspace: Schema.Literals(["local", "worktree"]),
  }),
  Schema.Struct({ type: Schema.Literal("setModel"), model: ComposerModel }),
  Schema.Struct({ type: Schema.Literal("setRuntimeMode"), runtimeMode: RuntimeModeField }),
  Schema.Struct({ type: Schema.Literal("setInteractionMode"), interactionMode: Schema.Literals(["default", "plan"]) }),
  Schema.Struct({ type: Schema.Literal("uploadImage"), localId: NonEmpty, name: NonEmpty, mimeType: NonEmpty, dataBase64: NonEmpty.check(Schema.isMaxLength(14_000_000)) }),
  Schema.Struct({ type: Schema.Literal("discardImage"), attachmentId: NonEmpty }),
  Schema.Struct({ type: Schema.Literal("attachEditor") }),
  Schema.Struct({ type: Schema.Literal("editQueued"), runId: NonEmpty, text: TextField }),
  Schema.Struct({ type: Schema.Literal("cancelQueued"), runId: NonEmpty }),
]);
export type PanelIntent = typeof PanelIntent.Type;

/** Decodes an intent from the panel, or null (logged by the caller) when it doesn't match. */
export const decodePanelIntent = Schema.decodeUnknownOption(PanelIntent);
