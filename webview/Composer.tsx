// Prompt box at the bottom of the chat. Idle threads get a Send button; while a turn runs the
// user picks how the prompt is delivered (steer, queue, ...) and can stop the run.

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { SendMode } from "../src/protocol.ts";
import { Icon } from "./icons.tsx";
import { useDraft } from "./vscode.ts";

export const COMPOSER_INPUT_ID = "composer-input";

type RunningMode = Exclude<SendMode, "auto">;

const RUNNING_MODES: readonly { readonly mode: RunningMode; readonly label: string; readonly hint: string }[] = [
  { mode: "steer", label: "Steer", hint: "Add to the running turn now" },
  { mode: "queue", label: "Queue", hint: "Send after the current turn ends" },
  { mode: "startNow", label: "Start now", hint: "Interrupt and start a new turn" },
  { mode: "restart", label: "Restart", hint: "Stop, then rerun with this prompt" },
];

const IDLE_PLACEHOLDER = "Ask the agent.  Enter to send, Shift+Enter for a new line";

interface ComposerProps {
  /** Thread id, or "new" for the launch form; keys the persisted draft. */
  readonly draftKey: string;
  readonly online: boolean;
  readonly running: boolean;
  readonly modelLabel: string;
  readonly runtimeLabel: string;
  /** False when the launch form is missing a project or model. */
  readonly ready?: boolean;
  readonly onSend: (text: string, mode: SendMode) => void;
  readonly onStop?: () => void;
}

export function Composer({ draftKey, online, running, modelLabel, runtimeLabel, ready = true, onSend, onStop }: ComposerProps) {
  const [draft, setDraft] = useDraft(draftKey);
  const [mode, setMode] = useState<RunningMode>("steer");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const canSend = online && ready && draft.trim() !== "";
  const current = RUNNING_MODES.find((option) => option.mode === mode);

  // Autosize: grow with content up to the CSS max-height, then scroll.
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
  }, [draft]);

  const submit = () => {
    if (!canSend) return;
    onSend(draft.trim(), running ? mode : "auto");
    setDraft("");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };

  const placeholder = !online ? "Reconnect to send" : running ? (current?.hint ?? IDLE_PLACEHOLDER) : IDLE_PLACEHOLDER;

  return (
    <div className="composer-wrap">
      <div className={online ? "composer" : "composer is-disabled"}>
        <textarea
          id={COMPOSER_INPUT_ID}
          ref={inputRef}
          rows={1}
          value={draft}
          placeholder={placeholder}
          aria-label="Message the agent"
          disabled={!online}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="composer-bar">
          <span className="muted truncate">{modelLabel}</span>
          <span className="muted truncate">{runtimeLabel}</span>
          <span className="spacer" />
          {running ? (
            <>
              <SendModePicker
                mode={mode}
                onChange={(next) => {
                  setMode(next);
                  inputRef.current?.focus();
                }}
              />
              {draft.trim() !== "" && (
                <button type="button" className="icon-button" aria-label="Send" title="Send" disabled={!canSend} onClick={submit}>
                  <Icon name="paper-plane-right" />
                </button>
              )}
              <button type="button" className="btn btn-danger" disabled={!online} onClick={onStop}>
                <Icon name="stop-circle" />
                Stop
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-primary" disabled={!canSend} onClick={submit}>
              <Icon name="paper-plane-right" />
              Send
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Button showing the delivery mode, with a menu above it. Escape or an outside click closes it. */
function SendModePicker({ mode, onChange }: { readonly mode: RunningMode; readonly onChange: (mode: RunningMode) => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const label = RUNNING_MODES.find((option) => option.mode === mode)?.label ?? "Steer";

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="mode-picker" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="text-button info"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {label}
        <Icon name="caret-down" />
      </button>
      {open && (
        <div className="menu" role="menu" aria-label="Send mode">
          {RUNNING_MODES.map((option) => (
            <button
              key={option.mode}
              type="button"
              role="menuitemradio"
              aria-checked={option.mode === mode}
              className="menu-row"
              autoFocus={option.mode === mode}
              onClick={() => {
                setOpen(false);
                onChange(option.mode);
              }}
            >
              <span className="menu-check">{option.mode === mode && <Icon name="check" />}</span>
              <span>
                <span className="menu-label">{option.label}</span>
                <span className="menu-hint">{option.hint}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
