import * as Schema from "effect/Schema";
import type { ConnectionState, RunState } from "../protocol.ts";

export interface ProjectView {
  readonly id: string;
  readonly title: string;
  readonly root: string;
}

export type ProjectScope =
  | { readonly kind: "loading" }
  | { readonly kind: "noFolder" }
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

export type ThreadAttention = "approval" | "question" | "key needed";

export interface ThreadRowView {
  readonly id: string;
  readonly title: string;
  readonly state: RunState;
  readonly attention: ThreadAttention | null;
  readonly updatedAt: number;
  readonly unread: boolean;
  readonly shelf: "active" | "snoozed" | "settled";
  readonly branch: string | null;
  readonly liveAgents: number;
  readonly pullRequest: PullRequestView | null;
}

export interface ModelRef {
  readonly instanceId: string;
  readonly model: string;
  readonly label: string;
  readonly provider: string;
  readonly effort: string | null;
}

export interface AttachmentView {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly kind: "image" | "file";
  readonly url: string | null;
}

export interface ContextChipView {
  readonly kind: "thread" | "skill" | "file" | "selection" | "terminal" | "other";
  readonly label: string;
  readonly threadId?: string;
  readonly path?: string;
}

export type WorkEntryView =
  | { readonly kind: "command"; readonly id: string; readonly command: string; readonly status: ItemStatus; readonly exitCode: number | null; readonly durationMs: number | null; readonly outputTail: string | null; readonly title?: string; readonly outputOmitted?: boolean }
  | { readonly kind: "edit"; readonly id: string; readonly path: string; readonly additions: number; readonly deletions: number; readonly status: ItemStatus }
  | { readonly kind: "read"; readonly id: string; readonly paths: readonly string[]; readonly status: ItemStatus }
  | { readonly kind: "search"; readonly id: string; readonly query: string; readonly web: boolean; readonly status: ItemStatus }
  | { readonly kind: "tool"; readonly id: string; readonly title: string; readonly detail: string | null; readonly status: ItemStatus; readonly error?: string }
  | { readonly kind: "thought"; readonly id: string; readonly text: string; readonly durationMs: number | null; readonly status: ItemStatus };

export type ItemStatus = "running" | "done" | "failed";

export interface AgentCardView {
  readonly id: string;
  readonly kind: "subagent" | "delegated";
  readonly title: string;
  readonly model: ModelRef | null;
  readonly agentType: string | null;
  readonly status: "queued" | "running" | "waiting" | "done" | "failed" | "stopped";
  readonly line: string | null;
  readonly startedAt: number | null;
  readonly completedAt: number | null;
  readonly childThreadId: string | null;
  readonly canStop?: boolean;
  readonly findings?: number;
}

export interface QuestionView {
  readonly id: string;
  readonly header: string;
  readonly question: string;
  readonly multiSelect: boolean;
  readonly options: readonly { readonly label: string; readonly description: string | null }[];
  readonly allowCustom?: boolean;
}

export interface ApprovalOptionView {
  readonly decision: "accept" | "acceptForSession" | "acceptAlways" | "decline";
  readonly label: string;
}

export interface PlanStepView {
  readonly text: string;
  readonly status: "pending" | "running" | "completed";
}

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
  | { readonly kind: "unknown"; readonly id: string; readonly at: number; readonly itemType: string };

export interface ThreadHeaderView {
  readonly id: string;
  readonly title: string;
  readonly projectTitle: string;
  readonly model: ModelRef | null;
  readonly runtimeMode: string;
  readonly interactionMode: "default" | "plan";
  readonly running: boolean;
  readonly runStartedAt: number | null;
  readonly attention: ThreadAttention | null;
  readonly breadcrumb: readonly { readonly id: string; readonly title: string }[];
  readonly hasEarlier: boolean;
  readonly pullRequest: PullRequestView | null;
  readonly queued: readonly { readonly id: string; readonly text: string }[];
  readonly readOnly: boolean;
}

export interface RowsPatch {
  readonly upsert: readonly TranscriptRow[];
  readonly remove: readonly string[];
  readonly order: readonly string[] | null;
}

export interface ModelOptionView extends ModelRef {
  readonly providerLabel: string;
  readonly efforts: readonly string[];
}

export interface FamilyMemberView {
  readonly id: string;
  readonly title: string;
  readonly role: "orchestrator" | "delegated" | "subagent" | "fork" | "sideChat";
  readonly depth: number;
  readonly status: AgentCardView["status"];
  readonly model: ModelRef | null;
  readonly startedAt: number | null;
  readonly completedAt: number | null;
  readonly current: boolean;
}

export type HostToPanel =
  | { readonly type: "connection"; readonly state: ConnectionState; readonly versionNotice: string | null }
  | { readonly type: "scope"; readonly scope: ProjectScope }
  | { readonly type: "threads"; readonly rows: readonly ThreadRowView[] }
  | { readonly type: "thread"; readonly header: ThreadHeaderView | null }
  | { readonly type: "rows"; readonly threadId: string; readonly patch: RowsPatch }
  | { readonly type: "models"; readonly options: readonly ModelOptionView[]; readonly skills: readonly string[] }
  | { readonly type: "devtools"; readonly enabled: boolean }
  | { readonly type: "commandOutput"; readonly itemId: string; readonly mode: "replace" | "append"; readonly text: string; readonly truncated: boolean; readonly running: boolean }
  | { readonly type: "family"; readonly threadId: string; readonly members: readonly FamilyMemberView[] }
  | { readonly type: "composer"; readonly event: ComposerEvent }
  | { readonly type: "error"; readonly message: string };

export type ComposerEvent =
  | { readonly kind: "upload"; readonly localId: string; readonly status: "uploading"; readonly progress: number }
  | { readonly kind: "upload"; readonly localId: string; readonly status: "ready"; readonly image: ComposerImage }
  | { readonly kind: "upload"; readonly localId: string; readonly status: "failed"; readonly error: string }
  | { readonly kind: "context"; readonly context: ComposerContext }
  | { readonly kind: "result"; readonly clientId: string; readonly error: string | null }
  | { readonly kind: "defaults"; readonly model: ModelRef | null; readonly projectModels: Readonly<Record<string, ModelRef>>; readonly runtimeMode: RuntimeModeValue };

const ThreadIdField = Schema.String.check(Schema.isMinLength(1));
export const ModelPick = Schema.Struct({ instanceId: Schema.String.check(Schema.isMinLength(1)), model: Schema.String.check(Schema.isMinLength(1)) });
export type ModelPick = typeof ModelPick.Type;
const TextField = Schema.String.check(Schema.isMinLength(1));

const NonEmpty = Schema.String.check(Schema.isMinLength(1));
export const RuntimeModeField = Schema.Literals(["approval-required", "auto-accept-edits", "auto", "full-access"]);
export type RuntimeModeValue = typeof RuntimeModeField.Type;
export const ComposerModel = Schema.Struct({ instanceId: NonEmpty, model: NonEmpty, effort: Schema.NullOr(Schema.String) });
export type ComposerModel = typeof ComposerModel.Type;
export const ComposerImage = Schema.Struct({ attachmentId: NonEmpty, name: NonEmpty, mimeType: NonEmpty, sizeBytes: Schema.Number });
export type ComposerImage = typeof ComposerImage.Type;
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
  Schema.Struct({ type: Schema.Literal("loadCommandOutput"), itemId: Schema.String }),
  Schema.Struct({ type: Schema.Literal("watchCommandOutput"), itemId: Schema.String, watch: Schema.Boolean }),
  Schema.Struct({ type: Schema.Literal("signAttachments"), ids: Schema.Array(Schema.String) }),
  Schema.Struct({ type: Schema.Literal("respondApproval"), requestId: Schema.String, decision: Schema.Literals(["accept", "acceptForSession", "acceptAlways", "decline"]) }),
  Schema.Struct({ type: Schema.Literal("answerQuestion"), requestId: Schema.String, answers: Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Array(Schema.String)])) }),
  Schema.Struct({ type: Schema.Literal("answerSecret"), requestId: Schema.String, values: Schema.Record(Schema.String, Schema.String) }),
  Schema.Struct({ type: Schema.Literal("stop") }),
  Schema.Struct({ type: Schema.Literal("stopSubagent"), subagentId: Schema.String }),
  Schema.Struct({ type: Schema.Literal("openFamily") }),
  Schema.Struct({ type: Schema.Literal("delegateTask"), task: TextField, model: ModelPick, title: Schema.optional(Schema.String) }),
  Schema.Struct({ type: Schema.Literal("sendToModels"), text: TextField, models: Schema.Array(ModelPick).check(Schema.isMinLength(1)) }),
  Schema.Struct({ type: Schema.Literal("forkThread"), runId: Schema.optional(Schema.String), sideChat: Schema.Boolean }),
  Schema.Struct({ type: Schema.Literal("mergeBack") }),
  Schema.Struct({ type: Schema.Literal("runInTerminal"), command: Schema.String }),
  Schema.Struct({ type: Schema.Literal("openUrl"), url: Schema.String }),
  Schema.Struct({ type: Schema.Literal("linkPullRequest"), threadId: ThreadIdField, reference: Schema.String.check(Schema.isMinLength(1)) }),
  Schema.Struct({ type: Schema.Literal("watchPullRequest"), threadId: ThreadIdField, watching: Schema.Boolean }),
  Schema.Struct({ type: Schema.Literal("syncPullRequest"), threadId: ThreadIdField }),
  Schema.Struct({ type: Schema.Literal("copy"), text: Schema.String }),
  Schema.Struct({ type: Schema.Literal("insertAtCursor"), text: Schema.String }),
  Schema.Struct({ type: Schema.Literal("acceptPlan"), planId: Schema.String, markdown: Schema.String }),
  Schema.Struct({ type: Schema.Literal("log"), level: Schema.Literals(["error", "warn", "info", "debug"]), message: Schema.String }),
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

export const decodePanelIntent = Schema.decodeUnknownOption(PanelIntent);
