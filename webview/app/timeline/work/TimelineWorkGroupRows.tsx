// Work group rows: the entry list, the collapsed summary, the live tool line, Thinking and Working.
// Ported from T3 web: components/chat/TimelineWorkGroupRows.tsx (+ TimelineWorkGroupRows.logic.ts).
// Differences: the expanded list is a plain scroller rather than LegendList (no saved scroll
// position), the live shine and shimmer animations are left out (static text), and the
// worktree setup, compaction-in-progress and provider-starting states this client doesn't track
// are not shown.
import type { ToolActivityIcon } from "@t3tools/contracts";
import { liveThoughtLine } from "@t3tools/client-runtime/work-log/presentation";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { liveWorkEntryLabel, shouldFollowWorkGroupAppend, workEntryIsVisibleInGroup } from "~/components/chat/MessagesTimeline.logic";
import { workEntryDisplayIndicatesToolFailure, type WorkLogEntry } from "~/session-logic";
import { Minimize2Icon, XIcon } from "lucide-react";
import { memo, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "../../lib/cn.ts";
import type { RowOf } from "../rows/types.ts";
import { useTimeline } from "../context.tsx";
import { TimelinePendingApprovalRow } from "./TimelinePendingApprovalRow.tsx";
import {
  failedToolIconClassName,
  toolIconAcceptsTint,
  ToolActivityIconView,
  type WorkEntryIconName,
} from "./TimelineToolActivityIcon.tsx";
import { ReasoningTraceContent, SimpleWorkEntryRow, ThreadReadLabel, threadReadLabel, useThreadReadTarget } from "./TimelineWorkEntryRow.tsx";
import { THOUGHT_PREVIEW_SOURCE_MAX_LENGTH, thoughtPreviewText, toolGroupSummaryIconName, workEntryIconName } from "./TimelineWorkEntryRow.logic.ts";
import { TimelineRowTimestamp, WorkLogButton, WorkLogList, WorkLogRow } from "./WorkLog.tsx";

export const WorkGroupSection = memo(function WorkGroupSection({
  groupedEntries,
  isExpandedToolGroup,
  displayLabel,
}: {
  groupedEntries: WorkLogEntry[];
  isExpandedToolGroup: boolean;
  displayLabel?: string | undefined;
}) {
  const { workspaceRoot, pendingApprovals } = useTimeline();
  const nonEmptyEntries = groupedEntries.filter((entry) => {
    const item = entry.projectedItem?.item;
    return (item?.type === "approval_request" && pendingApprovals.has(item.requestId)) || workEntryIsVisibleInGroup(entry, isExpandedToolGroup);
  });

  if (nonEmptyEntries.length === 0) return null;
  if (isExpandedToolGroup && nonEmptyEntries.every((entry) => entry.itemType === "reasoning")) {
    return <ReasoningTraceContent entries={nonEmptyEntries} />;
  }
  if (isExpandedToolGroup) return <ExpandedWorkGroupEntries entries={nonEmptyEntries} workspaceRoot={workspaceRoot} />;
  return (
    <section aria-label="Activity">
      {nonEmptyEntries.map((workEntry) => (
        <SimpleWorkEntryRow key={workEntry.id} workEntry={workEntry} workspaceRoot={workspaceRoot} displayLabel={displayLabel} />
      ))}
    </section>
  );
});

const compactWorkEntryHeight = 24;

// components/ui/scroll-area.tsx getVirtualizedScrollFadeClassName.
function scrollFadeClassName({ top, bottom }: { top: boolean; bottom: boolean }) {
  if (!top && !bottom) return undefined;
  return cn(
    "virtualized-scroll-fade [--fade-size:1.5rem]",
    top &&
      bottom &&
      "[--virtualized-scroll-fade-mask:linear-gradient(to_bottom,transparent,black_var(--fade-size),black_calc(100%-var(--fade-size)),transparent)]",
    top && !bottom && "[--virtualized-scroll-fade-mask:linear-gradient(to_bottom,transparent,black_var(--fade-size))]",
    !top && bottom && "[--virtualized-scroll-fade-mask:linear-gradient(to_bottom,black_calc(100%-var(--fade-size)),transparent)]",
  );
}

/** An open tool group: a scroller that grows by the height of the entries the reader expanded. */
function ExpandedWorkGroupEntries({ entries, workspaceRoot }: { entries: WorkLogEntry[]; workspaceRoot: string | undefined }) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [fades, setFades] = useState({ top: false, bottom: false });
  const [expandedContentHeight, setExpandedContentHeight] = useState(0);
  const previousEntries = useRef(entries);
  const atEndBeforeAppend = useRef(true);

  const measure = () => {
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    if (!scroller || !content) return;
    const top = scroller.scrollTop > 1;
    const bottom = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop > 1;
    atEndBeforeAppend.current = !bottom;
    setFades((previous) => (previous.top === top && previous.bottom === bottom ? previous : { top, bottom }));
    let height = 0;
    for (const row of content.querySelectorAll<HTMLElement>("[data-work-entry-expanded]")) {
      height += Math.max(0, row.offsetHeight - compactWorkEntryHeight);
    }
    setExpandedContentHeight(height);
  };

  // Observes the scroller and its content to update fades and the expanded-entry growth.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    if (!scroller || !content) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  // Follows appended entries when the reader was at the end, like T3's maintainScrollAtEnd.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller && atEndBeforeAppend.current && shouldFollowWorkGroupAppend(previousEntries.current, entries, 0)) {
      scroller.scrollTop = scroller.scrollHeight;
    }
    previousEntries.current = entries;
  }, [entries]);

  return (
    <WorkLogList>
      <div
        ref={scrollerRef}
        onScroll={measure}
        tabIndex={0}
        role="region"
        aria-label="Tool calls"
        data-tool-group-scroll
        style={{ maxHeight: `calc(min(18rem, 50dvh) + ${expandedContentHeight}px)` }}
        className={cn(
          "scrollbar-gutter-stable scroll-py-6 overflow-x-hidden overflow-y-auto rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
          scrollFadeClassName(fades),
        )}
      >
        <div ref={contentRef}>
          {entries.map((entry) => (
            <SimpleWorkEntryRow key={entry.id} workEntry={entry} workspaceRoot={workspaceRoot} />
          ))}
        </div>
      </div>
    </WorkLogList>
  );
}

// TimelineWorkGroupRows.logic.ts formatWorkingTimerNow, on the local clock.
function formatWorkingTimerNow(startIso: string): string {
  const startedAtMs = Date.parse(startIso);
  if (!Number.isFinite(startedAtMs)) return "0s";
  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000));
  return elapsedSeconds < 60 ? `${elapsedSeconds}s` : formatDuration(elapsedSeconds * 1_000);
}

/** Elapsed time since `createdAt`, rewritten once a second without re-rendering (T3's tickTextContent). */
function WorkingTimer({ createdAt }: { createdAt: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const tick = () => {
      element.textContent = formatWorkingTimerNow(createdAt);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [createdAt]);
  return <span ref={ref} className="tabular-nums" />;
}

export function WorkingTimelineRow({ row }: { row: RowOf<"working"> }) {
  const label = row.compacting ? (
    <span className="inline-flex items-center gap-1.5">
      <Minimize2Icon aria-hidden="true" className="size-3" />
      {row.createdAt ? (
        <span>
          Compacting for <WorkingTimer createdAt={row.createdAt} />
        </span>
      ) : (
        "Compacting…"
      )}
    </span>
  ) : row.createdAt ? (
    <>
      Working for <WorkingTimer createdAt={row.createdAt} />
    </>
  ) : (
    "Working..."
  );
  return (
    <div className="border-b border-border/60 pb-2 pt-1">
      <div className="flex h-6 min-w-0 items-baseline gap-2 px-1 text-sm leading-relaxed text-muted-foreground tabular-nums">
        <span className="relative shrink-0 overflow-hidden whitespace-nowrap">{label}</span>
      </div>
    </div>
  );
}

export function ThinkingTimelineRow({ row }: { row: RowOf<"thinking"> }) {
  const ctx = useTimeline();
  const activity = <LiveActivityRow label={row.label ?? "Thinking"} iconName="brain" />;
  const { groupId } = row;
  if (groupId === undefined) return activity;
  return (
    <button
      type="button"
      className="group/live-work flex min-h-6 w-full max-w-full cursor-pointer items-center rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
      aria-expanded={row.expanded === true}
      onClick={() => ctx.onToggleWorkGroup(groupId)}
    >
      {activity}
    </button>
  );
}

function LiveActivityRow({
  label,
  iconName,
  toolIcon,
  failed = false,
}: {
  label: ReactNode;
  iconName?: WorkEntryIconName;
  toolIcon?: ToolActivityIcon | undefined;
  failed?: boolean;
}) {
  const showTrailingFailureMark = failed && iconName !== undefined && !toolIconAcceptsTint(toolIcon);
  return (
    <div className="relative min-h-6 w-fit max-w-full min-w-0 overflow-hidden rounded-md text-sm leading-relaxed">
      <WorkLogRow
        icon={
          iconName ? (
            <span
              className={cn("flex size-4 items-center justify-center", failed ? failedToolIconClassName : "text-icon-muted")}
              role={failed ? "img" : undefined}
              aria-label={failed ? "Tool call failed" : undefined}
            >
              <ToolActivityIconView icon={toolIcon} fallbackName={iconName} className="block size-4 shrink-0 stroke-2" muted />
            </span>
          ) : null
        }
        label={<span className="block truncate">{label}</span>}
        trailing={showTrailingFailureMark ? <XIcon aria-hidden className={cn("size-3 shrink-0", failedToolIconClassName)} /> : null}
      />
    </div>
  );
}

export function LiveWorkEntryTimelineRow({ row }: { row: RowOf<"work-live"> }) {
  const ctx = useTimeline();
  const threadTarget = useThreadReadTarget(row.entry);
  const label = liveWorkEntryLabel(row.entry, ctx.workspaceRoot, row.active);
  const threadLabel = threadReadLabel(label, row.entry, threadTarget);

  const item = row.entry.projectedItem?.item;
  const pendingApproval = item?.type === "approval_request" ? ctx.pendingApprovals.get(item.requestId) : undefined;
  if (pendingApproval) return <TimelinePendingApprovalRow approval={pendingApproval} />;

  const failed = workEntryDisplayIndicatesToolFailure(row.entry);
  const thoughtLine =
    row.thought && !row.expanded ? liveThoughtLine((row.thought.detail ?? "").slice(0, THOUGHT_PREVIEW_SOURCE_MAX_LENGTH)) : "";
  const thoughtIsStatus = thoughtLine !== "" && row.entry === row.thought;
  const thoughtFallback = row.active ? "Thinking" : "Thought";

  return (
    <button
      type="button"
      className={cn(
        "group/live-work flex w-full max-w-full cursor-pointer rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
        thoughtLine ? "flex-col items-start" : "min-h-6 items-center",
      )}
      aria-label={failed ? `${thoughtLine ? `${thoughtLine} ` : ""}${threadLabel?.text ?? label}, tool call failed` : undefined}
      aria-expanded={row.expanded}
      onClick={() => ctx.onToggleWorkGroup(row.groupId)}
    >
      {thoughtLine ? (
        <WorkLogRow
          icon={
            <span className="flex size-4 items-center justify-center text-icon-muted">
              <ToolActivityIconView icon={undefined} fallbackName="brain" className="block size-4 shrink-0 stroke-2" muted />
            </span>
          }
          label={<span className="line-clamp-4">{thoughtLine}</span>}
          wrapLabel
        />
      ) : null}
      <LiveActivityRow
        label={
          thoughtIsStatus ? (
            thoughtFallback
          ) : row.entry.itemType === "reasoning" ? (
            thoughtPreviewText(row.entry.detail ?? label, thoughtFallback)
          ) : threadLabel ? (
            <ThreadReadLabel label={threadLabel} linked={false} />
          ) : (
            label
          )
        }
        iconName={workEntryIconName(row.entry)}
        toolIcon={row.entry.toolIcon ?? row.entry.toolSource?.icon}
        failed={failed}
      />
    </button>
  );
}

export function WorkGroupToggleTimelineRow({ row }: { row: RowOf<"work-toggle"> }) {
  const ctx = useTimeline();
  const label = row.summary;
  return (
    <WorkLogButton
      aria-label={row.hasFailure ? `${label}, tool call failed` : label}
      aria-expanded={row.expanded}
      onClick={() => ctx.onToggleWorkGroup(row.groupId)}
      icon={
        <ToolActivityIconView
          icon={row.toolIcon}
          fallbackName={row.toolSurface ?? toolGroupSummaryIconName(row.summaryKind)}
          className="size-4 shrink-0 stroke-2 text-icon-muted"
          muted
        />
      }
      label={<span className="block truncate">{label}</span>}
      trailing={<TimelineRowTimestamp createdAt={row.createdAt} />}
    />
  );
}
