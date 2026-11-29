// Agent cards (AgentCardView) for the transcript: provider subagents and delegated threads (the council's
// reviewers, "hand off to another model"). A card merges whatever sources exist for one agent: the
// subagent turn item, its record in `projection.subagents`, and its child thread in the shell. Pure;
// tested in test/agents.test.ts.
//
// How the transcript builder uses this:
// - a run of consecutive `subagent` turn items -> one `agents` row with `subagentCards(items, ...)`;
// - `childAgentRows(projection, shell)` -> extra `agents` rows for children with no visible item
//   (delegated threads, records whose item is hidden), merged in by time with `mergeByTime`.
import * as DateTime from "effect/DateTime";
import type { ModelSelection, OrchestrationV2Subagent, OrchestrationV2ThreadProjection, OrchestrationV2TurnItem } from "@t3tools/contracts";
import type { AgentCardView, FamilyMemberView, ModelRef, TranscriptRow } from "../panel/protocol.ts";
import type { ShellState, ThreadShell } from "../state/shell.ts";
import { runStateOf } from "../state/shell.ts";

export type SubagentItem = Extract<OrchestrationV2TurnItem, { type: "subagent" }>;
export type AgentsRow = Extract<TranscriptRow, { kind: "agents" }>;
type Projection = Pick<OrchestrationV2ThreadProjection, "subagents" | "runs" | "visibleTurnItems">;
type Status = AgentCardView["status"];

const ms = (value: DateTime.DateTime | null | undefined) => (value ? DateTime.toEpochMillis(value) : null);

const STATUS: Record<OrchestrationV2Subagent["status"], Status> = {
  idle: "done",
  pending: "queued",
  running: "running",
  waiting: "waiting",
  completed: "done",
  failed: "failed",
  cancelled: "stopped",
  interrupted: "stopped",
};

const isProviderNative = (t: ThreadShell) => t.creationSource === "provider" && t.lineage.relationshipToParent === "subagent";

/**
 * A thread's state as a card status. Provider-native subagent threads have no runs of their own (their
 * shell stays idle), so their real status lives in the parent's subagent record; alone they read done.
 */
export function threadStatus(child: ThreadShell): Status {
  const state = runStateOf(child);
  if (state === "needs-input") return "waiting";
  if (child.status === "queued" || child.status === "preparing" || child.status === "starting") return "queued";
  if (state === "running") return "running";
  if (state === "failed" || child.status === "failed") return "failed";
  if (child.status === "interrupted" || child.status === "cancelled") return "stopped";
  return child.latestRunId === null && !isProviderNative(child) ? "queued" : "done";
}

/** Effort (Claude) or variant (OpenCode) from a selection's options. */
function effortOf(selection: ModelSelection): string | null {
  const option = selection.options?.find((o) => o.id === "effort" || o.id === "variant");
  return typeof option?.value === "string" ? option.value : null;
}

/** The slug is the label until the panel names it from the model catalog. */
function modelRef(selection: ModelSelection, driver: string): ModelRef {
  return { instanceId: selection.instanceId, model: selection.model, label: selection.model, provider: driver, effort: effortOf(selection) };
}

const firstLine = (text: string) => text.trim().split("\n", 1)[0]?.slice(0, 120) ?? "";

const REVIEW_TITLE = /\b(review|reviewer|council|audit|findings|edge cases)\b/i;
const NUMBERED = /^\d{1,2}[.)]\s+\S/;
const SEVERITY_BULLET = /^[-*]\s+\**\s*(critical|high|medium|low|p[0-3])\b/i;
const NO_FINDINGS = /\b(no (findings|issues|problems)( found)?|nothing to (fix|flag)|lgtm)\b/i;

/**
 * Findings in a reviewer's result: top-level numbered items, else severity bullets. Only for cards
 * that read as reviews (the council's reviewers), and null when the text gives no count.
 */
export function findingsCount(title: string, result: string | null): number | null {
  if (result === null || !REVIEW_TITLE.test(title)) return null;
  const lines = result.split("\n");
  const numbered = lines.filter((line) => NUMBERED.test(line)).length;
  if (numbered > 0) return numbered;
  const bullets = lines.filter((line) => SEVERITY_BULLET.test(line)).length;
  if (bullets > 0) return bullets;
  return NO_FINDINGS.test(result) ? 0 : null;
}

export interface AgentSources {
  readonly item?: SubagentItem | undefined;
  readonly subagent?: OrchestrationV2Subagent | undefined;
  readonly child?: ThreadShell | undefined;
}

/** One card from whichever sources exist. The record is freshest, then the item, then the child thread. */
export function agentCard({ item, subagent, child }: AgentSources): AgentCardView {
  const origin = subagent?.origin ?? item?.origin;
  const delegated = origin === "app_owned" || (origin === undefined && !(child && isProviderNative(child)));
  const driver = subagent?.driver ?? item?.driver ?? child?.providerInstanceId ?? "";
  const selection: ModelSelection | null =
    subagent?.modelSelection ??
    (subagent?.model ? { instanceId: subagent.providerInstanceId, model: subagent.model } : null) ??
    child?.modelSelection ??
    null;
  const prompt = subagent?.prompt || item?.prompt || "";
  const title = subagent?.title ?? item?.title ?? child?.title ?? (firstLine(prompt) || "Agent");
  const status: Status = subagent ? STATUS[subagent.status] : item ? STATUS[item.status] : child ? threadStatus(child) : "queued";
  const finished = status === "done" || status === "failed" || status === "stopped";
  const childResult = child?.latestVisibleMessage?.role === "assistant" ? child.latestVisibleMessage.text : null;
  const result = subagent?.result ?? item?.result ?? childResult;
  const progress = subagent?.progress ?? item?.progress ?? null;
  const line = finished ? (result ? firstLine(result) : child?.lastError ?? null) : progress || null;
  const startedAt = ms(subagent?.startedAt) ?? ms(item?.startedAt) ?? ms(child?.latestRunStartedAt) ?? ms(child?.createdAt);
  const completedAt = finished ? (ms(subagent?.completedAt) ?? ms(item?.completedAt) ?? ms(child?.latestRunCompletedAt)) : null;
  const findings = finished && status === "done" ? findingsCount(title, result) : null;
  const card: AgentCardView = {
    id: subagent?.id ?? item?.subagentId ?? child?.id ?? "",
    kind: delegated ? "delegated" : "subagent",
    title,
    model: selection ? modelRef(selection, driver) : null,
    agentType: subagent?.workflow?.name ?? null,
    status,
    line,
    startedAt,
    completedAt,
    childThreadId: subagent?.childThreadId ?? item?.childThreadId ?? child?.id ?? null,
    // subagent.stop needs a record with a run; a bare child thread is stopped from inside it.
    canStop: !finished && subagent !== undefined && subagent.runId !== null,
  };
  return findings === null ? card : { ...card, findings };
}

/** Direct agent children of a thread in the shell: subagent lineage or delegated from it. Forks and side chats are not agents. */
export function agentChildren(shell: ShellState, threadId: string): ThreadShell[] {
  const children: ThreadShell[] = [];
  for (const thread of shell.threads.values()) {
    const parent = thread.lineage.parentThreadId ?? thread.delegatedFrom?.threadId ?? null;
    if (parent !== threadId || thread.id === threadId) continue;
    if (thread.lineage.relationshipToParent === "subagent" || thread.delegatedFrom != null) children.push(thread);
  }
  return children;
}

/** Cards for one run of subagent turn items (one turn), in order, enriched from the records and the shell. */
export function subagentCards(items: readonly SubagentItem[], projection: Pick<Projection, "subagents">, shell?: ShellState): AgentCardView[] {
  const records = new Map<string, OrchestrationV2Subagent>(projection.subagents.map((s) => [s.id, s]));
  return items.map((item) => {
    const subagent = records.get(item.subagentId);
    const childId = subagent?.childThreadId ?? item.childThreadId;
    return agentCard({ item, subagent, child: childId ? shell?.threads.get(childId) : undefined });
  });
}

/** The run that was going when `at` happened, for grouping children by turn. */
function runAt(runs: Projection["runs"], at: number): string | null {
  let found: string | null = null;
  for (const run of runs) {
    const start = ms(run.requestedAt);
    if (start !== null && start <= at) found = run.id;
  }
  return found;
}

/**
 * Rows for agents the visible turn items don't show: subagent records whose item isn't visible, and
 * child threads with no record at all (delegated threads, MCP launches). One row per parent run,
 * placed at its first agent. Agents from runs before the loaded window are left for "Load earlier".
 */
export function childAgentRows(projection: Projection, shell: ShellState | null, threadId: string): AgentsRow[] {
  const visible = new Set<string>();
  const visibleRuns = new Set<string>();
  let windowStart = Number.POSITIVE_INFINITY;
  for (const { item } of projection.visibleTurnItems) {
    if (item.type === "subagent") visible.add(item.subagentId);
    if (item.runId) visibleRuns.add(item.runId);
    windowStart = Math.min(windowStart, ms(item.startedAt ?? item.updatedAt) ?? windowStart);
  }
  const covered = new Set<string>();
  const extra: { at: number; runId: string | null; card: AgentCardView }[] = [];
  for (const subagent of projection.subagents) {
    if (subagent.childThreadId) covered.add(subagent.childThreadId);
    if (visible.has(subagent.id)) continue;
    const at = ms(subagent.startedAt) ?? DateTime.toEpochMillis(subagent.updatedAt);
    const child = subagent.childThreadId ? shell?.threads.get(subagent.childThreadId) : undefined;
    extra.push({ at, runId: subagent.runId, card: agentCard({ subagent, child }) });
  }
  for (const child of shell ? agentChildren(shell, threadId) : []) {
    if (covered.has(child.id)) continue;
    const at = DateTime.toEpochMillis(child.createdAt);
    extra.push({ at, runId: runAt(projection.runs, at), card: agentCard({ child }) });
  }

  const groups = new Map<string, { at: number; cards: AgentCardView[] }>();
  for (const { at, runId, card } of extra.sort((a, b) => a.at - b.at)) {
    // The window can start mid-run: a run with visible items keeps all its agents.
    if (at < windowStart && !(runId !== null && visibleRuns.has(runId))) continue;
    const key = runId ?? `at:${at}`;
    const group = groups.get(key);
    if (group) group.cards.push(card);
    else groups.set(key, { at, cards: [card] });
  }
  return [...groups].map(([key, group]) => ({ kind: "agents", id: `agents:${key}`, at: group.at, cards: group.cards }));
}

/** Inserts extra rows into time-ordered rows: each before the first row that starts after it. */
export function mergeByTime<R extends { readonly at: number }>(rows: readonly R[], extra: readonly R[]): R[] {
  const pending = [...extra].sort((a, b) => b.at - a.at);
  const merged: R[] = [];
  for (const row of rows) {
    while ((pending.at(-1)?.at ?? Number.POSITIVE_INFINITY) < row.at) {
      const next = pending.pop();
      if (next) merged.push(next);
    }
    merged.push(row);
  }
  return merged.concat(pending.reverse());
}

/** A family member's role, from its lineage and how it was created. */
function roleOf(thread: ThreadShell, rootId: string): FamilyMemberView["role"] {
  if (thread.id === rootId) return "orchestrator";
  if (thread.lineage.sideChat === true) return "sideChat";
  if (thread.lineage.relationshipToParent === "fork") return "fork";
  return isProviderNative(thread) ? "subagent" : "delegated";
}

/**
 * The family (orchestration.getThreadFamily) as a tree in display order: the root first, then each
 * thread's children by creation time, depth-first. Threads whose parent isn't in the family hang
 * off the root. `records` (parents' `projection.subagents`) give provider-native subagents their status.
 */
export function familyMembers(threads: readonly ThreadShell[], currentId: string, records: readonly OrchestrationV2Subagent[] = []): FamilyMemberView[] {
  if (threads.length === 0) return [];
  const byChild = new Map<string, OrchestrationV2Subagent>();
  for (const record of records) if (record.childThreadId) byChild.set(record.childThreadId, record);
  const ids = new Set<string>(threads.map((t) => t.id));
  const rootId = threads[0]?.lineage.rootThreadId ?? threads[0]?.id ?? "";
  const root = threads.find((t) => t.id === rootId);
  const parentOf = (t: ThreadShell): string | null => {
    if (t.id === rootId) return null;
    const parent = t.lineage.parentThreadId ?? t.delegatedFrom?.threadId ?? null;
    return parent !== null && ids.has(parent) ? parent : root ? rootId : null;
  };
  const children = new Map<string | null, ThreadShell[]>();
  for (const thread of threads) {
    const parent = parentOf(thread);
    children.set(parent, [...(children.get(parent) ?? []), thread]);
  }
  const members: FamilyMemberView[] = [];
  const seen = new Set<string>();
  const visit = (parent: string | null, depth: number) => {
    const kids = (children.get(parent) ?? []).sort((a, b) => DateTime.toEpochMillis(a.createdAt) - DateTime.toEpochMillis(b.createdAt));
    for (const thread of kids) {
      if (seen.has(thread.id)) continue;
      seen.add(thread.id);
      const record = byChild.get(thread.id);
      const status = record ? STATUS[record.status] : threadStatus(thread);
      const finished = status === "done" || status === "failed" || status === "stopped";
      members.push({
        id: thread.id,
        title: thread.title || "Untitled thread",
        role: roleOf(thread, rootId),
        depth,
        status,
        model: modelRef(thread.modelSelection, thread.providerInstanceId),
        startedAt: ms(record?.startedAt) ?? ms(thread.latestRunStartedAt) ?? ms(thread.createdAt),
        completedAt: finished ? (ms(record?.completedAt) ?? ms(thread.latestRunCompletedAt)) : null,
        current: thread.id === currentId,
      });
      visit(thread.id, depth + 1);
    }
  };
  visit(null, 0);
  return members;
}
