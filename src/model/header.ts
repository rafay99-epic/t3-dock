// The open thread's header for the panel: title, model, modes, run timer, what the run waits on the user
// for, breadcrumb for child threads, and whether earlier turns exist above the loaded window. Pure.
import * as DateTime from "effect/DateTime";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts";
import type { ThreadStreamState } from "@t3tools/client-runtime/state/thread-stream";
import type { ModelRef, ThreadHeaderView } from "../panel/protocol.ts";
import type { ShellState } from "../state/shell.ts";
import { threadPullRequestView } from "../editor/pullRequests.ts";
import { selectionEffortOption } from "./models.ts";
import { attention } from "./threadList.ts";

/** A run that is doing something now; "queued" runs wait behind it and show as queued messages. */
const LIVE_RUN = new Set(["preparing", "starting", "running", "waiting"]);

/** Messages queued behind the active run, in queue order, with their text. */
function queuedMessages(projection: OrchestrationV2ThreadProjection): { id: string; text: string }[] {
  const textById = new Map(projection.messages.map((message) => [message.id, message.text] as const));
  return projection.runs
    .filter((run) => run.status === "queued")
    .sort((a, b) => (a.queuePosition ?? Number.MAX_SAFE_INTEGER) - (b.queuePosition ?? Number.MAX_SAFE_INTEGER))
    .map((run) => ({ id: run.id, text: textById.get(run.userMessageId) ?? "" }));
}

/** A model reference before the catalog names it: the slug is the label. */
export function modelRefOf(selection: { readonly instanceId: string; readonly model: string }, label?: string, provider?: string): ModelRef {
  return { instanceId: selection.instanceId, model: selection.model, label: label ?? selection.model, provider: provider ?? selection.instanceId, effort: null };
}

/** Parent chain of a child thread (oldest first), from the shell's lineage and delegation links. */
export function breadcrumb(shell: ShellState, threadId: string): { id: string; title: string }[] {
  const chain: { id: string; title: string }[] = [];
  const seen = new Set<string>([threadId]);
  let current = shell.threads.get(threadId);
  while (current) {
    const parentId = current.lineage.parentThreadId ?? current.delegatedFrom?.threadId ?? null;
    if (parentId === null || seen.has(parentId)) break;
    seen.add(parentId);
    const parent = shell.threads.get(parentId);
    chain.unshift({ id: parentId, title: parent?.title ?? current.delegatedFrom?.title ?? "Parent thread" });
    current = parent;
  }
  return chain;
}

export function threadHeader(projection: OrchestrationV2ThreadProjection, stream: ThreadStreamState, shell: ShellState): ThreadHeaderView {
  const thread = projection.thread;
  const liveRun = projection.runs.findLast((run) => LIVE_RUN.has(run.status));
  const project = shell.projects.get(thread.projectId);
  const threadShell = shell.threads.get(thread.id);
  return {
    id: thread.id,
    title: thread.title || "Untitled thread",
    projectTitle: project?.title ?? "",
    model: { ...modelRefOf(thread.modelSelection), effort: selectionEffortOption(thread.modelSelection) },
    runtimeMode: thread.runtimeMode,
    interactionMode: thread.interactionMode === "plan" ? "plan" : "default",
    running: liveRun !== undefined,
    runStartedAt: liveRun?.startedAt ? DateTime.toEpochMillis(liveRun.startedAt) : null,
    attention: threadShell ? attention(threadShell) : null,
    breadcrumb: breadcrumb(shell, thread.id),
    hasEarlier: stream.historyCursor !== null,
    pullRequest: threadPullRequestView(thread),
    queued: queuedMessages(projection),
    readOnly: thread.lineage.relationshipToParent === "subagent" && thread.creationSource === "provider",
  };
}
