// Ports T3 web's chat/ComposerPendingUserInputPanel.tsx and the ComposerBanner pieces it sits in
// (chat/ComposerBanner.tsx: Attachment, Root, Row, Content, Actions, Count, ToggleIcon, Dismiss).
// The question renders as plain text; T3 renders it with ChatMarkdown.
import { useEffect, useRef, useState, type ReactNode, useLayoutEffect } from "react";
import type { RuntimeRequestId } from "@t3tools/contracts";
import { ChevronDownIcon, XIcon } from "lucide-react";
import type { PendingUserInput } from "~/session-logic";
import { cn } from "../lib/cn.ts";
import { deriveProgress, type DraftAnswer } from "./pendingUserInput.ts";
import { buttonClassName, CheckboxMark, Kbd } from "./ui.tsx";

const SURFACE = cn(
  "[--chat-composer-attached-surface:var(--chat-composer-glass-surface,var(--card))] dark:[--chat-composer-attached-surface:var(--chat-composer-glass-surface,var(--surface-raised))] [html[data-theme-id]_&]:[--chat-composer-attached-surface:var(--app-theme-surface-raised)]",
  "[--chat-composer-attached-outline:var(--chat-composer-outline,color-mix(in_srgb,var(--contrast-foreground)_8%,transparent))] dark:[--chat-composer-attached-outline:var(--chat-composer-outline,color-mix(in_srgb,var(--color-white)_5%,transparent))]",
  "relative isolate border-0 bg-transparent shadow-none [--chat-composer-attached-tint:transparent]",
  "[--chat-composer-attachment-overlap:calc(1rem+1px)] before:rounded-t-2xl before:mask-t-from-transparent before:mask-t-from-4 before:mask-t-to-black before:mask-t-to-4",
  "before:pointer-events-none before:absolute before:inset-0 before:-z-1 before:border before:border-(--chat-composer-attached-outline)",
  "before:bg-(--chat-composer-attached-surface)/(--glass-opacity) before:bg-linear-to-b before:from-(--chat-composer-attached-tint) before:to-(--chat-composer-attached-tint) before:backdrop-blur-(--glass-blur) before:backdrop-saturate-(--glass-saturation)",
  "before:shadow-composer dark:before:shadow-composer-dark dark:supports-[(backdrop-filter:blur(1px))_or_(-webkit-backdrop-filter:blur(1px))]:before:bg-composer-seam-above",
  "not-supports-[((backdrop-filter:blur(1px))_or_(-webkit-backdrop-filter:blur(1px)))]:before:bg-(--chat-composer-attached-surface)",
);

/** ComposerBanner.Attachment + Root: the drawer that tucks under the top of the composer card. */
export function ComposerBannerDrawer({ children }: { children: ReactNode }) {
  return (
    <div data-slot="composer-banner-attachment" className="mx-auto -mb-[calc(1rem+1px)] w-[calc(100%-2*var(--chat-composer-drawer-inset))]">
      <div
        data-composer-banner-surface="attached"
        data-chat-composer-top-drawer="true"
        className={cn(
          SURFACE,
          "@container min-w-0 px-1 py-(--composer-banner-padding-block) text-xs/4 after:block after:h-(--chat-composer-attachment-overlap) [--composer-banner-icon-column:--spacing(7)] [--composer-banner-padding-block:--spacing(1)] sm:[--composer-banner-icon-column:--spacing(6)]",
        )}
      >
        {children}
      </div>
    </div>
  );
}

export function PendingUserInputPanel({
  prompt,
  disabled,
  isResponding,
  answers,
  questionIndex,
  onToggleOption,
  onAdvance,
  onDismiss,
}: {
  prompt: PendingUserInput;
  disabled: boolean;
  isResponding: boolean;
  answers: Record<string, DraftAnswer>;
  questionIndex: number;
  onToggleOption: (questionId: string, optionValue: string) => void;
  onAdvance: () => void;
  onDismiss: (requestId: RuntimeRequestId) => void;
}) {
  const canRespond = prompt.responseCapability !== "not_resumable";
  const responseDisabled = disabled || isResponding || !canRespond;
  const [collapsedQuestionId, setCollapsedQuestionId] = useState<string | null>(null);
  const autoAdvanceRef = useRef<number | null>(null);
  const progress = deriveProgress(prompt.questions, answers, questionIndex);
  const activeQuestion = progress.activeQuestion;
  const customAnswerActive = progress.customAnswer.trim().length > 0;
  const selectedValues = new Set(progress.selectedOptionValues);
  const isCollapsed = collapsedQuestionId !== null && collapsedQuestionId === activeQuestion?.id;
  const onAdvanceRef = useRef(onAdvance);
  useLayoutEffect(() => {
    onAdvanceRef.current = onAdvance;
  });

  useEffect(
    () => () => {
      if (autoAdvanceRef.current !== null) window.clearTimeout(autoAdvanceRef.current);
    },
    [activeQuestion?.id],
  );

  const select = (questionId: string, optionValue: string) => {
    if (responseDisabled) return;
    onToggleOption(questionId, optionValue);
    if (activeQuestion?.multiSelect) return;
    // A single-select pick advances after a beat, like T3.
    if (autoAdvanceRef.current !== null) window.clearTimeout(autoAdvanceRef.current);
    autoAdvanceRef.current = window.setTimeout(() => {
      autoAdvanceRef.current = null;
      onAdvanceRef.current();
    }, 200);
  };
  const selectRef = useRef(select);
  useLayoutEffect(() => {
    selectRef.current = select;
  });

  // Digit shortcuts pick options while focus is outside a text field.
  useEffect(() => {
    if (!activeQuestion || responseDisabled || isCollapsed) return;
    const handler = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      const digit = Number.parseInt(event.key, 10);
      const option = Number.isNaN(digit) ? undefined : activeQuestion.options[digit - 1];
      if (!option) return;
      event.preventDefault();
      selectRef.current(activeQuestion.id, option.value ?? option.label);
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [activeQuestion, responseDisabled, isCollapsed]);

  if (!activeQuestion) return null;

  return (
    <div>
      <button
        type="button"
        className="group/banner-row grid min-h-(--composer-banner-icon-column) w-full min-w-0 cursor-pointer grid-cols-[var(--composer-banner-icon-column)_minmax(0,1fr)_auto] items-center gap-x-1 rounded-xl px-4 py-1.5 text-start hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2"
        title={isCollapsed ? "Show the question and its options" : "Hide the question and its options"}
        aria-expanded={!isCollapsed}
        onClick={() => setCollapsedQuestionId(isCollapsed ? null : activeQuestion.id)}
      >
        <span className="col-[1/3] row-start-1 flex min-w-0 items-center gap-1 ps-2 sm:ps-1.5">
          <span className={cn("min-w-0 truncate text-muted-foreground", isCollapsed && "max-w-1/2")}>{activeQuestion.header}</span>
          {isCollapsed ? (
            <>
              <span aria-hidden className="mx-0 inline-block flex-none text-muted-foreground/40">
                ·
              </span>
              <span className="min-w-0 flex-1 truncate text-left text-secondary-label">{activeQuestion.question}</span>
            </>
          ) : null}
        </span>
        <span className="col-start-3 row-start-1 flex flex-wrap items-center justify-end gap-0">
          {prompt.questions.length > 1 ? (
            <span className="inline-flex min-w-(--composer-banner-icon-column,1em) flex-none justify-center font-medium text-muted-foreground tabular-nums">
              {questionIndex + 1}/{prompt.questions.length}
            </span>
          ) : null}
          <span aria-hidden className={buttonClassName("ghost", "icon-xs", "pointer-events-none")}>
            <ChevronDownIcon className={cn("size-3.5", isCollapsed && "rotate-180")} />
          </span>
          {prompt.dismissible ? (
            <span
              role="button"
              tabIndex={0}
              aria-label="Dismiss question without answering"
              title="Dismiss question without answering"
              aria-disabled={isResponding || undefined}
              className={buttonClassName("ghost", "icon-xs")}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                if (!isResponding) onDismiss(prompt.requestId);
              }}
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                event.stopPropagation();
                if (!isResponding) onDismiss(prompt.requestId);
              }}
            >
              <XIcon className="size-3.5" />
            </span>
          ) : null}
        </span>
      </button>
      {isCollapsed ? null : (
        <div className="max-h-[min(24rem,40dvh)] overflow-y-auto">
          <div className="min-w-0 ps-6 pe-4 pb-1 wrap-anywhere sm:ps-5.5">
            <div className="chat-markdown whitespace-pre-wrap pt-0.5 text-left text-foreground/85">{activeQuestion.question}</div>
            <div className="-ms-2 mt-1.5 sm:-ms-1.5">
              {activeQuestion.options.map((option, index) => {
                const value = option.value ?? option.label;
                const isSelected = !customAnswerActive && selectedValues.has(value);
                return (
                  <div key={`${activeQuestion.id}:${value}`}>
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      disabled={disabled || isResponding}
                      onClick={() => select(activeQuestion.id, value)}
                      className={cn(
                        "group flex w-full items-start gap-2.5 rounded-md bg-transparent py-1.5 ps-2 text-left outline-none transition-colors duration-150 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary/25 sm:ps-1.5",
                        isSelected ? "text-foreground" : "text-foreground/70 hover:bg-muted/30",
                        disabled || isResponding ? "cursor-not-allowed opacity-50" : "cursor-pointer",
                      )}
                    >
                      <span className="pointer-events-none flex h-5 shrink-0 items-center">
                        {activeQuestion.multiSelect ? <CheckboxMark checked={isSelected} /> : <OptionRadio checked={isSelected} />}
                      </span>
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="font-medium text-sm">{option.label}</span>
                        {option.description && option.description !== option.label ? (
                          <span className="text-2xs text-secondary-label">{option.description}</span>
                        ) : null}
                      </div>
                      {index < 9 ? (
                        <span className="flex h-5 w-7 shrink-0 items-center justify-center sm:w-6">
                          <Kbd>{index + 1}</Kbd>
                        </span>
                      ) : null}
                    </button>
                    {option.preview ? <div className="whitespace-pre-wrap ps-9 pe-2 pb-1.5 text-foreground/70 text-xs sm:ps-8">{option.preview}</div> : null}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Drawn like ui/radio-group's Radio, as T3 does.
function OptionRadio({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-flex size-4.5 shrink-0 items-center justify-center rounded-full border border-foreground/55 bg-background not-dark:bg-clip-padding sm:size-4 dark:bg-input/32",
        checked ? "shadow-none" : "shadow-xs/5",
      )}
    >
      {checked ? (
        <span className="-inset-px absolute flex items-center justify-center rounded-full bg-primary before:size-2 before:rounded-full before:bg-primary-foreground sm:before:size-1.5" />
      ) : null}
    </span>
  );
}
