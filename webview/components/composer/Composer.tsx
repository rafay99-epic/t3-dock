// The composer under an open thread. Idle: Enter sends. While a run is active: Enter steers it,
// Cmd/Ctrl+Enter queues a follow-up, and Stop ends the run. Queued messages show above as dashed bubbles
// you can edit or cancel. Permission mode and plan mode apply to the thread right away.
import { useEffect, useRef, useState } from "react";
import type { ThreadHeaderView } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { ComposerBox } from "./ComposerBox.tsx";
import { useModelCatalog } from "./events.ts";
import { PlanToggle, RuntimeModeSelect } from "./controls.tsx";
import type { SendMode } from "./logic.ts";
import { useDraft, type Draft } from "./useDraft.ts";

const MOD = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";

export function Composer({ header }: { header: ThreadHeaderView }) {
  // A fresh draft per thread.
  return <ThreadComposer key={header.id} header={header} />;
}

function ThreadComposer({ header }: { header: ThreadHeaderView }) {
  useModelCatalog();
  const draft = useDraft();
  if (header.readOnly) return <p className="composer-readonly">Provider subagents can't be messaged.</p>;

  const running = header.running;
  const submit = (mode: SendMode) => draft.submit(({ clientId, text, images, contexts }) => ({ type: "send", clientId, mode, text, images, contexts }));
  const plan = header.interactionMode === "plan";

  return (
    <div className="composer">
      {header.queued.length > 0 ? (
        <ul className="composer-queued" aria-label="Queued messages">
          {header.queued.map((q) => (
            <QueuedBubble key={q.id} runId={q.id} text={q.text} />
          ))}
        </ul>
      ) : null}
      <ComposerBox
        draft={draft}
        running={running}
        placeholder={running ? `Steer, or ${MOD}Enter to queue` : "Message"}
        onSubmit={submit}
        currentThreadId={header.id}
        controls={
          <>
            <RuntimeModeSelect value={header.runtimeMode} onChange={(runtimeMode) => send({ type: "setRuntimeMode", runtimeMode })} />
            <PlanToggle on={plan} onToggle={() => send({ type: "setInteractionMode", interactionMode: plan ? "default" : "plan" })} />
          </>
        }
        actions={<RunActions running={running} draft={draft} onSubmit={submit} />}
      />
    </div>
  );
}

/** Right of the footer: queue and stop while a run is active, send (or steer) when there's something to send. */
function RunActions({ running, draft, onSubmit }: { running: boolean; draft: Draft; onSubmit: (mode: SendMode) => void }) {
  const canSend = draft.hasContent && !draft.busy && !draft.uploading;
  return (
    <>
      {running && draft.hasContent ? (
        <button type="button" className="icon" title={`Queue after this run (${MOD}Enter)`} aria-label="Queue" disabled={!canSend} onClick={() => onSubmit("queue")}>
          <i className="codicon codicon-list-ordered" />
        </button>
      ) : null}
      {running ? (
        <button type="button" className="icon composer-stop" title="Stop the run" aria-label="Stop" onClick={() => send({ type: "stop" })}>
          <i className="codicon codicon-debug-stop" />
        </button>
      ) : null}
      {!running || draft.hasContent ? (
        <button type="button" className="composer-send" title={running ? "Steer (Enter)" : "Send (Enter)"} aria-label={running ? "Steer" : "Send"} disabled={!canSend} onClick={() => onSubmit(running ? "steer" : "send")}>
          <i className="codicon codicon-arrow-up" />
        </button>
      ) : null}
    </>
  );
}

/** A message waiting behind the active run: edit it in place or cancel it. */
function QueuedBubble({ runId, text }: { runId: string; text: string }) {
  const [editing, setEditing] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const isEditing = editing !== null;
  // Editing starts from a click on Edit; take the caret there.
  useEffect(() => {
    if (isEditing) input.current?.focus();
  }, [isEditing]);
  const save = () => {
    if (editing !== null && editing.trim() && editing !== text) send({ type: "editQueued", runId, text: editing });
    setEditing(null);
  };
  return (
    <li className="composer-queued-item">
      <i className="codicon codicon-clock" aria-hidden />
      {editing === null ? (
        <span className="text">{text}</span>
      ) : (
        <textarea
          ref={input}
          aria-label="Edit queued message"
          value={editing}
          onChange={(e) => setEditing(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              save();
            }
            if (e.key === "Escape") setEditing(null);
          }}
        />
      )}
      <button type="button" className="icon" aria-label="Edit queued message" title="Edit" onClick={() => setEditing(text)}>
        <i className="codicon codicon-edit" />
      </button>
      <button type="button" className="icon" aria-label="Cancel queued message" title="Cancel" onClick={() => send({ type: "cancelQueued", runId })}>
        <i className="codicon codicon-close" />
      </button>
    </li>
  );
}
