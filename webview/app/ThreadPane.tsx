// One thread: header, timeline and composer. Used for the main thread and for the side pane.
import { useEffect, useMemo, useState } from "react";
import type { ProviderApprovalDecision, RunAttemptId, RunId, RuntimeRequestId } from "@t3tools/contracts";
import { CommandId, RuntimeRequestId as RuntimeRequestIdSchema, ThreadId } from "@t3tools/contracts";
import { toHost } from "./host.ts";
import { BackgroundWork } from "./thread/BackgroundWork.tsx";
import { t3, t3Store, useT3 } from "./t3/client.ts";
import { TimelineContext, type TimelineShared } from "./timeline/context.tsx";
import { Timeline } from "./timeline/Timeline.tsx";
import { useThreadTimeline, type TimelineExpansion } from "./timeline/useThreadTimeline.ts";

function toggled<T>(set: ReadonlySet<T>, value: T): ReadonlySet<T> {
  const next = new Set(set);
  if (!next.delete(value)) next.add(value);
  return next;
}

const EMPTY_EXPANSION: TimelineExpansion = { runIds: new Set(), attemptIds: new Set(), workGroupIds: new Set() };

export function ThreadPane({ threadId, onClose }: { threadId: string; onClose?: () => void }) {
  useEffect(() => t3.retainThread(threadId), [threadId]);
  const [expansion, setExpansion] = useState<TimelineExpansion>(EMPTY_EXPANSION);
  const [responding, setResponding] = useState<ReadonlySet<RuntimeRequestId>>(new Set());
  useEffect(() => setExpansion(EMPTY_EXPANSION), [threadId]);

  const shellThread = useT3((s) => s.shell.threads.get(threadId));
  const project = useT3((s) => (shellThread ? s.shell.projects.get(shellThread.projectId) : undefined));
  const timeline = useThreadTimeline(threadId, expansion);

  const shared = useMemo<TimelineShared | null>(() => {
    if (!timeline) return null;
    return {
      threadId,
      workspaceRoot: shellThread?.worktreePath ?? project?.workspaceRoot ?? undefined,
      isWorking: timeline.isWorking,
      activeTurnStartedAt: timeline.activeTurnStartedAt,
      pendingApprovals: timeline.pendingApprovals,
      respondingRequestIds: responding,
      onRespondToApproval: async (requestId: RuntimeRequestId, decision: ProviderApprovalDecision) => {
        setResponding((s) => new Set(s).add(requestId));
        try {
          await t3.call((rpc) =>
            rpc["orchestration.dispatchCommand"]({
              type: "runtime-request.respond",
              commandId: CommandId.make(crypto.randomUUID()),
              threadId: ThreadId.make(threadId),
              requestId: RuntimeRequestIdSchema.make(requestId),
              decision,
            }),
          );
        } finally {
          setResponding((s) => {
            const next = new Set(s);
            next.delete(requestId);
            return next;
          });
        }
      },
      onToggleWorkGroup: (groupId: string) => setExpansion((e) => ({ ...e, workGroupIds: toggled(e.workGroupIds, groupId) })),
      onToggleTurnFold: (runId: RunId) => setExpansion((e) => ({ ...e, runIds: toggled(e.runIds, runId) })),
      onToggleAttemptFold: (attemptId: RunAttemptId) => setExpansion((e) => ({ ...e, attemptIds: toggled(e.attemptIds, attemptId) })),
      onOpenThread: (childId: string) => t3Store.setState({ sideThreadId: childId }),
      onOpenFile: (path: string, line?: number) => toHost({ type: "openFile", path, ...(line === undefined ? {} : { line }) }),
      onImageExpand: () => {},
      attachmentUrl: () => undefined,
    };
  }, [timeline, threadId, shellThread?.worktreePath, project?.workspaceRoot, responding]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
      <header className="flex h-[52px] shrink-0 items-center gap-2 px-3 sm:px-5">
        <ol className="flex min-w-0 flex-1 items-center gap-2 font-medium text-sm">
          {project ? <li className="shrink-0 text-muted-foreground">{project.title}</li> : null}
          {project ? <li className="text-icon-muted">/</li> : null}
          <li className="min-w-0 truncate text-foreground">{shellThread?.title ?? "Thread"}</li>
        </ol>
        {onClose ? (
          <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-muted-foreground text-xs hover:bg-accent">
            Close
          </button>
        ) : null}
      </header>
      {shared && timeline ? (
        <TimelineContext value={shared}>
          <Timeline rows={timeline.rows} hasEarlier={timeline.historyCursor !== null} onLoadEarlier={() => t3.loadOlder(threadId)} />
          <BackgroundWork projection={timeline.projection} onOpenThread={shared.onOpenThread} onStop={() => t3.stopThread(threadId)} />
        </TimelineContext>
      ) : (
        <div className="flex flex-1 items-center justify-center text-muted-foreground text-sm">Loading thread...</div>
      )}
    </div>
  );
}
