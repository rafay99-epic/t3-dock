// T3 turn items -> the chat webview's ChatItem list. Pure; covered by test/chatModel.test.ts.
import * as DateTime from "effect/DateTime";
import type { OrchestrationV2RuntimeRequest, OrchestrationV2TurnItem } from "../../vendor/contracts/orchestrationV2.ts";
import type { ChatItem, FileRow, ItemStatus, TodoStep } from "../protocol.ts";

export type TurnItem = OrchestrationV2TurnItem;
export type RuntimeRequest = OrchestrationV2RuntimeRequest;

const OUTPUT_TAIL_LINES = 40;

const APPROVAL_TITLES: Partial<Record<Extract<TurnItem, { type: "approval_request" }>["requestKind"], string>> = {
  command: "Run this command?",
  "file-change": "Edit this file?",
  "file-read": "Read this file?",
  "mcp-elicitation": "Answer this tool request?",
};

const millis = (d: DateTime.Utc | null) => (d ? DateTime.toEpochMillis(d) : null);
const durationMs = (i: TurnItem) => {
  const start = millis(i.startedAt), end = millis(i.completedAt);
  return start !== null && end !== null ? end - start : null;
};
const statusOf = (i: TurnItem, failed = false): ItemStatus =>
  i.status === "running" || i.status === "pending" || i.status === "waiting"
    ? "running"
    : failed || i.status === "failed" || i.status === "interrupted" || i.status === "cancelled"
      ? "failed"
      : "done";
const tail = (text: string | undefined) => (text ? text.split("\n").slice(-OUTPUT_TAIL_LINES).join("\n") : null);

/**
 * Maps the visible timeline to chat rows. Consecutive file changes collapse into one block, and
 * approval/question status comes from the matching runtime request, which outlives the turn item.
 */
export function toChatItems(items: readonly TurnItem[], requests: readonly RuntimeRequest[]): ChatItem[] {
  const requestById = new Map(requests.map((r) => [r.id as string, r]));
  const out: ChatItem[] = [];
  let checkpoints = 0;

  const pushFile = (row: FileRow, id: string) => {
    const last = out.at(-1);
    if (last?.kind === "files") out[out.length - 1] = { ...last, files: [...last.files, row] };
    else out.push({ kind: "files", id, files: [row] });
  };

  for (const i of items) {
    switch (i.type) {
      case "user_message":
        out.push({ kind: "user", id: i.id, text: i.text, files: [] });
        break;
      case "assistant_message":
        out.push({ kind: "assistant", id: i.id, markdown: i.text, streaming: i.streaming });
        break;
      case "reasoning": {
        const ms = durationMs(i);
        out.push({ kind: "reasoning", id: i.id, text: i.text, streaming: i.streaming, seconds: ms === null ? null : Math.round(ms / 1000) });
        break;
      }
      case "command_execution": {
        const failed = (i.exitCode !== undefined && i.exitCode !== 0) || i.outputIndicatesFailure === true;
        out.push({
          kind: "command",
          id: i.id,
          command: i.input,
          status: statusOf(i, failed),
          exitCode: i.exitCode ?? null,
          durationMs: durationMs(i),
          output: tail(i.output),
        });
        break;
      }
      case "file_change":
        pushFile({ itemId: i.id, path: i.fileName, additions: i.additions ?? 0, deletions: i.deletions ?? 0 }, i.id);
        break;
      case "dynamic_tool":
        out.push({ kind: "tool", id: i.id, name: i.toolName ?? i.title ?? "Tool", status: statusOf(i), durationMs: durationMs(i) });
        break;
      case "web_search":
        out.push({ kind: "search", id: i.id, web: true, query: i.patterns?.join(", ") ?? i.title ?? "", results: i.results?.length ?? null });
        break;
      case "file_search":
        out.push({ kind: "search", id: i.id, web: false, query: i.pattern ?? i.title ?? "", results: i.results?.length ?? null });
        break;
      case "todo_list":
        out.push({
          kind: "todo",
          id: i.id,
          steps: i.steps.map((s): TodoStep => ({ id: s.id, text: s.text, state: s.status === "completed" ? "done" : s.status === "running" ? "active" : "pending" })),
        });
        break;
      case "proposed_plan":
        out.push({ kind: "plan", id: i.id, markdown: i.markdown, streaming: i.streaming });
        break;
      case "approval_request": {
        const req = requestById.get(i.requestId);
        out.push({
          kind: "approval",
          id: i.id,
          requestId: i.requestId,
          title: APPROVAL_TITLES[i.requestKind] ?? "Allow this action?",
          detail: i.prompt ?? i.reason ?? i.appName ?? i.title ?? "",
          status: approvalStatus(i, req),
        });
        break;
      }
      case "user_input_request": {
        const req = requestById.get(i.requestId);
        out.push({
          kind: "input",
          id: i.id,
          requestId: i.requestId,
          questions: i.questions.map((q) => ({ id: q.id, prompt: q.question, options: q.options.map((o) => o.label) })),
          status: !req || req.status === "pending" ? (i.questionAnswer ? "answered" : "pending") : req.status === "resolved" ? "answered" : "dismissed",
        });
        break;
      }
      case "subagent":
        out.push({ kind: "subagent", id: i.id, title: i.title ?? i.prompt?.split("\n")[0] ?? "Subagent", status: statusOf(i), childThreadId: i.childThreadId ?? null });
        break;
      case "system_notice":
        out.push({ kind: "notice", id: i.id, level: i.level ?? "info", text: i.message });
        break;
      case "error":
        out.push({ kind: "notice", id: i.id, level: "error", text: i.failure.message });
        break;
      case "run_interrupt_result":
        out.push({ kind: "notice", id: i.id, level: "info", text: i.message });
        break;
      case "compaction":
        out.push({ kind: "notice", id: i.id, level: "info", text: "Context compacted" });
        break;
      case "checkpoint":
        out.push({ kind: "checkpoint", id: i.id, ordinal: ++checkpoints, files: i.filesTotal?.count ?? i.files.length });
        break;
      // Bookkeeping the chat doesn't show; T3's web app hides these too or shows them elsewhere.
      case "notification":
      case "run_interrupt_request":
      case "handoff":
      case "fork":
      case "thread_created":
      case "secret_request":
      case "link_request":
        break;
      default:
        i satisfies never;
    }
  }
  return out;
}

function approvalStatus(i: Extract<TurnItem, { type: "approval_request" }>, req: RuntimeRequest | undefined) {
  if (req) {
    if (req.status === "pending") return "pending";
    if (req.status === "resolved") return req.decision === "decline" || req.decision === "cancel" ? "denied" : "approved";
    return "expired";
  }
  return i.status === "pending" || i.status === "waiting" ? "pending" : i.status === "completed" ? "approved" : "expired";
}
