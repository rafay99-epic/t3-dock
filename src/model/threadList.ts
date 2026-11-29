// One project's thread rows for the panel: listed threads only (child threads live inside their
// parent, like T3), newest activity first, split into Active / Snoozed / Settled. Pure; tested.
import * as DateTime from "effect/DateTime";
import { threadPullRequestView } from "../editor/pullRequests.ts";
import type { ThreadAttention, ThreadRowView } from "../panel/protocol.ts";
import { isListedThread, runStateOf, type ShellState, type ThreadShell } from "../state/shell.ts";

const ms = (value: DateTime.DateTime | null | undefined) => (value ? DateTime.toEpochMillis(value) : 0);

/** What the thread waits on the user for, if anything. Shared with the open thread's header. */
export function attention(thread: ThreadShell): ThreadAttention | null {
  const request = thread.pendingRuntimeRequest;
  if (request === null) return null;
  // userOnly: secret and link cards, which only the user can answer.
  return request.userOnly ? "key needed" : request.kind === "user_input" ? "question" : "approval";
}

/** Running children (subagents, delegated threads) of each parent, for the row's agent count. */
function liveChildren(shell: ShellState): Map<string, number> {
  const counts = new Map<string, number>();
  for (const thread of shell.threads.values()) {
    if (isListedThread(thread, shell) || thread.activeRunId == null) continue;
    const parent = thread.lineage.parentThreadId ?? thread.delegatedFrom?.threadId;
    if (parent) counts.set(parent, (counts.get(parent) ?? 0) + 1);
  }
  return counts;
}

export function threadRows(shell: ShellState, projectId: string, nowMs: number): ThreadRowView[] {
  const children = liveChildren(shell);
  const rows: ThreadRowView[] = [];
  for (const thread of shell.threads.values()) {
    if (thread.projectId !== projectId || !isListedThread(thread, shell)) continue;
    const snoozed = thread.snoozedUntil != null && ms(thread.snoozedUntil) > nowMs;
    rows.push({
      id: thread.id,
      title: thread.title || "Untitled thread",
      state: runStateOf(thread),
      attention: attention(thread),
      updatedAt: ms(thread.latestUserMessageAt) || ms(thread.updatedAt),
      unread: thread.lastVisitedAt != null && ms(thread.latestRunCompletedAt) > ms(thread.lastVisitedAt),
      shelf: snoozed ? "snoozed" : thread.settledOverride === "settled" ? "settled" : "active",
      branch: thread.branch ?? null,
      liveAgents: children.get(thread.id) ?? 0,
      pullRequest: threadPullRequestView(thread),
    });
  }
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}
