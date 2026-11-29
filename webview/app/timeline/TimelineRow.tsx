// One timeline row: T3 web's TimelineRowContent (components/chat/MessagesTimeline.tsx), same spacing
// rules and the same per-kind components, ported in ./rows.
import { memo } from "react";
import type { MessagesTimelineRow } from "~/components/chat/MessagesTimeline.logic";
import { cn } from "../lib/cn.ts";
import { AssistantMessageRow, AssistantMetaRow, SentMessageRow, UserMessageRow } from "./rows/messages.tsx";
import {
  AttemptFoldRow,
  LiveWorkEntryRow,
  ThinkingRow,
  TurnFoldRow,
  WorkGroupSection,
  WorkGroupToggleRow,
  WorkingRow,
  WorkLogBlock,
} from "./rows/work.tsx";
import {
  ContextCompactionRow,
  EventRow,
  HtmlRenderRow,
  McpAppRow,
  ProposedPlanRow,
  ViewedImagesRow,
  WorktreeSetupRow,
} from "./rows/events.tsx";

export const TimelineRow = memo(function TimelineRow({ row }: { row: MessagesTimelineRow }) {
  const isExpandedToolGroup = row.kind === "work" && row.isExpandedToolGroup;
  const isSubagentGroup = row.kind === "event" && row.projectedItem.item.type === "subagent";
  const isWorkLogRow = row.kind === "work" || row.kind === "work-live" || row.kind === "work-toggle" || row.kind === "thinking";
  const isExpandedToolGroupHeader =
    (row.kind === "work-toggle" || row.kind === "work-live" || row.kind === "thinking") && row.expanded === true;

  return (
    <div
      className={cn(
        isWorkLogRow || isSubagentGroup
          ? undefined
          : row.kind === "turn-fold" || row.kind === "working"
            ? "pb-1.5"
            : row.kind === "message" && row.groupedWithNext
              ? "pb-1"
              : (row.kind === "message" && row.message.role === "assistant" && !row.showAssistantMeta) ||
                  row.kind === "worktree-setup" ||
                  row.kind === "event" ||
                  row.kind === "attempt-fold" ||
                  row.kind === "html-render" ||
                  row.kind === "sent-message" ||
                  row.kind === "mcp-app" ||
                  row.kind === "viewed-images"
                ? "pb-2"
                : "pb-4",
        (row.kind === "message" && row.message.role === "assistant") || row.kind === "assistant-meta" ? "group/assistant" : null,
      )}
      data-timeline-row-id={row.id}
      data-timeline-row-kind={row.kind}
    >
      {isWorkLogRow ? (
        <WorkLogBlock
          continues={row.continuesWorkLog}
          layout={isExpandedToolGroup ? "group-content" : isExpandedToolGroupHeader ? "group-header" : "standalone"}
        >
          {row.kind === "work" ? (
            <WorkGroupSection groupedEntries={row.groupedEntries} isExpandedToolGroup={row.isExpandedToolGroup} displayLabel={row.displayLabel} />
          ) : null}
          {row.kind === "work-live" ? <LiveWorkEntryRow row={row} /> : null}
          {row.kind === "work-toggle" ? <WorkGroupToggleRow row={row} /> : null}
          {row.kind === "thinking" ? <ThinkingRow row={row} /> : null}
        </WorkLogBlock>
      ) : null}
      {row.kind === "turn-fold" ? <TurnFoldRow row={row} /> : null}
      {row.kind === "attempt-fold" ? <AttemptFoldRow row={row} /> : null}
      {row.kind === "context-compaction" ? <ContextCompactionRow row={row} /> : null}
      {row.kind === "message" && row.message.role === "user" ? <UserMessageRow row={row} /> : null}
      {row.kind === "message" && row.message.role === "assistant" ? <AssistantMessageRow row={row} /> : null}
      {row.kind === "assistant-meta" ? <AssistantMetaRow row={row} /> : null}
      {row.kind === "proposed-plan" ? <ProposedPlanRow row={row} /> : null}
      {row.kind === "html-render" ? <HtmlRenderRow row={row} /> : null}
      {row.kind === "sent-message" ? <SentMessageRow row={row} /> : null}
      {row.kind === "viewed-images" ? <ViewedImagesRow row={row} /> : null}
      {row.kind === "mcp-app" ? <McpAppRow row={row} /> : null}
      {row.kind === "working" ? <WorkingRow row={row} /> : null}
      {row.kind === "worktree-setup" ? <WorktreeSetupRow row={row} /> : null}
      {row.kind === "event" ? <EventRow row={row} /> : null}
    </div>
  );
});
