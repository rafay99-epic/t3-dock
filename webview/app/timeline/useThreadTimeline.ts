// One thread's timeline, derived exactly the way T3 web derives it (ChatView + ThreadTimeline):
// projection -> deriveTimelineEntriesFromVisibleTurnItems -> deriveMessagesTimelineRows.
// Only the glue lives here; every rule (grouping, folds, labels) is T3's vendored code.
import { useMemo, useState } from "react";
import type { OrchestrationV2ThreadProjection, RunAttemptId, RunId, RuntimeRequestId } from "@t3tools/contracts";
import {
  deriveRunlessWorkStartedAt,
  deriveThreadActivityRun,
  deriveThreadStructureRuntime,
} from "@t3tools/client-runtime/state/thread-execution";
import { deriveThreadCheckpointSummaries } from "@t3tools/client-runtime/state/thread-checkpoints";
import { derivePendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import {
  deriveActiveWorkStartedAt,
  derivePhase,
  deriveTimelineEntriesFromVisibleTurnItemsWithState,
  type PendingApproval,
  type PendingUserInput,
  type TimelineEntriesInput,
  type TimelineEntriesProjection,
  type TimelineEntry,
} from "~/session-logic";
import {
  deriveMessagesTimelineRowsWithState,
  type MessagesTimelineRow,
  type MessagesTimelineRowsInput,
} from "~/components/chat/MessagesTimeline.logic";
import { useT3 } from "../t3/client.ts";

/** What the reader has expanded; T3 web keeps the same three sets per thread. */
export interface TimelineExpansion {
  readonly runIds: ReadonlySet<RunId>;
  readonly attemptIds: ReadonlySet<RunAttemptId>;
  readonly workGroupIds: ReadonlySet<string>;
}

export interface ThreadTimeline {
  readonly projection: OrchestrationV2ThreadProjection;
  readonly rows: MessagesTimelineRow[];
  readonly isWorking: boolean;
  readonly activeTurnStartedAt: string | null;
  readonly activeRunId: RunId | null;
  readonly pendingApprovals: ReadonlyMap<RuntimeRequestId, PendingApproval>;
  readonly pendingUserInputs: ReadonlyArray<PendingUserInput>;
  readonly historyCursor: string | null;
}

/**
 * The previous derivation per thread, which T3's WithState functions reuse for the next one.
 * A memo cache: it only changes what a derivation costs, never its result.
 */
class TimelineCache {
  private threadId: string | null = null;
  private lastEntries: TimelineEntriesProjection | null = null;
  private lastRows: { input: MessagesTimelineRowsInput; rows: MessagesTimelineRow[] } | null = null;

  private forThread(threadId: string): void {
    if (this.threadId === threadId) return;
    this.threadId = threadId;
    this.lastEntries = null;
    this.lastRows = null;
  }

  entries(threadId: string, input: TimelineEntriesInput): TimelineEntry[] {
    this.forThread(threadId);
    this.lastEntries = deriveTimelineEntriesFromVisibleTurnItemsWithState(input, this.lastEntries);
    return this.lastEntries.entries;
  }

  rows(threadId: string, input: MessagesTimelineRowsInput): MessagesTimelineRow[] {
    this.forThread(threadId);
    this.lastRows = deriveMessagesTimelineRowsWithState(input, this.lastRows);
    return this.lastRows.rows;
  }
}

export function useThreadTimeline(threadId: string, expansion: TimelineExpansion): ThreadTimeline | null {
  const stream = useT3((s) => s.threads.get(threadId));
  const projection = stream?.projection ?? null;

  const status = useMemo(() => {
    if (projection === null) return null;
    const activityRun = deriveThreadActivityRun(projection);
    const runtime = deriveThreadStructureRuntime(projection);
    const runlessWorkStartedAt = deriveRunlessWorkStartedAt(projection);
    const phase = derivePhase(runtime);
    const requests = derivePendingThreadRequests(projection);
    return {
      activityRun,
      runtime,
      runlessWorkStartedAt,
      // ChatView.logic deriveTimelineWorking, minus local send/compaction state this client doesn't have.
      isWorking: phase === "connecting" || phase === "running" || runlessWorkStartedAt !== null,
      activeTurnStartedAt: deriveActiveWorkStartedAt(activityRun, runtime, null) ?? runlessWorkStartedAt,
      pendingApprovals: new Map(requests.approvals.map((a) => [a.requestId, a] as const)),
      pendingUserInputs: requests.userInputs,
      turnDiffSummaries: deriveThreadCheckpointSummaries(projection),
    };
  }, [projection]);

  // Incremental like T3's useIncrementalTimelineEntries/Rows: reuse the previous projection so a
  // streamed text delta patches its rows instead of deriving the whole list again.
  const [cache] = useState(() => new TimelineCache());

  return useMemo(() => {
    if (projection === null || status === null) return null;
    const entries = cache.entries(threadId, {
      visibleTurnItems: projection.visibleTurnItems,
      optimisticMessages: [],
      attempts: projection.attempts,
      nodes: projection.nodes,
      plans: projection.plans,
    });
    const rows = cache.rows(threadId, {
        timelineEntries: entries,
        pendingApprovalRequestIds: new Set(status.pendingApprovals.keys()),
        latestRun: status.activityRun,
        runningRunId: status.runtime?.activeRunId ?? null,
        expandedRunIds: expansion.runIds,
        expandedAttemptIds: expansion.attemptIds,
        expandedWorkGroupIds: expansion.workGroupIds,
        isWorking: status.isWorking,
        runlessWorkActive: status.runlessWorkStartedAt !== null,
        activeTurnStartedAt: status.activeTurnStartedAt,
        turnDiffSummaries: status.turnDiffSummaries,
        supportsConversationRollback: true,
    });
    return {
      projection,
      rows,
      isWorking: status.isWorking,
      activeTurnStartedAt: status.activeTurnStartedAt,
      activeRunId: status.runtime?.activeRunId ?? null,
      pendingApprovals: status.pendingApprovals,
      pendingUserInputs: status.pendingUserInputs,
      historyCursor: stream?.historyCursor ?? null,
    };
  }, [cache, threadId, projection, status, expansion, stream?.historyCursor]);
}
