// Single turn items -> rows: messages, request cards (approvals, questions, secrets), plans, dividers and
// notices. Work items and subagents are grouped elsewhere (work.ts, agents.ts).
import type { KnownComposerContextRecord, OrchestrationV2RuntimeRequest, OrchestrationV2ThreadProjection } from "@t3tools/contracts";
import type { ApprovalOptionView, AttachmentView, ContextChipView, TranscriptRow } from "../../panel/protocol.ts";
import type { AttachmentUrls } from "./attachments.ts";
import { basename } from "./text.ts";
import type { ItemOf } from "./work.ts";

type Projection = OrchestrationV2ThreadProjection;
type Row<K extends TranscriptRow["kind"]> = Extract<TranscriptRow, { kind: K }>;

/** Lookups the item mappers share, built once per projection. */
export interface ItemContext {
  readonly messageText: ReadonlyMap<string, string>;
  readonly requests: ReadonlyMap<string, OrchestrationV2RuntimeRequest>;
  readonly plans: ReadonlyMap<string, Projection["plans"][number]>;
  /** Plans a run was started from (accepted). */
  readonly startedPlans: ReadonlySet<string>;
  readonly urls: AttachmentUrls;
}

export function itemContext(projection: Projection, urls: AttachmentUrls): ItemContext {
  return {
    messageText: new Map(projection.messages.map((m) => [m.id as string, m.text])),
    requests: new Map(projection.runtimeRequests.map((r) => [r.id as string, r])),
    plans: new Map(projection.plans.map((p) => [p.id as string, p])),
    startedPlans: new Set(projection.runs.flatMap((run) => (run.sourcePlanRef ? [run.sourcePlanRef.planId as string] : []))),
    urls,
  };
}

/** A message body, restored from its message record when the item's copy was deduped. */
const bodyOf = (item: { readonly text: string; readonly textOmitted?: true; readonly messageId: string }, ctx: ItemContext) =>
  item.textOmitted ? (ctx.messageText.get(item.messageId) ?? item.text) : item.text;

function attachmentView(attachment: ItemOf<"user_message">["attachments"][number], ctx: ItemContext): AttachmentView {
  const kind = attachment.type === "image" ? "image" : "file";
  return { id: attachment.id, name: attachment.name, mimeType: attachment.mimeType, kind, url: kind === "image" ? ctx.urls.get(attachment.id) : null };
}

type ContextRecord = NonNullable<ItemOf<"user_message">["context"]>["records"][number];

/** Records of a kind this build knows; unknown kinds carry an opaque `payload`. */
const isKnownRecord = (record: ContextRecord): record is KnownComposerContextRecord => !("payload" in record);

/** One context record as a chip, or null when another part of the bubble shows it (attachments). */
function contextChip(record: ContextRecord, attachmentIds: ReadonlySet<string>): ContextChipView | null {
  if (!isKnownRecord(record)) return { kind: "other", label: record.label || record.kind };
  switch (record.kind) {
    case "image":
    case "file":
      return attachmentIds.has(record.attachmentId) ? null : { kind: "file", label: record.label || record.name };
    case "thread":
      return { kind: "thread", label: record.title || record.label || "Thread", threadId: record.threadId };
    case "skill":
      return { kind: "skill", label: record.name };
    case "mention":
      return { kind: "file", label: record.label || basename(record.path), path: record.path };
    case "terminal":
      return { kind: "terminal", label: `${record.terminalLabel} ${record.lineStart}-${record.lineEnd}` };
    case "review-comment":
      return { kind: "selection", label: `${basename(record.filePath)} ${record.rangeLabel}`, path: record.filePath };
    default:
      return { kind: "other", label: record.label || record.kind };
  }
}

export function userRow(item: ItemOf<"user_message">, at: number, ctx: ItemContext): Row<"user"> {
  const attachments = item.attachments.map((a) => attachmentView(a, ctx));
  const ids = new Set(attachments.map((a) => a.id));
  const contexts = (item.context?.records ?? []).flatMap((record) => contextChip(record, ids) ?? []);
  const steer = item.inputIntent === "steer" || item.inputIntent === "promoted_queued_to_steer";
  return { kind: "user", id: item.id, at, text: bodyOf(item, ctx), attachments, contexts, steer };
}

export function assistantRow(item: ItemOf<"assistant_message">, at: number, live: boolean, ctx: ItemContext): Row<"assistant"> {
  return { kind: "assistant", id: item.id, at, markdown: bodyOf(item, ctx), streaming: item.streaming && live };
}

const APPROVAL_TITLES: Record<ItemOf<"approval_request">["requestKind"], string> = {
  command: "Run this command?",
  "file-read": "Read these files?",
  "file-change": "Apply these edits?",
  "mcp-elicitation": "A tool is asking for input",
  permission: "Allow this?",
};

const DEFAULT_APPROVAL_OPTIONS: readonly ApprovalOptionView[] = [
  { decision: "accept", label: "Allow" },
  { decision: "acceptForSession", label: "Allow for this session" },
  { decision: "decline", label: "Deny" },
];

/** Approval card: status from the runtime request when T3 has it, else from the item. */
export function approvalRow(item: ItemOf<"approval_request">, at: number, ctx: ItemContext): Row<"approval"> {
  const request = ctx.requests.get(item.requestId);
  const decided = request?.decision;
  const status: Row<"approval">["status"] =
    request === undefined
      ? item.status === "pending" || item.status === "waiting" || item.status === "running"
        ? "pending"
        : item.status === "completed"
          ? "approved"
          : "expired"
      : request.status === "pending"
        ? "pending"
        : request.status === "resolved"
          ? decided === "decline" || decided === "cancel"
            ? "denied"
            : "approved"
          : "expired";
  const options = (item.options ?? []).flatMap((o): ApprovalOptionView[] => (o.decision === "cancel" ? [] : [{ decision: o.decision, label: o.label }]));
  const title = item.title ?? (item.appName ? `${item.appName} is asking` : APPROVAL_TITLES[item.requestKind]);
  return {
    kind: "approval",
    id: item.id,
    at,
    requestId: item.requestId,
    title,
    detail: item.prompt ?? item.reason ?? null,
    status,
    options: options.length > 0 ? options : DEFAULT_APPROVAL_OPTIONS,
  };
}

/** An answer value as display text ("a, b" for multi-select). */
function answerText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(answerText).join(", ");
  if (typeof value === "object" && value !== null && "answers" in value) return answerText(value.answers);
  return value === undefined || value === null ? "" : JSON.stringify(value);
}

const answerMap = (answers: Readonly<Record<string, unknown>> | undefined): Readonly<Record<string, string>> | null =>
  answers ? Object.fromEntries(Object.entries(answers).map(([key, value]) => [key, answerText(value)])) : null;

export function questionRow(item: ItemOf<"user_input_request">, at: number, ctx: ItemContext): Row<"question"> {
  const request = ctx.requests.get(item.requestId);
  const answers = answerMap(item.questionAnswer?.answers ?? request?.answers);
  const status: Row<"question">["status"] =
    answers !== null || request?.status === "resolved"
      ? "answered"
      : (request === undefined ? item.status === "pending" || item.status === "waiting" || item.status === "running" : request.status === "pending")
        ? "pending"
        : "expired";
  return {
    kind: "question",
    id: item.id,
    at,
    requestId: item.requestId,
    questions: item.questions.map((q) => ({
      id: q.id,
      header: q.header,
      question: q.question,
      multiSelect: q.multiSelect ?? false,
      options: q.options.map((o) => ({ label: o.label, description: o.description || null })),
      ...(q.allowCustomAnswer ? { allowCustom: true } : {}),
    })),
    status,
    answers,
  };
}

/** Secret card. `requestId` is the turn item id: secrets.answerRequest takes the item, not a runtime request. */
export function secretRow(item: ItemOf<"secret_request">, at: number): Row<"secret"> {
  const fields = item.fields?.length
    ? item.fields.map((f) => ({ name: f.name, label: f.label, secret: f.secret ?? true }))
    : [{ name: "secret", label: item.label, secret: true }];
  const status: Row<"secret">["status"] = item.secretStatus === "pending" ? "pending" : item.secretStatus === "saved" ? "answered" : "ended";
  return {
    kind: "secret",
    id: item.id,
    at,
    requestId: item.id,
    title: item.label,
    fields,
    status,
    ...(item.reason ? { reason: item.reason } : {}),
    ...(item.url ? { link: item.url } : {}),
  };
}

const planAccepted = (planId: string, ctx: ItemContext) => {
  const status = ctx.plans.get(planId)?.status;
  return status === "active" || status === "completed" || ctx.startedPlans.has(planId);
};

export function proposedPlanRow(item: ItemOf<"proposed_plan">, at: number, live: boolean, ctx: ItemContext): Row<"plan"> {
  const heading = /^#{1,3}\s+(.+)$/m.exec(item.markdown)?.[1]?.trim();
  return {
    kind: "plan",
    id: item.id,
    at,
    planId: item.planId,
    title: item.title ?? heading ?? "Plan",
    markdown: item.markdown,
    accepted: planAccepted(item.planId, ctx),
    ...(item.streaming && live ? { streaming: true } : {}),
  };
}

export function todoRow(item: ItemOf<"todo_list">, at: number, ctx: ItemContext): Row<"plan"> {
  const done = item.steps.filter((s) => s.status === "completed").length;
  return {
    kind: "plan",
    id: item.id,
    at,
    planId: item.planId,
    title: item.title ?? `To do, ${done} of ${item.steps.length} done`,
    markdown: item.explanation ?? "",
    accepted: planAccepted(item.planId, ctx),
    steps: item.steps.map((s) => ({ text: s.text, status: s.status })),
  };
}

const tokens = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

export function compactionRow(item: ItemOf<"compaction">, at: number): Row<"divider"> {
  const sizes = item.beforeTokenCount !== undefined && item.afterTokenCount !== undefined ? ` (${tokens(item.beforeTokenCount)} to ${tokens(item.afterTokenCount)} tokens)` : "";
  const text = item.status === "running" || item.status === "pending" ? "Compacting context" : `Context compacted${sizes}`;
  return { kind: "divider", id: item.id, at, icon: "compaction", text };
}

export function handoffRow(item: ItemOf<"handoff">, at: number): Row<"divider"> {
  const to = item.toModel ?? item.toProviderInstanceId;
  return { kind: "divider", id: item.id, at, icon: "handoff", text: `Switched to ${to}, context handed off` };
}

/** The divider before a user message that changed model or effort. */
export function modelSwitchRow(item: ItemOf<"user_message">, at: number): Row<"divider"> | null {
  const change = item.modelSwitch;
  if (!change) return null;
  const effort = (selection: typeof change.to) => {
    const option = selection.options?.find((o) => o.id === "effort" || o.id === "variant");
    return typeof option?.value === "string" ? ` ${option.value}` : "";
  };
  const text =
    change.from.model === change.to.model ? `Effort set to${effort(change.to) || " default"}` : `Switched to ${change.to.model}${effort(change.to)}`;
  return { kind: "divider", id: `${item.id}:model`, at, icon: "model", text };
}

export function forkRow(item: ItemOf<"fork">, at: number): Row<"divider"> {
  return { kind: "divider", id: item.id, at, icon: "fork", text: item.title ?? "Forked from another thread" };
}

export function threadCreatedRow(item: ItemOf<"thread_created">, at: number): Row<"divider"> {
  return { kind: "divider", id: item.id, at, icon: "fork", text: item.title ?? `Started a thread on ${item.targetModel}` };
}

export function interruptRow(item: ItemOf<"run_interrupt_request"> | ItemOf<"run_interrupt_result">, at: number): Row<"divider"> {
  const fallback = item.type === "run_interrupt_request" ? "Stopping" : "Stopped";
  return { kind: "divider", id: item.id, at, icon: "interrupt", text: item.message || fallback };
}

export function systemNoticeRow(item: ItemOf<"system_notice">, at: number): Row<"notice"> {
  return { kind: "notice", id: item.id, at, tone: item.level ?? "warning", text: item.message };
}

export function errorRow(item: ItemOf<"error">, at: number): Row<"notice"> {
  const retry = item.retry ? ` Retrying (attempt ${item.retry.attempt}${item.retry.maxAttempts ? ` of ${item.retry.maxAttempts}` : ""}).` : "";
  return { kind: "notice", id: item.id, at, tone: item.retry ? "warning" : "error", text: `${item.failure.message}${retry}` };
}

export function notificationRow(item: ItemOf<"notification">, at: number): Row<"notice"> {
  return { kind: "notice", id: item.id, at, tone: item.outcome === "failed" ? "warning" : "info", text: item.summary };
}

export function linkRequestRow(item: ItemOf<"link_request">, at: number): Row<"notice"> {
  const target = item.label ?? item.url ?? "another machine";
  const text =
    item.linkStatus === "pending"
      ? `Asked to link ${target}. Answer in T3.`
      : item.linkStatus === "linked"
        ? `Linked ${item.linkedLabel ?? target}`
        : `Didn't link ${target} (${item.linkStatus})`;
  return { kind: "notice", id: item.id, at, tone: item.linkStatus === "failed" ? "warning" : "info", text };
}
