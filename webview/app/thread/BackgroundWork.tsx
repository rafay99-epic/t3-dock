// The "Running · pnpm dev" line above the composer: work a thread left running in the background
// (dev servers, monitors, background subagents). Ports T3 web's backgroundWorkNowItem
// (components/chat/ThreadActivityBanners.tsx), ThreadNowLine (ThreadNow.tsx), BackgroundWorkDetails,
// and deriveThreadPendingBackgroundTasks (components/ChatView.logic.ts).
import { useEffect, useState } from "react";
import { CircleDashedIcon, TerminalIcon } from "lucide-react";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts";
import { presentPendingBackgroundWork } from "@t3tools/client-runtime/state/thread-execution";
import { derivePendingBackgroundWork } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import { latestUnheldRun, usageLimitRunPresentedAsLatest } from "@t3tools/shared/orchestrationV2ThreadError";
import * as DateTime from "effect/DateTime";
import { cn } from "../lib/cn.ts";

const LIVE_RUN_STATUSES = new Set(["queued", "preparing", "starting", "running"]);

/** ChatView.logic deriveThreadPendingBackgroundTasks: background tasks outside any live run. */
export function deriveThreadPendingBackgroundTasks(projection: OrchestrationV2ThreadProjection) {
  const sessionError =
    projection.providerSessions.findLast((session) => session.providerInstanceId === projection.thread.providerInstanceId)?.lastError ?? null;
  const liveRunIds = new Set(projection.runs.filter((run) => LIVE_RUN_STATUSES.has(run.status)).map((run) => run.id));
  const foregroundTaskIds = new Set<string>();
  for (const item of projection.turnItems) {
    if (item.runId === null || !liveRunIds.has(item.runId)) continue;
    if (item.nativeItemRef?.nativeId) foregroundTaskIds.add(item.nativeItemRef.nativeId);
  }
  const latestRun =
    usageLimitRunPresentedAsLatest(projection.runs, projection.turnItems, sessionError) ??
    latestUnheldRun(projection.runs.filter((run) => !liveRunIds.has(run.id)));
  return derivePendingBackgroundWork({
    latestRun,
    providerThreads: projection.providerThreads.map((thread) => ({
      ...thread,
      pendingBackgroundTasks: thread.pendingBackgroundTasks?.filter((task) => !foregroundTaskIds.has(task.taskId)),
    })),
    turnItems: projection.turnItems.filter((item) => item.runId === null || !liveRunIds.has(item.runId)),
    activeProviderThreadId: projection.thread.activeProviderThreadId,
    hasActiveRun: false,
    runs: projection.runs,
    pullRequests: projection.thread.pullRequests,
  });
}

/** "12s", "3m 05s", "1h 02m", like T3's formatDuration for running work. */
function formatRunning(ms: number): string {
  const total = Math.max(1, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

/** ThreadNow's line: matches ThreadStatusLine so every line at the end of the timeline reads as one family. */
const lineClassName =
  "mx-auto flex w-full min-w-0 max-w-(--chat-content-max-width) items-baseline gap-1.5 px-1 pb-2 text-xs text-muted-foreground [&_svg]:size-3.5 [&_svg]:shrink-0";

export function BackgroundWork({
  projection,
  onOpenThread,
  onStop,
}: {
  projection: OrchestrationV2ThreadProjection;
  onOpenThread: (threadId: string) => void;
  onStop: () => Promise<void>;
}) {
  const tasks = deriveThreadPendingBackgroundTasks(projection);
  const presentation = presentPendingBackgroundWork(tasks);
  const [details, setDetails] = useState(false);
  const [stopping, setStopping] = useState(false);
  const rows = (presentation?.items ?? []).map((task) => {
    const itemKey = tasks.find((pending) => pending.taskId === task.taskId)?.nativeItemId ?? task.taskId;
    const item = projection.turnItems.findLast((candidate) => (candidate.nativeItemRef?.nativeId || candidate.id) === itemKey);
    const subagent = item?.type === "subagent" ? item : undefined;
    return {
      task,
      activity: subagent?.progress?.replace(/\s+/gu, " ").trim() || null,
      startedAtMs: item?.startedAt ? DateTime.toEpochMillis(item.startedAt) : null,
      isCommand: task.kind !== "subagent",
    };
  });
  const [only] = rows.length === 1 ? rows : [];
  const startedAtMs = only?.startedAtMs ?? null;
  const now = useNow(presentation !== null && startedAtMs !== null);
  if (presentation === null) return null;

  return (
    <div className="relative px-3 sm:px-12">
      <div className={lineClassName}>
        <span aria-hidden className="flex size-3.5 shrink-0 self-center items-center justify-center">
          {rows.every((row) => row.isCommand) ? <TerminalIcon /> : <CircleDashedIcon />}
        </span>
        <span className="min-w-0 truncate">
          <span className={cn(only?.isCommand && "font-mono")}>{presentation.title}</span>
          {only?.activity ? <span className="ms-0.5 text-muted-foreground/60"> {only.activity}</span> : null}
        </span>
        <span className="ms-1.5 flex shrink-0 items-baseline gap-2.5">
          {startedAtMs === null ? null : <span className="tabular-nums">{formatRunning(now - startedAtMs)}</span>}
          <button type="button" className="font-medium hover:underline" onClick={() => setDetails((v) => !v)}>
            Details
          </button>
          <button
            type="button"
            disabled={stopping}
            className="font-medium hover:underline disabled:opacity-60"
            onClick={() => {
              setStopping(true);
              void onStop().finally(() => setStopping(false));
            }}
          >
            {stopping ? "Stopping..." : "Stop"}
          </button>
        </span>
      </div>
      {details ? (
        <div className="mx-auto mb-2 w-full max-w-(--chat-content-max-width) rounded-lg border border-border bg-popover p-1.5 text-xs shadow-lg">
          <div className="px-2 py-1.5 font-medium text-muted-foreground">Background work</div>
          {rows.map((row) => (
            <button
              key={row.task.taskId}
              type="button"
              disabled={row.task.childThreadId === undefined}
              onClick={() => row.task.childThreadId && onOpenThread(row.task.childThreadId)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left enabled:hover:bg-accent"
            >
              {row.isCommand ? <TerminalIcon className="size-3.5 shrink-0" /> : <CircleDashedIcon className="size-3.5 shrink-0 text-info-foreground" />}
              <span className="min-w-0 flex-1">
                <span className={cn("block truncate text-foreground", row.isCommand && "font-mono")}>{row.task.label}</span>
                {row.activity ? <span className="block truncate text-muted-foreground">{row.activity}</span> : null}
              </span>
              {row.startedAtMs === null ? null : <span className="tabular-nums text-muted-foreground">{formatRunning(now - row.startedAtMs)}</span>}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
