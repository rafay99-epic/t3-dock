import type { ThreadShell } from "../state/shell.ts";

type RunThread = Pick<ThreadShell, "id" | "title" | "activeRunId" | "status"> & { readonly latestRunBackgroundWake?: boolean | undefined };

export interface EndedRun {
  readonly threadId: string;
  readonly title: string;
  readonly runId: string;
  readonly status: ThreadShell["status"];
  readonly backgroundWake: boolean;
}

export function endedRuns(prev: ReadonlyMap<string, RunThread>, next: ReadonlyMap<string, RunThread>): EndedRun[] {
  const ended: EndedRun[] = [];
  for (const thread of next.values()) {
    const runId = prev.get(thread.id)?.activeRunId;
    if (runId == null || thread.activeRunId === runId) continue;
    ended.push({ threadId: thread.id, title: thread.title, runId, status: thread.status, backgroundWake: thread.latestRunBackgroundWake === true });
  }
  return ended;
}
