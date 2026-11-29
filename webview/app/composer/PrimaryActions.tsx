// Ports T3 web's chat/ComposerPrimaryActions.tsx: send (up arrow), steer and queue icons while a run
// is active, Stop with its pending/landed phases, and the pending-question Previous/Next/Submit pill.
// T3's spinner is replaced by a still icon (no repainting animations in the editor).
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { CornerUpRightIcon, ListPlusIcon, LoaderCircleIcon } from "lucide-react";
import { cn } from "../lib/cn.ts";
import { buttonClassName } from "./ui.tsx";

export interface PendingActionState {
  readonly questionIndex: number;
  readonly isLastQuestion: boolean;
  readonly canAdvance: boolean;
  readonly isResponding: boolean;
  readonly isComplete: boolean;
}

export type FollowUp = "queue" | "steer";

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** composer-dispatch resolveComposerDispatchMode: what a send does while a run is active. */
export function resolveDispatchMode(input: { running: boolean; alternate: boolean; followUp: FollowUp; canSteer: boolean }): "auto" | FollowUp {
  if (!input.running) return "auto";
  if (!input.canSteer) return "queue";
  if (input.alternate) return input.followUp === "queue" ? "steer" : "queue";
  return input.followUp;
}

/** shortcutModifierState: whether Cmd (Ctrl elsewhere) is held, so the icon previews the alternate send. */
export function useAlternateModifier(): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const update = (event: KeyboardEvent) => setHeld(isMac ? event.metaKey : event.ctrlKey);
    const clear = () => setHeld(false);
    window.addEventListener("keydown", update);
    window.addEventListener("keyup", update);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", update);
      window.removeEventListener("keyup", update);
      window.removeEventListener("blur", clear);
    };
  }, []);
  return held;
}

const STOP_PENDING_MAX_MS = 10_000;
const STOP_LANDED_CLICK_GUARD_MS = 500;

const messageActionPillClassName =
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-message-action font-medium text-base text-message-action-foreground shadow-xs shadow-message-action/24 outline-none hover:bg-message-action-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-64 disabled:shadow-none sm:text-sm";

type StopPhase = "pending" | "timedOut" | "landed" | null;

function useStopPhase(runId: string | null, canInterrupt: boolean) {
  const [stopPhase, setStopPhase] = useState<StopPhase>(null);
  const [stopRunId, setStopRunId] = useState(runId);
  if (runId !== null && stopRunId !== runId) {
    setStopRunId(runId);
    setStopPhase(null);
  } else if ((stopPhase === "pending" || stopPhase === "timedOut") && !canInterrupt) {
    setStopPhase("landed");
  } else if (stopPhase === "landed" && canInterrupt) {
    setStopPhase(null);
  }
  useEffect(() => {
    if (stopPhase === "pending") {
      const timeout = setTimeout(() => setStopPhase("timedOut"), STOP_PENDING_MAX_MS);
      return () => clearTimeout(timeout);
    }
    if (stopPhase === "landed") {
      const timeout = setTimeout(() => setStopPhase(null), STOP_LANDED_CLICK_GUARD_MS);
      return () => clearTimeout(timeout);
    }
  }, [stopPhase]);
  return [stopPhase, setStopPhase] as const;
}

function StopButton({ stopPhase, insidePendingAction, onStop }: { stopPhase: StopPhase; insidePendingAction: boolean; onStop: () => void }) {
  return (
    <button
      type="button"
      className={cn(
        "flex shrink-0 cursor-pointer items-center justify-center rounded-full bg-destructive/90 text-white shadow-xs shadow-destructive/24 inset-shadow-control-highlight transition-colors duration-150 hover:bg-destructive active:inset-shadow-control-pressed active:shadow-none disabled:cursor-default disabled:opacity-64 disabled:hover:bg-destructive/90 [&_svg]:pointer-events-none",
        insidePendingAction ? "size-8 sm:size-7" : "size-8 sm:h-8 sm:w-8",
      )}
      disabled={stopPhase === "pending"}
      onClick={onStop}
      aria-label={stopPhase === "pending" ? "Stopping" : "Stop generation"}
      title={stopPhase === "pending" ? "Stopping..." : "Interrupt"}
    >
      <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
        <rect x="2" y="2" width="8" height="8" rx="1.5" />
      </svg>
    </button>
  );
}

export function ComposerPrimaryActions(props: {
  children?: ReactNode;
  pendingAction: PendingActionState | null;
  isRunning: boolean;
  canInterrupt: boolean;
  runId: string | null;
  followUp: FollowUp;
  canSteer: boolean;
  alternateHeld: boolean;
  isSendBusy: boolean;
  sendDisabledReason: string | null;
  hasSendableContent: boolean;
  onSubmit: (event: MouseEvent<HTMLButtonElement>) => void;
  onPreviousPendingQuestion: () => void;
  onInterrupt: () => void;
}) {
  const [stopPhase, setStopPhase] = useStopPhase(props.runId, props.canInterrupt);
  const stop = (insidePendingAction: boolean) => (
    <StopButton
      key="interrupt"
      stopPhase={stopPhase}
      insidePendingAction={insidePendingAction}
      onStop={() => {
        if (stopPhase === "pending") return;
        setStopPhase("pending");
        props.onInterrupt();
      }}
    />
  );
  const stopShown = props.canInterrupt || stopPhase === "pending" || stopPhase === "timedOut";

  if (props.pendingAction) {
    const pending = props.pendingAction;
    const label = pending.isResponding
      ? "Submitting..."
      : !pending.isLastQuestion
        ? "Next question"
        : pending.questionIndex > 0
          ? "Submit answers"
          : "Submit answer";
    return (
      <div className="flex items-center justify-end gap-2">
        {pending.questionIndex > 0 ? (
          <button type="button" className={buttonClassName("outline", "sm")} onClick={props.onPreviousPendingQuestion} disabled={pending.isResponding}>
            Previous
          </button>
        ) : null}
        {props.children}
        <button
          type="submit"
          className={cn(messageActionPillClassName, "h-8 px-4 sm:h-7")}
          onClick={(event) => {
            if (stopPhase === "landed") event.preventDefault();
          }}
          disabled={props.sendDisabledReason !== null || pending.isResponding || (pending.isLastQuestion ? !pending.isComplete : !pending.canAdvance)}
        >
          {label}
        </button>
        {stopShown ? stop(true) : null}
      </div>
    );
  }

  if (stopShown && !props.hasSendableContent) {
    return (
      <>
        {props.children}
        {stop(false)}
      </>
    );
  }

  const isQueuing =
    resolveDispatchMode({ running: props.isRunning, alternate: props.alternateHeld, followUp: props.followUp, canSteer: props.canSteer }) === "queue";
  const submitLabel = isQueuing ? "Queue message" : props.isRunning ? "Steer message" : "Submit message";
  const submitStatus = props.sendDisabledReason ?? (props.isSendBusy ? "Submitting message" : null);
  const modifier = isMac ? "⌘" : "Ctrl";
  const dispatchTooltip =
    props.followUp === "steer" ? `Click to steer, ${modifier}-click to queue` : `Click to queue, ${modifier}-click to steer`;
  const tooltip = submitStatus ?? (props.isRunning && props.canSteer ? dispatchTooltip : submitLabel);

  return (
    <>
      {props.children}
      <span className="inline-flex" title={tooltip}>
        <button
          type="submit"
          className="relative isolate flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-message-action text-message-action-foreground shadow-xs transition-[scale,background-color,box-shadow,color] duration-150 enabled:cursor-pointer enabled:shadow-message-action/24 enabled:inset-shadow-control-highlight hover:scale-105 hover:bg-message-action-hover active:inset-shadow-control-pressed active:shadow-none disabled:pointer-events-none disabled:bg-foreground/12 disabled:text-muted-foreground disabled:shadow-none disabled:hover:scale-100 sm:h-8 sm:w-8 [&_svg]:pointer-events-none"
          onClick={(event) => {
            if (stopPhase === "landed") {
              event.preventDefault();
              return;
            }
            props.onSubmit(event);
          }}
          disabled={props.isSendBusy || props.sendDisabledReason !== null || !props.hasSendableContent}
          aria-label={submitStatus ?? submitLabel}
          aria-busy={props.isSendBusy || undefined}
        >
          {props.isSendBusy ? (
            <LoaderCircleIcon className="size-4" aria-hidden="true" />
          ) : props.isRunning && isQueuing ? (
            <ListPlusIcon className="size-4" aria-hidden="true" />
          ) : props.isRunning ? (
            <CornerUpRightIcon className="size-4" aria-hidden="true" />
          ) : (
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path d="M7 11.5V2.5M7 2.5L3 6.5M7 2.5L11 6.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </button>
      </span>
      {stopPhase === "pending" || stopPhase === "timedOut" ? stop(false) : null}
    </>
  );
}
