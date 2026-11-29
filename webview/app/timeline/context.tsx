// What timeline rows need from the thread around them, like T3 web's TimelineRowSharedState
// (components/chat/timelineRowContext.ts), trimmed to what this client supports.
import { createContext, useContext } from "react";
import type { ProviderApprovalDecision, RunAttemptId, RunId, RuntimeRequestId } from "@t3tools/contracts";
import type { PendingApproval } from "~/session-logic";

export interface TimelineImage {
  readonly src: string;
  readonly name: string;
}

export interface TimelineShared {
  readonly threadId: string;
  /** Project root or worktree the thread works in, for relative file paths. */
  readonly workspaceRoot: string | undefined;
  readonly isWorking: boolean;
  readonly activeTurnStartedAt: string | null;
  readonly pendingApprovals: ReadonlyMap<RuntimeRequestId, PendingApproval>;
  readonly respondingRequestIds: ReadonlySet<RuntimeRequestId>;
  readonly onRespondToApproval: (requestId: RuntimeRequestId, decision: ProviderApprovalDecision) => Promise<void>;
  readonly onToggleWorkGroup: (groupId: string) => void;
  readonly onToggleTurnFold: (runId: RunId) => void;
  readonly onToggleAttemptFold: (attemptId: RunAttemptId) => void;
  /** Opens a child thread (subagent, delegated, side chat) in the side pane. */
  readonly onOpenThread: (threadId: string) => void;
  readonly onOpenFile: (path: string, line?: number) => void;
  readonly onImageExpand: (images: ReadonlyArray<TimelineImage>, index: number) => void;
  /** Display URL for a chat attachment id, once resolved through assets.createUrl. */
  readonly attachmentUrl: (attachmentId: string) => string | undefined;
}

export const TimelineContext = createContext<TimelineShared | null>(null);

export function useTimeline(): TimelineShared {
  const value = useContext(TimelineContext);
  if (value === null) throw new Error("useTimeline outside TimelineContext");
  return value;
}
