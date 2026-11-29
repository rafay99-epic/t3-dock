// One thread: header, timeline and composer. Used for the main thread and for the side pane.
// Keyed by thread id where it's rendered, so expansion and overlay state start fresh per thread.
import { useEffect, useMemo, useState } from "react";
import { ArrowLeftIcon } from "lucide-react";
import type { OrchestrationV2ThreadProjection, ProviderApprovalDecision, RunAttemptId, RunId, RuntimeRequestId } from "@t3tools/contracts";
import { deriveThreadCheckpointSummaries } from "@t3tools/client-runtime/state/thread-checkpoints";
import { CommandId, RuntimeRequestId as RuntimeRequestIdSchema, ThreadId } from "@t3tools/contracts";
import { toHost } from "./host.ts";
import { BackgroundWork } from "./thread/BackgroundWork.tsx";
import { Composer } from "./composer/index.ts";
import { t3, t3Store, useT3 } from "./t3/client.ts";
import { TimelineContext, type TimelineImage, type TimelineShared } from "./timeline/context.tsx";
import { ImageOverlay } from "./thread/ImageOverlay.tsx";
import { Timeline } from "./timeline/Timeline.tsx";
import { useThreadTimeline, type TimelineExpansion } from "./timeline/useThreadTimeline.ts";

function toggled<T>(set: ReadonlySet<T>, value: T): ReadonlySet<T> {
  const next = new Set(set);
  if (!next.delete(value)) next.add(value);
  return next;
}

/** Fetches one turn's patch from T3 (getTurnDiff) and hands it to the editor's diff views. */
async function openTurnDiff(projection: OrchestrationV2ThreadProjection, runId: RunId, workspaceRoot: string | null, filePath?: string): Promise<void> {
  const turn = deriveThreadCheckpointSummaries(projection).find((summary) => summary.runId === runId)?.checkpointTurnCount;
  if (turn === undefined || turn === null || turn < 1) return;
  const result = await t3.call((rpc) =>
    rpc["orchestration.getTurnDiff"]({ threadId: ThreadId.make(projection.thread.id), fromTurnCount: turn - 1, toTurnCount: turn }),
  );
  const patch = [result.diff, ...(result.repositories ?? []).map((r) => r.diff)].filter(Boolean).join("\n");
  toHost({ type: "openDiff", title: `T3: ${projection.thread.title}`, patch, workspaceRoot, ...(filePath === undefined ? {} : { filePath }) });
}

const EMPTY_EXPANSION: TimelineExpansion = { runIds: new Set(), attemptIds: new Set(), workGroupIds: new Set() };

export function ThreadPane({ threadId, onClose, onBack }: { threadId: string; onClose?: () => void; onBack?: () => void }) {
  useEffect(() => t3.retainThread(threadId), [threadId]);
  const [expansion, setExpansion] = useState<TimelineExpansion>(EMPTY_EXPANSION);
  const [responding, setResponding] = useState<ReadonlySet<RuntimeRequestId>>(new Set());
  const [expanded, setExpanded] = useState<{ images: ReadonlyArray<TimelineImage>; index: number } | null>(null);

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
      onOpenTurnDiff: (runId: RunId, filePath?: string) => void openTurnDiff(timeline.projection, runId, shellThread?.worktreePath ?? project?.workspaceRoot ?? null, filePath),
      onImageExpand: (images, index) => setExpanded({ images, index }),
    };
  }, [timeline, threadId, shellThread?.worktreePath, project?.workspaceRoot, responding]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
      <header className="flex h-[52px] shrink-0 items-center gap-2 px-3 sm:px-5">
        {onBack ? (
          <button type="button" onClick={onBack} aria-label="Back to threads" title="Threads" className="-ms-1 rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground">
            <ArrowLeftIcon className="size-4" />
          </button>
        ) : null}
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
          <Composer threadId={threadId} timeline={timeline} />
          {expanded ? <ImageOverlay images={expanded.images} index={expanded.index} onClose={() => setExpanded(null)} /> : null}
        </TimelineContext>
      ) : (
        <div className="flex flex-1 items-center justify-center text-muted-foreground text-sm">Loading thread...</div>
      )}
    </div>
  );
}
