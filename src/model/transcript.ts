// T3 turn items -> our transcript rows (src/panel/protocol.ts TranscriptRow). Our own rules, written for
// a narrow sidebar; T3 web is the reference for what matters, not for how. Pure apart from reading the
// host's attachment URL cache in `transcriptRows`; tested over real thread snapshots (test/transcript*).
//
// Rules:
// - Consecutive work (commands, edits, reads, searches, tool calls, and the thinking between them) folds
//   into one `work` row with a plain-English summary. Live work is open, finished work folded, failed
//   work stays open (`defaultOpen`).
// - Consecutive subagent items become one `agents` row (cards from src/model/agents.ts).
// - When a run ends, a `turn` row ("Worked for 4m") goes above its final answer and folds the rows that
//   led there (`foldedIds`). User messages, dividers, warnings, live agents and anything waiting on the
//   user never fold.
import * as DateTime from "effect/DateTime";
import type { OrchestrationV2Run, OrchestrationV2ThreadProjection } from "@t3tools/contracts";
import type { TranscriptRow, WorkEntryView } from "../panel/protocol.ts";
import type { ShellState } from "../state/shell.ts";
import { childAgentRows, mergeByTime, subagentCards, type SubagentItem } from "./agents.ts";
import { attachmentUrls, noAttachmentUrls, type AttachmentUrls } from "./transcript/attachments.ts";
import * as Items from "./transcript/items.ts";
import { ms, span } from "./transcript/text.ts";
import { DELEGATE_TOOL, SEND_TO_USER_TOOL, groupStatus, isShownElsewhere, isWorkItem, workEntry, workSummary, type Item, type ItemOf } from "./transcript/work.ts";

export { workSummary } from "./transcript/work.ts";

type Projection = OrchestrationV2ThreadProjection;

export interface TranscriptOptions {
  /** Signed attachment URLs (defaults to none in `buildTranscript`, the host cache in `transcriptRows`). */
  readonly urls?: AttachmentUrls;
  /** The shell, so agent cards can show child thread state and agents with no visible item. */
  readonly shell?: ShellState | null;
}

/** A row plus what the folding pass needs to know about it. */
interface Built {
  readonly row: TranscriptRow;
  readonly runId: string | null;
  /** May fold into its turn's "Worked for" line. */
  readonly foldable: boolean;
}

const LIVE_RUN: ReadonlySet<OrchestrationV2Run["status"]> = new Set(["preparing", "queued", "starting", "running", "waiting"]);
const ENDED_RUN: ReadonlySet<OrchestrationV2Run["status"]> = new Set(["completed", "interrupted", "failed", "cancelled"]);

const itemAt = (item: Item) => DateTime.toEpochMillis(item.startedAt ?? item.updatedAt);

/** The host's rows for a thread: `buildTranscript` with the attachment URLs signed so far. */
export function transcriptRows(projection: Projection, options: TranscriptOptions = {}): TranscriptRow[] {
  return buildTranscript(projection, { urls: attachmentUrls, ...options });
}

/** Rows for a thread's visible turn items, in order. */
export function buildTranscript(projection: Projection, options: TranscriptOptions = {}): TranscriptRow[] {
  const runs = new Map(projection.runs.map((run) => [run.id as string, run]));
  const isLive = (runId: string | null) => {
    if (runId === null) return true;
    const run = runs.get(runId);
    return run === undefined || LIVE_RUN.has(run.status);
  };
  const ctx = Items.itemContext(projection, options.urls ?? noAttachmentUrls);
  const editStats = checkpointEditStats(projection);
  const delegatingRuns = new Set(
    projection.visibleTurnItems.flatMap(({ item }) => (item.type === "subagent" && item.origin === "app_owned" && item.runId !== null ? [item.runId as string] : [])),
  );
  const hidden = (item: Item) =>
    item.type === "checkpoint" ||
    isShownElsewhere(item) ||
    (item.type === "dynamic_tool" && item.toolName === DELEGATE_TOOL && item.runId !== null && delegatingRuns.has(item.runId) && item.status !== "failed");

  const built: Built[] = [];
  const push = (row: TranscriptRow, runId: string | null, foldable: boolean) => built.push({ row, runId, foldable });
  let work: Item[] = [];
  let agents: SubagentItem[] = [];

  const flushWork = () => {
    if (work.length === 0) return;
    const group = work;
    work = [];
    const first = group[0];
    if (!first) return;
    const runId = first.runId;
    const live = isLive(runId);
    const entries = group.flatMap((item) => workEntry(item, live) ?? []).map((entry) => withEditStats(entry, runId, group, editStats));
    if (!entries.some((e) => e.kind !== "thought")) {
      // Thinking alone: one reasoning row ("Thought for 12s").
      const thoughts = group.filter((i): i is ItemOf<"reasoning"> => i.type === "reasoning");
      const durations = thoughts.map((t) => span(t.startedAt, t.completedAt));
      const streaming = live && thoughts.some((t) => t.streaming || t.status === "running");
      push(
        {
          kind: "reasoning",
          id: first.id,
          at: itemAt(first),
          text: thoughts.map((t) => t.text.trim()).filter(Boolean).join("\n\n"),
          durationMs: durations.every((d) => d === null) ? null : durations.reduce<number>((sum, d) => sum + (d ?? 0), 0),
          streaming,
        },
        runId,
        true,
      );
      return;
    }
    const status = groupStatus(entries);
    const last = group.at(-1) ?? first;
    push(
      {
        kind: "work",
        id: first.id,
        at: itemAt(first),
        summary: workSummary(entries),
        status,
        entries,
        durationMs: span(first.startedAt, last.completedAt),
        defaultOpen: status !== "done",
      },
      runId,
      true,
    );
  };

  const flushAgents = () => {
    if (agents.length === 0) return;
    const group = agents;
    agents = [];
    const first = group[0];
    if (!first) return;
    const cards = subagentCards(group, projection, options.shell ?? undefined);
    const settled = cards.every((c) => c.status === "done" || c.status === "failed" || c.status === "stopped");
    push({ kind: "agents", id: first.id, at: itemAt(first), cards }, first.runId, settled);
  };

  const flush = () => {
    flushWork();
    flushAgents();
  };

  for (const { item } of projection.visibleTurnItems) {
    if (hidden(item)) continue;
    const runId = item.runId;
    if (isWorkItem(item) && !(item.type === "dynamic_tool" && item.toolName === SEND_TO_USER_TOOL)) {
      flushAgents();
      if (work[0] && work[0].runId !== runId) flushWork();
      work.push(item);
      continue;
    }
    if (item.type === "subagent") {
      flushWork();
      if (agents[0] && agents[0].runId !== runId) flushAgents();
      agents.push(item);
      continue;
    }
    flush();
    const at = itemAt(item);
    const live = isLive(runId);
    const type: string = item.type;
    switch (item.type) {
      case "user_message": {
        const divider = Items.modelSwitchRow(item, at);
        if (divider) push(divider, runId, false);
        push(Items.userRow(item, at, ctx), runId, false);
        break;
      }
      case "assistant_message":
        push(Items.assistantRow(item, at, live, ctx), runId, true);
        break;
      case "dynamic_tool": {
        // send_to_user: the agent showed the user a message mid-run.
        const message = typeof item.input === "object" && item.input !== null && "message" in item.input ? item.input.message : null;
        push({ kind: "assistant", id: item.id, at, markdown: typeof message === "string" ? message : "", streaming: false }, runId, true);
        break;
      }
      case "approval_request": {
        const row = Items.approvalRow(item, at, ctx);
        push(row, runId, row.status !== "pending");
        break;
      }
      case "user_input_request": {
        const row = Items.questionRow(item, at, ctx);
        push(row, runId, row.status !== "pending");
        break;
      }
      case "secret_request": {
        const row = Items.secretRow(item, at);
        push(row, runId, row.status !== "pending");
        break;
      }
      case "proposed_plan":
        push(Items.proposedPlanRow(item, at, live, ctx), runId, false);
        break;
      case "todo_list":
        push(Items.todoRow(item, at, ctx), runId, true);
        break;
      case "compaction":
        push(Items.compactionRow(item, at), runId, false);
        break;
      case "handoff":
        push(Items.handoffRow(item, at), runId, false);
        break;
      case "fork":
        push(Items.forkRow(item, at), runId, false);
        break;
      case "thread_created":
        push(Items.threadCreatedRow(item, at), runId, false);
        break;
      case "run_interrupt_request":
      case "run_interrupt_result":
        push(Items.interruptRow(item, at), runId, false);
        break;
      case "system_notice": {
        const row = Items.systemNoticeRow(item, at);
        push(row, runId, row.tone === "info");
        break;
      }
      case "error":
        push(Items.errorRow(item, at), runId, false);
        break;
      case "notification": {
        const row = Items.notificationRow(item, at);
        push(row, runId, row.tone === "info");
        break;
      }
      case "link_request":
        push(Items.linkRequestRow(item, at), runId, false);
        break;
      default:
        push({ kind: "unknown", id: item.id, at, itemType: type }, runId, false);
    }
  }
  flush();

  const rows = foldTurns(built, projection, runs);
  const extra = childAgentRows(projection, options.shell ?? null, projection.thread.id);
  return extra.length > 0 ? mergeByTime(rows, extra) : rows;
}

/** Per run: repository-relative path -> line counts, from the run's checkpoint. */
type EditStats = ReadonlyMap<string, ReadonlyMap<string, { readonly additions: number; readonly deletions: number }>>;

function checkpointEditStats(projection: Projection): EditStats {
  const stats = new Map<string, Map<string, { additions: number; deletions: number }>>();
  for (const checkpoint of projection.checkpoints) {
    if (checkpoint.runId === null || checkpoint.files.length === 0) continue;
    stats.set(checkpoint.runId, new Map(checkpoint.files.map((f) => [f.path, { additions: f.additions, deletions: f.deletions }])));
  }
  return stats;
}

/**
 * Line counts for an edit T3 sent without them: the run's checkpoint counts for that file, used only
 * when the run edits the file once (otherwise every edit would show the run's total).
 */
function withEditStats(entry: WorkEntryView, runId: string | null, group: readonly Item[], stats: EditStats): WorkEntryView {
  if (entry.kind !== "edit" || entry.additions + entry.deletions > 0 || runId === null) return entry;
  const files = stats.get(runId);
  if (!files) return entry;
  const name = entry.path.replaceAll("\\", "/");
  const match = [...files].find(([path]) => name === path || name.endsWith(`/${path}`));
  if (!match) return entry;
  const edits = group.filter((i) => i.type === "file_change" && i.fileName === entry.path).length;
  return edits === 1 ? { ...entry, additions: match[1].additions, deletions: match[1].deletions } : entry;
}

/**
 * Files changed: the distinct files the rows' edits touched, and for a run's final answer at least its
 * checkpoint's count. Only the final answer offers the run's diff (it needs a ready checkpoint).
 */
function filesChanged(projection: Projection, run: OrchestrationV2Run, rows: readonly Built[], final: boolean): { count: number; diffable: boolean } {
  const edited = new Set<string>();
  for (const { row } of rows) if (row.kind === "work") for (const e of row.entries) if (e.kind === "edit" && e.status !== "failed") edited.add(e.path);
  if (!final) return { count: edited.size, diffable: false };
  const checkpoint = projection.checkpoints.find((c) => c.runId === run.id && c.appRunOrdinal !== null);
  const fromCheckpoint = checkpoint ? (checkpoint.filesTotal?.count ?? checkpoint.files.length) : 0;
  const count = Math.max(fromCheckpoint, edited.size);
  return { count, diffable: checkpoint?.status === "ready" && count > 0 };
}

/** A run's rows split at user messages: a steer mid-run starts a new answer, so it gets its own fold. */
function segments(rows: readonly Built[]): Built[][] {
  const parts: Built[][] = [[]];
  for (const entry of rows) {
    if (entry.row.kind === "user" && (parts.at(-1)?.length ?? 0) > 0) parts.push([]);
    if (entry.row.kind !== "user") parts.at(-1)?.push(entry);
  }
  return parts.filter((p) => p.length > 0);
}

/**
 * Inserts a `turn` row for every ended run, just above its final answer (or after its last row), and
 * lists the rows it folds. A run steered mid-way gets one per answer; only the last carries the run's
 * duration and diff. Answers with nothing to fold, no file changes and a clean end get no row.
 */
function foldTurns(built: readonly Built[], projection: Projection, runs: ReadonlyMap<string, OrchestrationV2Run>): TranscriptRow[] {
  const byRun = new Map<string, Built[]>();
  for (const entry of built) {
    if (entry.runId === null) continue;
    const list = byRun.get(entry.runId);
    if (list) list.push(entry);
    else byRun.set(entry.runId, [entry]);
  }
  /** Row id -> the turn row to insert before it ("before") or after it ("after"). */
  const before = new Map<string, TranscriptRow>();
  const after = new Map<string, TranscriptRow>();
  for (const [runId, runRows] of byRun) {
    const run = runs.get(runId);
    if (!run || !ENDED_RUN.has(run.status)) continue;
    const parts = segments(runRows);
    parts.forEach((rows, index) => {
      const final = index === parts.length - 1;
      const answerIndex = rows.findLastIndex((r) => r.row.kind === "assistant");
      const answer = answerIndex === -1 ? undefined : rows[answerIndex];
      const leading = answer ? rows.slice(0, answerIndex) : rows;
      const foldedIds = leading.filter((r) => r.foldable).map((r) => r.row.id);
      const failed = final && run.status === "failed";
      const interrupted = final && (run.status === "interrupted" || run.status === "cancelled");
      const files = filesChanged(projection, run, rows, final);
      if (foldedIds.length === 0 && files.count === 0 && !failed && !interrupted) return;
      const first = rows[0];
      const last = rows.at(-1);
      const nextStart = parts[index + 1]?.[0]?.row.at ?? null;
      const turn: TranscriptRow = {
        kind: "turn",
        id: final ? `turn:${runId}` : `turn:${runId}:${index}`,
        at: answer?.row.at ?? ms(run.completedAt) ?? last?.row.at ?? 0,
        runId,
        durationMs: final
          ? span(run.workStartedAt ?? run.startedAt, run.completedAt)
          : first && nextStart !== null && nextStart >= first.row.at
            ? nextStart - first.row.at
            : null,
        filesChanged: files.count,
        interrupted,
        failed,
        diffable: files.diffable,
        foldedIds,
      };
      if (answer) before.set(answer.row.id, turn);
      else if (last) after.set(last.row.id, turn);
    });
  }
  const rows: TranscriptRow[] = [];
  for (const { row } of built) {
    const ahead = before.get(row.id);
    if (ahead) rows.push(ahead);
    rows.push(row);
    const behind = after.get(row.id);
    if (behind) rows.push(behind);
  }
  return rows;
}
