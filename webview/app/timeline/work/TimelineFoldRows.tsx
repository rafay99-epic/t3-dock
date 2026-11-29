// "Worked for 4m 4s" and superseded-attempt folds. Ported from T3 web: components/chat/MessagesTimeline.tsx
// (TurnFoldTimelineRow, AttemptFoldTimelineRow). Not ported: loading deferred work history on expand
// (useDeferredWorkLoading, T3's loadEarlierHistory), so no "Loading work history" skeleton.
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import type { RowOf } from "../rows/types.ts";
import { useTimeline } from "../context.tsx";
import { TimelineRowTimestamp } from "./WorkLog.tsx";

export function TurnFoldTimelineRow({ row }: { row: RowOf<"turn-fold"> }) {
  const { onToggleTurnFold } = useTimeline();
  return (
    <div className="group/timeline-row border-b border-border/60 pb-2 pe-0.5 pt-1">
      <div className="relative flex items-center gap-1">
        <button
          type="button"
          aria-expanded={row.expanded}
          data-scroll-anchor-ignore
          onClick={() => onToggleTurnFold(row.runId)}
          className="flex cursor-pointer select-none items-center gap-1 rounded-md px-1 text-sm leading-relaxed text-muted-foreground tabular-nums transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
        >
          <span>{row.label}</span>
          {row.expanded ? <ChevronDownIcon className="size-3.5" /> : <ChevronRightIcon className="size-3.5" />}
        </button>
        <TimelineRowTimestamp createdAt={row.createdAt} className="ms-auto" />
      </div>
    </div>
  );
}

export function AttemptFoldTimelineRow({ row }: { row: RowOf<"attempt-fold"> }) {
  const { onToggleAttemptFold } = useTimeline();
  return (
    <div>
      <button
        type="button"
        aria-expanded={row.expanded}
        data-scroll-anchor-ignore
        data-superseded-attempt-id={row.attemptId}
        onClick={() => onToggleAttemptFold(row.attemptId)}
        className="flex w-full cursor-pointer select-none items-center gap-2 rounded-md border border-border/60 bg-muted/20 px-2.5 py-2 text-left transition-colors hover:bg-muted/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
      >
        {row.expanded ? (
          <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
        )}
        <span className="text-xs font-medium text-foreground/80">{row.label}</span>
        <span className="text-2xs text-muted-foreground">Cut off by a steer</span>
      </button>
    </div>
  );
}
