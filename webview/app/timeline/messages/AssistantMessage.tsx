// T3 web's assistant rows (components/chat/TimelineAssistantRows.tsx): AssistantTimelineRow (markdown
// with no bubble, the changed-files card, the hover meta line), AssistantMetaTimelineRow,
// SentMessageTimelineRow and their AssistantMessageMeta / AssistantStatusBadge / AssistantCopyButton.
// Not ported: fork and reply buttons, citations, streaming text from the live store.
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts";
import { resolveAssistantMessageCopyState } from "~/components/chat/MessagesTimeline.logic";
import type { ChatMessage } from "~/types";
import { cn } from "../../lib/cn.ts";
import ChatMarkdown from "../../markdown/ChatMarkdown.tsx";
import { useTimeline } from "../context.tsx";
import type { RowOf } from "../rows/types.ts";
import { AssistantChangedFilesSection } from "./ChangedFilesCard.tsx";
import { formatChatTimestampTooltip, formatDayAwareTimestamp } from "./timestamp.ts";
import { MessageCopyButton } from "./ui.tsx";

const MESSAGE_HEADING_LEVEL = 3;

/** @t3tools/shared/assistantInsights: keep single newlines only in "★ Insight" blocks. */
function shouldPreserveAssistantLineBreaks(text: string): boolean {
  return /^★ Insight(?:\s|─)/mu.test(text);
}

function AssistantStatusBadge({ status }: { status: string }) {
  return <span className="rounded-full border border-border/70 px-1.5 py-0.5 font-mono text-3xs text-muted-foreground">{status}</span>;
}

function AssistantMessageMeta({
  className,
  projectedItem,
  message,
  showCopyButton,
  copyStreaming,
  alwaysVisible = false,
}: {
  className?: string;
  projectedItem: OrchestrationV2ProjectedTurnItem | undefined;
  message: ChatMessage;
  showCopyButton: boolean;
  copyStreaming: boolean;
  alwaysVisible?: boolean;
}) {
  const copy = resolveAssistantMessageCopyState({ text: message.text ?? null, showCopyButton, streaming: copyStreaming });
  return (
    <div
      className={cn(
        "flex items-center gap-2 text-xs tabular-nums transition-opacity duration-200",
        alwaysVisible ? "opacity-100" : "opacity-0 pointer-coarse:opacity-100 focus-within:opacity-100 group-hover/assistant:opacity-100",
        className,
      )}
    >
      {projectedItem && projectedItem.item.status !== "completed" ? <AssistantStatusBadge status={projectedItem.item.status} /> : null}
      {copy.visible ? <MessageCopyButton text={copy.text ?? ""} /> : null}
      {!message.streaming && (
        <p className="text-muted-foreground text-xs tabular-nums" title={formatChatTimestampTooltip(message.updatedAt)}>
          {formatDayAwareTimestamp(message.updatedAt)}
        </p>
      )}
    </div>
  );
}

export function AssistantMessage({ row }: { row: RowOf<"message"> }) {
  const { workspaceRoot, onOpenFile } = useTimeline();
  const text = row.message.text;
  const messageText = text || (row.message.streaming || row.suppressEmptyResponse ? "" : "(empty response)");
  return (
    <div className="relative min-w-0 px-1 py-0.5">
      <h3 className="sr-only select-none">T3 Code</h3>
      <div data-thread-find-text="true">
        <ChatMarkdown
          text={messageText}
          cwd={workspaceRoot}
          onOpenFile={onOpenFile}
          lineBreaks={shouldPreserveAssistantLineBreaks(messageText)}
          headingLevelOffset={MESSAGE_HEADING_LEVEL}
        />
      </div>
      <AssistantChangedFilesSection turnSummary={row.assistantTurnDiffSummary} />
      {!row.showAssistantMeta && row.projectedItem?.item.status === "interrupted" ? (
        <div className="mt-1.5 flex">
          <AssistantStatusBadge status="interrupted" />
        </div>
      ) : null}
      {row.showAssistantMeta ? (
        <AssistantMessageMeta
          className="mt-1.5"
          projectedItem={row.projectedItem}
          message={row.message}
          showCopyButton={row.showAssistantCopyButton}
          copyStreaming={row.assistantCopyStreaming}
        />
      ) : null}
    </div>
  );
}

export function AssistantMeta({ row }: { row: RowOf<"assistant-meta"> }) {
  return (
    <div className="px-1">
      <AssistantMessageMeta
        className="mt-0.5"
        projectedItem={row.projectedItem}
        message={row.message}
        showCopyButton={row.showAssistantCopyButton}
        copyStreaming={row.assistantCopyStreaming}
        alwaysVisible
      />
    </div>
  );
}

/** Text an agent sent with `send_to_user`, shown as its own words. */
export function SentMessage({ row }: { row: RowOf<"sent-message"> }) {
  const { workspaceRoot, onOpenFile } = useTimeline();
  return (
    <div className="min-w-0 px-1 py-0.5">
      <h3 className="sr-only select-none">T3 Code</h3>
      <ChatMarkdown
        text={row.text}
        cwd={workspaceRoot}
        onOpenFile={onOpenFile}
        lineBreaks={shouldPreserveAssistantLineBreaks(row.text)}
        headingLevelOffset={MESSAGE_HEADING_LEVEL}
      />
    </div>
  );
}
