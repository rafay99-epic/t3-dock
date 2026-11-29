// Runs that just ended, from two shell states: feeds inline review and the "run finished" notification.
// Pure; tested in test/editor-runs.test.ts.
import type { ThreadShell } from "../state/shell.ts";

type RunThread = Pick<ThreadShell, "id" | "title" | "activeRunId" | "status"> & { readonly latestRunBackgroundWake?: boolean | undefined };

export interface EndedRun {
  readonly threadId: string;
  readonly title: string;
  readonly runId: string;
  /** The thread's status once it ended: "completed", "failed", "interrupted"... */
  readonly status: ThreadShell["status"];
  /** A background-work progress wake (a Monitor line), not a turn the user asked for. */
  readonly backgroundWake: boolean;
}

/** Threads whose active run was there before and is gone now. */
export function endedRuns(prev: ReadonlyMap<string, RunThread>, next: ReadonlyMap<string, RunThread>): EndedRun[] {
  const ended: EndedRun[] = [];
  for (const thread of next.values()) {
    const runId = prev.get(thread.id)?.activeRunId;
    if (runId == null || thread.activeRunId === runId) continue;
    ended.push({ threadId: thread.id, title: thread.title, runId, status: thread.status, backgroundWake: thread.latestRunBackgroundWake === true });
  }
  return ended;
}
