// Ports T3 web's chat/ChatComposer.tsx form: the banner dock with the pending question, the main
// surface (body padding, attachment row, prompt editor), the footer (attach, model picker,
// permissions chip, primary actions) and paste/drop intake. Tiptap becomes a plain auto-growing
// <textarea> with the editor's classes; Enter sends, Shift+Enter is a newline, Cmd/Ctrl+Enter
// sends the alternate way (queue instead of steer). Used by Composer and DraftComposer.
import { useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent, type KeyboardEvent } from "react";
import type { ChatImageAttachment, ModelSelection, RuntimeMode, RuntimeRequestId, ServerConfig } from "@t3tools/contracts";
import { ATTACHMENT_ONLY_BOOTSTRAP_PROMPT } from "@t3tools/shared/composerContextReferences";
import type { PendingUserInput } from "~/session-logic";
import { cn } from "../lib/cn.ts";
import { ComposerAttachButton, ComposerAttachmentMediaRow } from "./AttachmentStrip.tsx";
import { ComposerSurface } from "./ComposerSurface.tsx";
import { ModelPicker } from "./ModelPicker.tsx";
import { ComposerBannerDrawer, PendingUserInputPanel } from "./PendingUserInputPanel.tsx";
import { buildAnswers, deriveProgress, seedDrafts, setCustomAnswer, toggleOption, type Answer, type DraftAnswer } from "./pendingUserInput.ts";
import { ComposerFooterModeControls } from "./Permissions.tsx";
import { ComposerPrimaryActions, isMac, resolveDispatchMode, useAlternateModifier, type FollowUp } from "./PrimaryActions.tsx";
import { useComposerImages } from "./useComposerImages.ts";

export const DEFAULT_COMPOSER_PLACEHOLDER = "Ask anything. @ files, $ skills, / commands";

export interface ComposerSendInput {
  readonly text: string;
  readonly attachments: ReadonlyArray<ChatImageAttachment>;
  /** "auto" when no run is active; otherwise steer into it or queue behind it. */
  readonly mode: "auto" | FollowUp;
}

export interface ComposerRunState {
  readonly isRunning: boolean;
  readonly canInterrupt: boolean;
  readonly runId: string | null;
  readonly followUp: FollowUp;
  readonly canSteer: boolean;
}

const IDLE_RUN: ComposerRunState = { isRunning: false, canInterrupt: false, runId: null, followUp: "steer", canSteer: true };
const NO_INPUTS: ReadonlyArray<PendingUserInput> = [];

export interface ChatComposerProps {
  readonly ariaLabel: string;
  readonly serverConfig: ServerConfig | null;
  readonly selection: ModelSelection | null;
  readonly onSelectionChange: (selection: ModelSelection) => void;
  readonly runtimeMode: RuntimeMode;
  readonly runtimeModes: ReadonlyArray<RuntimeMode>;
  /** T3 shows the footer permissions chip only while the mode differs from the default. */
  readonly showPermissionsChip: boolean;
  readonly onRuntimeModeChange: (mode: RuntimeMode) => void;
  readonly run?: ComposerRunState;
  readonly pendingUserInputs?: ReadonlyArray<PendingUserInput>;
  /** Set while approvals wait: a send declines them to redirect the agent. */
  readonly approvalPlaceholder?: string | null;
  readonly sendDisabledReason?: string | null;
  readonly autoFocus?: boolean;
  /** Rejects to put the draft back. */
  readonly onSend: (input: ComposerSendInput) => Promise<void>;
  readonly onInterrupt?: () => void;
  readonly onRespond?: (requestId: RuntimeRequestId, answers: Record<string, Answer>) => Promise<void>;
  readonly onDismissQuestion?: (requestId: RuntimeRequestId) => void;
}

interface QuestionState {
  readonly requestId: RuntimeRequestId;
  readonly answers: Record<string, DraftAnswer>;
  readonly index: number;
}

export function ChatComposer(props: ChatComposerProps) {
  const run = props.run ?? IDLE_RUN;
  const pendingUserInputs = props.pendingUserInputs ?? NO_INPUTS;
  const [prompt, setPrompt] = useState("");
  const [isSendBusy, setIsSendBusy] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [respondingId, setRespondingId] = useState<RuntimeRequestId | null>(null);
  const images = useComposerImages();
  const alternateHeld = useAlternateModifier();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // The active question's draft answers, reset when another request takes its place.
  const activePending = pendingUserInputs[0] ?? null;
  const [questionState, setQuestionState] = useState<QuestionState | null>(null);
  const question =
    activePending === null
      ? null
      : questionState?.requestId === activePending.requestId
        ? questionState
        : { requestId: activePending.requestId, answers: seedDrafts(activePending.questions), index: 0 };
  const progress = activePending && question ? deriveProgress(activePending.questions, question.answers, question.index) : null;
  const activeQuestion = progress?.activeQuestion ?? null;
  const isChoiceOnly = activeQuestion?.allowCustomAnswer === false;
  const isResponding = activePending !== null && respondingId === activePending.requestId;
  const updateQuestion = (next: Partial<Omit<QuestionState, "requestId">>) => {
    if (question) setQuestionState({ ...question, ...next });
  };

  const respond = async () => {
    if (!activePending || !question || !props.onRespond) return;
    const answers = buildAnswers(activePending.questions, question.answers);
    if (!answers) return;
    setRespondingId(activePending.requestId);
    try {
      await props.onRespond(activePending.requestId, answers);
    } catch (cause) {
      setSendError(cause instanceof Error ? cause.message : "Failed to submit answer.");
    } finally {
      setRespondingId(null);
    }
  };
  const advance = () => {
    if (!progress || !question || isResponding) return;
    if (!progress.isLastQuestion) {
      if (progress.canAdvance) updateQuestion({ index: progress.questionIndex + 1 });
      return;
    }
    if (progress.isComplete) void respond();
  };

  const hasSendableContent = prompt.trim().length > 0 || images.images.length > 0;

  const submit = async (alternate: boolean) => {
    if (progress) {
      advance();
      return;
    }
    if (isSendBusy || props.sendDisabledReason) return;
    const text = prompt.trim();
    const uploaded = images.uploaded();
    if ("blocked" in uploaded) {
      images.setError(uploaded.blocked);
      return;
    }
    if (text.length === 0 && uploaded.attachments.length === 0) return;
    const mode = resolveDispatchMode({ running: run.isRunning, alternate, followUp: run.followUp, canSteer: run.canSteer });
    const snapshot = images.images;
    setIsSendBusy(true);
    setSendError(null);
    images.setError(null);
    setPrompt("");
    images.clear();
    try {
      await props.onSend({ text: text || ATTACHMENT_ONLY_BOOTSTRAP_PROMPT, attachments: uploaded.attachments, mode });
    } catch (cause) {
      setPrompt((current) => (current.trim() ? `${current}\n\n${text}` : text));
      images.restore(snapshot);
      setSendError(cause instanceof Error ? cause.message : "Failed to send message.");
    } finally {
      setIsSendBusy(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void submit(isMac ? event.metaKey : event.ctrlKey);
  };

  const imageFiles = (list: FileList | null | undefined) => Array.from(list ?? []).filter((file) => file.type.startsWith("image/"));
  const canAttach = progress === null;
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = imageFiles(event.clipboardData.files);
    if (files.length === 0 || !canAttach) return;
    event.preventDefault();
    images.add(files);
  };
  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");
  const onDragOver = (event: DragEvent<HTMLFormElement>) => {
    if (!hasFiles(event) || !canAttach) return;
    event.preventDefault();
    if (!isDragOver) setIsDragOver(true);
  };
  const onDragLeave = (event: DragEvent<HTMLFormElement>) => {
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    setIsDragOver(false);
  };
  const onDrop = (event: DragEvent<HTMLFormElement>) => {
    if (!hasFiles(event) || !canAttach) return;
    event.preventDefault();
    setIsDragOver(false);
    images.add(Array.from(event.dataTransfer.files));
    textareaRef.current?.focus();
  };

  const placeholder = props.approvalPlaceholder
    ? props.approvalPlaceholder
    : activeQuestion
      ? isChoiceOnly
        ? "Choose an option above"
        : activeQuestion.options.length === 0
          ? "Type your answer"
          : "Type your own answer, or leave this blank to use the selected option"
      : DEFAULT_COMPOSER_PLACEHOLDER;

  const error = sendError ?? images.error;

  return (
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void submit(alternateHeld);
      }}
      onDragEnter={onDragOver}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className="mx-auto w-full min-w-0 max-w-(--chat-content-max-width)"
      data-chat-composer-form="true"
    >
      {activePending && question ? (
        <ComposerBannerDrawer>
          <PendingUserInputPanel
            prompt={activePending}
            disabled={false}
            isResponding={isResponding}
            answers={question.answers}
            questionIndex={question.index}
            onToggleOption={(questionId, optionValue) => {
              const q = activePending.questions.find((entry) => entry.id === questionId);
              if (q) updateQuestion({ answers: { ...question.answers, [questionId]: toggleOption(q, question.answers[questionId], optionValue) } });
            }}
            onAdvance={advance}
            onDismiss={(requestId) => props.onDismissQuestion?.(requestId)}
          />
        </ComposerBannerDrawer>
      ) : null}
      <div className="relative">
        <ComposerSurface.Main>
          <div
            data-chat-composer-surface="true"
            className={cn("rounded-2xl transition-[background-color] duration-200", isDragOver ? "bg-accent/45 ring-1 ring-primary/70 ring-inset" : null)}
          >
            <div data-chat-composer-body="true" className="relative px-4 pt-3.5 pb-2 sm:pt-4">
              {canAttach ? <ComposerAttachmentMediaRow images={images} /> : null}
              <div className="relative grid grid-cols-[minmax(0,1fr)] font-(family-name:--font-composer,var(--font-sans)) text-(length:--font-size-prompt,var(--text-sm))">
                <textarea
                  ref={textareaRef}
                  data-testid="composer-editor"
                  aria-label={props.ariaLabel}
                  autoFocus={props.autoFocus}
                  rows={2}
                  value={activeQuestion ? (progress?.customAnswer ?? "") : prompt}
                  placeholder={placeholder}
                  disabled={isChoiceOnly || isResponding}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (activeQuestion && question) {
                      updateQuestion({ answers: { ...question.answers, [activeQuestion.id]: setCustomAnswer(activeQuestion, question.answers[activeQuestion.id], value) } });
                    } else {
                      setPrompt(value);
                    }
                  }}
                  onKeyDown={onKeyDown}
                  onPaste={onPaste}
                  className="composer-tiptap -m-1 block max-h-52 min-h-[calc(2lh+--spacing(2))] resize-none overflow-y-auto whitespace-pre-wrap wrap-break-word bg-transparent p-1 text-foreground leading-relaxed [field-sizing:content] placeholder:text-placeholder focus:outline-none disabled:cursor-not-allowed"
                />
              </div>
            </div>
            {error ? (
              <p role="alert" className="px-3 pb-2 text-destructive text-xs sm:px-4">
                {error}
              </p>
            ) : null}
            <div data-chat-composer-footer="true" className={cn("flex min-w-0 flex-nowrap items-center overflow-visible px-2 pb-2", activePending && "pt-2")}>
              {canAttach ? (
                <div className="me-2">
                  <ComposerAttachButton
                    onFiles={(files) => {
                      images.add(files);
                      textareaRef.current?.focus();
                    }}
                  />
                </div>
              ) : null}
              <div data-chat-composer-actions="right" className="flex min-w-0 flex-1 flex-nowrap items-center justify-end gap-2">
                <div data-chat-composer-footer-controls="true" className="relative flex min-w-0 flex-1 items-center justify-end gap-0.5">
                  <ModelPicker
                    serverConfig={props.serverConfig}
                    selection={props.selection}
                    onSelectionChange={props.onSelectionChange}
                    runtimeMode={props.runtimeMode}
                    runtimeModes={props.runtimeModes}
                    onRuntimeModeChange={props.onRuntimeModeChange}
                    disabled={props.serverConfig === null || isSendBusy}
                  />
                  {props.showPermissionsChip ? (
                    <ComposerFooterModeControls runtimeMode={props.runtimeMode} modes={props.runtimeModes} onRuntimeModeChange={props.onRuntimeModeChange} emphasized />
                  ) : null}
                </div>
                <ComposerPrimaryActions
                  pendingAction={
                    progress
                      ? {
                          questionIndex: progress.questionIndex,
                          isLastQuestion: progress.isLastQuestion,
                          canAdvance: progress.canAdvance,
                          isResponding,
                          isComplete: progress.isComplete,
                        }
                      : null
                  }
                  isRunning={run.isRunning}
                  canInterrupt={run.canInterrupt}
                  runId={run.runId}
                  followUp={run.followUp}
                  canSteer={run.canSteer}
                  alternateHeld={alternateHeld}
                  isSendBusy={isSendBusy}
                  sendDisabledReason={props.sendDisabledReason ?? null}
                  hasSendableContent={hasSendableContent}
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submit(isMac ? event.metaKey : event.ctrlKey);
                  }}
                  onPreviousPendingQuestion={() => progress && updateQuestion({ index: Math.max(0, progress.questionIndex - 1) })}
                  onInterrupt={() => props.onInterrupt?.()}
                />
              </div>
            </div>
          </div>
        </ComposerSurface.Main>
      </div>
    </form>
  );
}
