// One work log entry: icon, label, hover time, chevron, and its expanded detail. Ported from T3 web:
// components/chat/TimelineWorkEntryRow.tsx (and the answer helpers of client-runtime work-log/userInput.ts).
// Not ported: viewed image previews, MCP sign-in, the workspace preparation Retry button, and the
// subagent card T3 shows for subagent notifications (SubagentNotificationLink); its fallback row
// with "Open subagent" is used instead. Thoughts render as plain text (no ChatMarkdown).
import type { UserInputAttachmentAnswerPayload } from "@t3tools/contracts";
import { notificationChildThreadId } from "@t3tools/client-runtime/state/thread-execution";
import { turnItemHasDetail, turnItemNeedsDetailFetch } from "@t3tools/client-runtime/work-log/item-detail";
import {
  resolveWorkEntryToolPresentation,
  toolGroupAction,
  workEntryViewedImagePath,
} from "@t3tools/client-runtime/work-log/presentation";
import { t3ToolResultIndicatesFailure } from "@t3tools/client-runtime/t3ToolSummary";
import { composerContextProviderTextForDisplay } from "@t3tools/shared/composerContextReferences";
import { claudeSkillInvocation } from "@t3tools/shared/toolActivity";
import { threadReadTargetId, workEntryDisplayLabel, workEntryReadOutput } from "~/components/chat/MessagesTimeline.logic";
import {
  workEntryDisplayIndicatesToolFailure,
  workEntrySignalsSevereFailure,
  workLogEntryIsToolLike,
  type WorkLogEntry,
} from "~/session-logic";
import { ChevronRightIcon, CircleAlertIcon, XIcon } from "lucide-react";
import { memo, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "../../lib/cn.ts";
import { useT3 } from "../../t3/client.ts";
import { useTimeline } from "../context.tsx";
import { InlineButton } from "./ComposerPendingApprovalActions.tsx";
import { TimelinePendingApprovalRow } from "./TimelinePendingApprovalRow.tsx";
import { failedToolIconClassName, toolIconAcceptsTint, ToolActivityIconView } from "./TimelineToolActivityIcon.tsx";
import { buildToolCallExpandedBody, thoughtPreviewText, workEntryIconName, workEntryRawCommand, workToneIcon } from "./TimelineWorkEntryRow.logic.ts";
import { FetchedToolOutput, V2ItemInspector } from "./V2ItemInspector.tsx";
import { useAttachmentUrl } from "../../t3/attachments.ts";
import { TimelineRowTimestamp, WorkLogDetails, WorkLogRow } from "./WorkLog.tsx";

/** The thread a T3 thread-read tool call reads, with its title from the shell. */
export function useThreadReadTarget(entry: WorkLogEntry) {
  const threadId = threadReadTargetId(entry);
  const title = useT3((s) => (threadId === null ? undefined : s.shell.threads.get(threadId)?.title.trim()));
  return threadId && title ? { threadId, title } : null;
}

const THREAD_READ_STATUSES = ["inProgress", "completed", "failed", "declined", "stopped"] as const;
type ThreadReadStatus = (typeof THREAD_READ_STATUSES)[number];

function threadReadStatus(label: string, entry: WorkLogEntry): ThreadReadStatus | null {
  const payload = entry.structuredPayload;
  if (payload?.type !== "dynamic_tool") return null;
  if (t3ToolResultIndicatesFailure(payload.output)) return "failed";
  for (const status of THREAD_READ_STATUSES) {
    if (resolveWorkEntryToolPresentation({ ...entry, toolLifecycleStatus: status })?.displayName === label) return status;
  }
  return null;
}

const THREAD_READ_PREFIX: Record<ThreadReadStatus, string> = {
  inProgress: "Reading thread “",
  completed: "Read thread “",
  failed: "Failed to read thread “",
  declined: "Declined to read thread “",
  stopped: "Stopped reading thread “",
};

export type ThreadReadLabelValue = NonNullable<ReturnType<typeof threadReadLabel>>;

export function threadReadLabel(label: string, entry: WorkLogEntry, target: ReturnType<typeof useThreadReadTarget>) {
  const status = target && threadReadStatus(label, entry);
  if (!target || !status) return null;
  return { ...target, status, text: `${THREAD_READ_PREFIX[status]}${target.title}”` };
}

export function ThreadReadLabel({ label, linked }: { label: ThreadReadLabelValue; linked: boolean }) {
  const { onOpenThread } = useTimeline();
  const title = linked ? (
    <button
      type="button"
      className="min-w-0 cursor-pointer truncate rounded-sm text-foreground underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
      onClick={(event) => {
        event.stopPropagation();
        onOpenThread(label.threadId);
      }}
      onKeyDown={stopRowToggle}
    >
      {label.title}
    </button>
  ) : (
    <span className="min-w-0 truncate">{label.title}</span>
  );
  return (
    <span className="flex min-w-0">
      <span className="shrink-0">{THREAD_READ_PREFIX[label.status]}</span>
      {title}
      <span className="shrink-0">”</span>
    </span>
  );
}

const toolCallExpandedBodyClassName =
  "max-h-64 cursor-text overflow-auto whitespace-pre-wrap break-words font-mono text-secondary-label text-(length:--font-size-code,var(--text-2xs)) leading-relaxed select-text";

const stopRowToggle = (e: { stopPropagation: () => void }) => e.stopPropagation();

/** Full reasoning text of one or more thought entries. */
export function ReasoningTraceContent({ entries }: { entries: ReadonlyArray<WorkLogEntry> }) {
  const { isWorking } = useTimeline();
  return (
    <WorkLogDetails followLive={isWorking && entries.some((entry) => entry.toolLifecycleStatus === "inProgress")}>
      {entries.map((entry) => (
        <div key={entry.id} className="whitespace-pre-wrap break-words text-foreground">
          {entry.detail ?? ""}
        </div>
      ))}
    </WorkLogDetails>
  );
}

// Which entries the reader opened, so a row remounted by the list keeps its state (T3's
// WorkGroupViewState.expandedEntries).
const expandedWorkEntryIds = new Set<string>();

export const SimpleWorkEntryRow = memo(function SimpleWorkEntryRow(props: {
  workEntry: WorkLogEntry;
  workspaceRoot: string | undefined;
  displayLabel?: string | undefined;
}) {
  return <WorkEntryLogRow {...props} />;
});

const RESET_TIME_FORMAT = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const TIME_ZONE = RESET_TIME_FORMAT.resolvedOptions().timeZone;

function usageLimitResetTime(resetAt: string): string {
  return `${RESET_TIME_FORMAT.format(new Date(resetAt))} (${TIME_ZONE})`;
}

function WorkEntryLogRow({
  workEntry,
  workspaceRoot,
  displayLabel,
}: {
  workEntry: WorkLogEntry;
  workspaceRoot: string | undefined;
  displayLabel?: string | undefined;
}) {
  const ctx = useTimeline();
  const threadTarget = useThreadReadTarget(workEntry);
  const createdThread = workEntry.projectedItem?.item.type === "thread_created" ? workEntry.projectedItem.item : undefined;
  const notifiedSubagentThreadId =
    workEntry.projectedItem?.item.type === "notification" ? notificationChildThreadId(workEntry.projectedItem.item.source) : undefined;
  const [expanded, setExpanded] = useState(() => expandedWorkEntryIds.has(workEntry.id));
  const noticeMessage = workEntry.structuredPayload?.type === "system_notice" ? workEntry.structuredPayload.message : null;
  const labelRef = useRef<HTMLSpanElement>(null);
  const [noticeCutOff, setNoticeCutOff] = useState(false);
  // Only layout knows whether a notice fits its row.
  useLayoutEffect(() => {
    const label = labelRef.current;
    if (!label || noticeMessage === null) return;
    const measure = () => setNoticeCutOff(label.scrollWidth > label.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(label);
    return () => observer.disconnect();
  }, [noticeMessage]);
  const toggleExpanded = () => {
    const next = !expanded;
    if (next) expandedWorkEntryIds.add(workEntry.id);
    else expandedWorkEntryIds.delete(workEntry.id);
    setExpanded(next);
  };

  const failureItem = workEntry.projectedItem?.item;
  const pendingApproval = failureItem?.type === "approval_request" ? ctx.pendingApprovals.get(failureItem.requestId) : undefined;
  if (pendingApproval) return <TimelinePendingApprovalRow approval={pendingApproval} />;
  if (failureItem?.type === "error" && failureItem.status === "failed") {
    const warning = failureItem.failure.class === "usage_limit";
    const resetAt = failureItem.failure.resetAt;
    const label = warning
      ? resetAt
        ? `Usage limit reached. Retry after ${usageLimitResetTime(resetAt)}.`
        : "Usage limit reached."
      : workEntry.label;
    return (
      <WorkLogRow
        data-v2-item-type="error"
        data-v2-item-visibility={workEntry.projectedItem?.visibility}
        wrapLabel
        icon={<CircleAlertIcon className={cn("size-4", warning ? "text-warning" : "text-destructive")} />}
        label={<span className={cn("text-sm font-medium", warning ? "text-warning" : "text-destructive")}>{label}</span>}
        trailing={<TimelineRowTimestamp createdAt={workEntry.createdAt} alwaysVisible />}
      >
        {!warning ? (
          <p className="ms-7 whitespace-pre-wrap break-words py-1 text-sm leading-relaxed text-foreground/80">{failureItem.failure.message}</p>
        ) : null}
      </WorkLogRow>
    );
  }

  const iconConfig = workToneIcon(workEntry.tone);
  const showWarningIndicator = workEntry.sourceActivityKind === "runtime.warning";
  const showFailedIndicator = !showWarningIndicator && workEntryDisplayIndicatesToolFailure(workEntry);
  const showDestructiveRowStyle =
    !showWarningIndicator && showFailedIndicator && (workEntrySignalsSevereFailure(workEntry) || !workLogEntryIsToolLike(workEntry));
  const entryIconName = showWarningIndicator || showDestructiveRowStyle ? "circle-alert" : workEntryIconName(workEntry);
  const entryToolIcon = showWarningIndicator || showDestructiveRowStyle ? undefined : (workEntry.toolIcon ?? workEntry.toolSource?.icon);
  const isReasoning = workEntry.itemType === "reasoning";
  const thoughtFallback = workEntry.toolLifecycleStatus === "inProgress" ? "Thinking" : "Thought";
  const questionHeading = workEntry.questionAnswer ? getQuestionTextPreview(workEntry.questionAnswer) : "";
  const previewText =
    isReasoning && expanded ? thoughtFallback : questionHeading || (displayLabel ?? workEntryDisplayLabel(workEntry, workspaceRoot));
  const answerPreview =
    workEntry.questionAnswer && hasQuestionAnswer(workEntry.questionAnswer) ? getQuestionAnswerPreview(workEntry.questionAnswer) : null;
  const viewedImagePath = workEntryViewedImagePath(workEntry);
  const payload = workEntry.structuredPayload;
  const skill = payload?.type === "dynamic_tool" ? claudeSkillInvocation(payload.toolName, payload.input) : undefined;
  const plainOutput =
    toolGroupAction(workEntry) === "read" ? workEntryReadOutput(workEntry, workspaceRoot) : skill ? (skill.args ?? null) : undefined;
  const canExpand =
    previewText.trim().length > 0 ||
    (workEntry.itemType === "dynamic_tool" && workEntry.toolData !== undefined) ||
    Boolean(workEntryRawCommand(workEntry) || workEntry.command?.trim() || workEntry.detail?.trim() || workEntry.changedFiles?.length);
  const expandedBody =
    expanded && !isReasoning
      ? plainOutput !== undefined
        ? plainOutput
        : buildToolCallExpandedBody(workEntry, workspaceRoot, previewText, viewedImagePath)
      : null;
  const plainOutputFetches =
    plainOutput !== undefined && workEntry.projectedItem !== undefined && turnItemNeedsDetailFetch(workEntry.projectedItem.item);
  // A notice's details repeat its row, so it expands only to show text the row cuts off.
  const canExpandProjectedItem =
    (noticeMessage === null || noticeCutOff) &&
    (plainOutput !== undefined
      ? Boolean(plainOutput || workEntry.questionAnswer || plainOutputFetches)
      : workEntry.projectedItem === undefined
        ? canExpand
        : isReasoning
          ? Boolean(workEntry.detail?.trim())
          : Boolean(workEntry.questionAnswer || turnItemHasDetail(workEntry.projectedItem.item)));
  const iconWrapperClass = cn(
    "flex size-4 items-center justify-center",
    showWarningIndicator
      ? "text-warning"
      : showDestructiveRowStyle
        ? "text-destructive"
        : showFailedIndicator
          ? failedToolIconClassName
          : workEntry.tone === "tool"
            ? "text-icon-muted"
            : iconConfig.className,
  );
  const headingClass = showWarningIndicator
    ? "font-medium text-warning"
    : showDestructiveRowStyle
      ? "font-medium text-destructive"
      : workLogEntryIsToolLike(workEntry)
        ? "text-secondary-label"
        : "text-foreground/80";
  const threadLabel = isReasoning ? null : threadReadLabel(previewText, workEntry, threadTarget);
  const accessiblePreview = [threadLabel?.text ?? previewText, answerPreview].filter(Boolean).join(": ");
  const accessibleDisplayText = showFailedIndicator ? `${accessiblePreview}, tool call failed` : accessiblePreview;
  const rowToggleProps = canExpandProjectedItem
    ? {
        role: "button" as const,
        tabIndex: 0 as const,
        "aria-label": accessibleDisplayText,
        "aria-expanded": expanded,
        onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
          if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            toggleExpanded();
          }
        },
      }
    : undefined;

  return (
    <WorkLogRow
      data-work-entry-id={workEntry.id}
      data-work-entry-expanded={expanded || undefined}
      data-v2-item-type={workEntry.projectedItem?.item.type}
      data-v2-item-visibility={workEntry.projectedItem?.visibility}
      onClick={canExpandProjectedItem ? toggleExpanded : undefined}
      toggle={rowToggleProps}
      icon={
        <span
          className={iconWrapperClass}
          role={showFailedIndicator ? "img" : undefined}
          aria-label={showFailedIndicator ? "Tool call failed" : undefined}
        >
          <ToolActivityIconView icon={entryToolIcon} fallbackName={entryIconName} className="block size-4 shrink-0 stroke-2" muted />
        </span>
      }
      label={
        <div className="min-w-0 flex-1 overflow-hidden">
          <p className="flex min-w-0 w-full items-baseline gap-1.5 text-sm leading-relaxed">
            <span ref={labelRef} className={cn(answerPreview ? "min-w-0" : "min-w-0 flex-1", "truncate", headingClass)}>
              {isReasoning && !expanded ? (
                thoughtPreviewText(workEntry.detail ?? previewText, thoughtFallback)
              ) : threadLabel ? (
                <ThreadReadLabel label={threadLabel} linked />
              ) : (
                previewText
              )}
            </span>
            {answerPreview ? (
              <span
                className={cn(
                  "min-w-0 truncate",
                  !expanded && workEntry.questionAnswer && hasQuestionAnswer(workEntry.questionAnswer)
                    ? "text-foreground"
                    : "text-muted-foreground",
                )}
              >
                {answerPreview}
              </span>
            ) : null}
          </p>
        </div>
      }
      trailing={
        <>
          {/* First, so revealing it takes label space instead of moving the controls. */}
          {noticeMessage === null ? <TimelineRowTimestamp createdAt={workEntry.createdAt} /> : null}
          {createdThread ? (
            <button
              type="button"
              className="shrink-0 rounded-sm text-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              aria-label={createdThread.title != null ? `Open ${createdThread.title}` : "Open created thread"}
              onClick={(event) => {
                event.stopPropagation();
                ctx.onOpenThread(createdThread.targetThreadId);
              }}
              onKeyDown={stopRowToggle}
            >
              Open chat
            </button>
          ) : null}
          {notifiedSubagentThreadId ? (
            <InlineButton
              aria-label="Open subagent thread"
              onClick={(event) => {
                event.stopPropagation();
                ctx.onOpenThread(notifiedSubagentThreadId);
              }}
              onKeyDown={stopRowToggle}
            >
              Open subagent
            </InlineButton>
          ) : null}
          {showFailedIndicator && !showDestructiveRowStyle && !toolIconAcceptsTint(entryToolIcon) ? (
            <XIcon aria-hidden className={cn("size-3 shrink-0", failedToolIconClassName)} />
          ) : null}
          {canExpandProjectedItem ? (
            <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden>
              <ChevronRightIcon
                className={cn("size-3 shrink-0 text-icon-muted opacity-70 transition-transform duration-200", expanded && "rotate-90")}
              />
            </span>
          ) : null}
        </>
      }
    >
      {expanded && workEntry.questionAnswer ? <QuestionAnswerHistory answer={workEntry.questionAnswer} /> : null}
      {expanded && isReasoning ? <ReasoningTraceContent entries={[workEntry]} /> : null}
      {expanded &&
      !isReasoning &&
      !workEntry.questionAnswer &&
      canExpandProjectedItem &&
      (expandedBody || plainOutputFetches || (workEntry.projectedItem && plainOutput === undefined)) ? (
        <WorkLogDetails kind="panel">
          {workEntry.projectedItem && plainOutput === undefined ? (
            <V2ItemInspector projectedItem={workEntry.projectedItem} workspaceRoot={workspaceRoot} />
          ) : (
            <>
              {expandedBody ? <pre className={toolCallExpandedBodyClassName}>{expandedBody}</pre> : null}
              {plainOutputFetches && workEntry.projectedItem ? <FetchedToolOutput projectedItem={workEntry.projectedItem} /> : null}
            </>
          )}
        </WorkLogDetails>
      ) : null}
    </WorkLogRow>
  );
}

function getQuestionAnswerText(value: unknown): string {
  // Answers holding context chips are stored in provider form.
  if (typeof value === "string") return composerContextProviderTextForDisplay(value);
  if (Array.isArray(value)) return value.map(getQuestionAnswerText).filter(Boolean).join(", ");
  if (value !== null && typeof value === "object" && "answers" in value) return getQuestionAnswerText(value.answers);
  return "";
}

function getQuestionTextPreview(answer: UserInputAttachmentAnswerPayload): string {
  return Object.values(answer.questionTextById ?? {})
    .map((text) => text.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(" · ");
}

function getQuestionAnswerPreview(answer: UserInputAttachmentAnswerPayload): string {
  const answers = Object.values(answer.answers).map(getQuestionAnswerText).filter(Boolean);
  const attachments = Object.values(answer.attachmentsByQuestionId)
    .flat()
    .map((attachment) => attachment.name);
  return (answers.length > 0 ? answers.join(" · ") : attachments.length > 0 ? attachments.join(", ") : Object.values(answer.questionTextById ?? {}).join(" · "))
    .replace(/\s+/g, " ")
    .trim();
}

function hasQuestionAnswer(answer: UserInputAttachmentAnswerPayload): boolean {
  return (
    Object.values(answer.answers).some(getQuestionAnswerText) ||
    Object.values(answer.attachmentsByQuestionId).some((attachments) => attachments.length > 0)
  );
}

/** An image or file a question was answered with; the URL is signed through assets.createUrl. */
function AnswerAttachment({ attachment }: { attachment: { readonly id: string; readonly type: string; readonly name: string } }) {
  const url = useAttachmentUrl(attachment.id);
  return (
    <a href={url} target="_blank" rel="noreferrer" className="text-sm underline">
      {attachment.type === "image" && url ? <img src={url} alt={attachment.name} className="h-20 max-w-32 rounded object-contain" /> : attachment.name}
    </a>
  );
}

function QuestionAnswerHistory({ answer }: { answer: UserInputAttachmentAnswerPayload }) {
  const questionIds = [
    ...new Set([...Object.keys(answer.questionTextById ?? {}), ...Object.keys(answer.answers), ...Object.keys(answer.attachmentsByQuestionId)]),
  ];
  return (
    <div className="ms-7 mt-2 space-y-2" onClick={stopRowToggle}>
      {questionIds.map((questionId) => {
        const question = answer.questionTextById?.[questionId];
        const answerText = getQuestionAnswerText(answer.answers[questionId]);
        return (
          <div key={questionId} className="space-y-1">
            {question ? <p className="whitespace-pre-wrap text-sm text-muted-foreground">{question}</p> : null}
            {answerText ? <p className="ms-3 whitespace-pre-wrap text-sm text-muted-foreground">{answerText}</p> : null}
            <div className="flex flex-wrap gap-2">
              {(answer.attachmentsByQuestionId[questionId] ?? []).map((attachment) => (
                <AnswerAttachment key={attachment.id} attachment={attachment} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
