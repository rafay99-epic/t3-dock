// The composer under an open thread. Idle: Enter sends. While a run is active: Enter steers it,
// Cmd/Ctrl+Enter queues a follow-up, and Stop ends the run. Queued messages show above as dashed bubbles
// you can edit or cancel. The model, permission mode and plan mode apply to the thread right away.
import { useEffect, useRef, useState } from "react";
import type { ThreadHeaderView } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { ModelChip } from "../header/ModelChip.tsx";
import { ComposerBox } from "./ComposerBox.tsx";
import { useModelCatalog } from "./events.ts";
import { PlanToggle, RuntimeModeSelect } from "./controls.tsx";
import type { SendMode } from "./logic.ts";
import { useDraft, type Draft } from "./useDraft.ts";

const MOD = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "Cmd+" : "Ctrl+";

export function Composer({ header }: { header: ThreadHeaderView }) {
  // A fresh draft per thread.
  return <ThreadComposer key={header.id} header={header} />;
}

function ThreadComposer({ header }: { header: ThreadHeaderView }) {
  useModelCatalog();
  const draft = useDraft();
  if (header.readOnly) return <ReadOnlyNote header={header} />;

  const running = header.running;
  const submit = (mode: SendMode) => draft.submit(({ clientId, text, images, contexts }) => ({ type: "send", clientId, mode, text, images, contexts }));
  const plan = header.interactionMode === "plan";

  return (
    // data-busy: Queue, Stop and Steer are all showing, so the model chip drops to its icon (composer.css).
    <div className="composer" data-busy={running && draft.hasContent ? "" : undefined}>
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
        placeholder={running ? `Steer, or ${MOD}Enter to queue` : "Message, @ a thread, $ a skill"}
        onSubmit={submit}
        currentThreadId={header.id}
        controls={
          <>
            <ModelChip header={header} />
            <RuntimeModeSelect value={header.runtimeMode} onChange={(runtimeMode) => send({ type: "setRuntimeMode", runtimeMode })} />
            <PlanToggle on={plan} onToggle={() => send({ type: "setInteractionMode", interactionMode: plan ? "default" : "plan" })} />
          </>
        }
        actions={<RunActions running={running} draft={draft} onSubmit={submit} />}
      />
    </div>
  );
}

/** In place of the composer for a provider subagent: why you can't write here, and the way to its parent. */
function ReadOnlyNote({ header }: { header: ThreadHeaderView }) {
  const parent = header.breadcrumb.at(-1);
  return (
    <div className="composer-readonly">
      <i className="codicon codicon-lock" aria-hidden />
      <span>This subagent is read-only.</span>
      {parent ? (
        <button type="button" className="link" title={parent.title} onClick={() => send({ type: "openThread", threadId: parent.id })}>
          Open parent thread
        </button>
      ) : null}
      <span className="spacer" />
      <ModelChip header={header} />
    </div>
  );
}

/**
 * Right of the footer. Idle: Send. While a run is active: Queue and Steer (labeled) once there's a draft,
 * and Stop always.
 */
function RunActions({ running, draft, onSubmit }: { running: boolean; draft: Draft; onSubmit: (mode: SendMode) => void }) {
  const canSend = draft.hasContent && !draft.busy && !draft.uploading;
  const sendTitle = draft.uploading ? "Waiting for images to upload" : running ? "Steer this run (Enter)" : "Send (Enter)";
  return (
    <>
      {running && draft.hasContent ? (
        <button type="button" className="composer-toggle queue" title={`Queue after this run (${MOD}Enter)`} aria-label="Queue" disabled={!canSend} onClick={() => onSubmit("queue")}>
          <i className="codicon codicon-clock" aria-hidden />
          <span className="label">Queue</span>
        </button>
      ) : null}
      {running ? (
        <button type="button" className="icon composer-stop" title="Stop the run" aria-label="Stop" onClick={() => send({ type: "stop" })}>
          <i className="codicon codicon-stop-circle" aria-hidden />
        </button>
      ) : null}
      {running && draft.hasContent ? (
        <button type="button" className="composer-send labeled" title={sendTitle} disabled={!canSend} onClick={() => onSubmit("steer")}>
          <i className="codicon codicon-arrow-up" aria-hidden />
          <span>Steer</span>
        </button>
      ) : null}
      {running ? null : (
        <button type="button" className="composer-send" title={sendTitle} aria-label="Send" disabled={!canSend} onClick={() => onSubmit("send")}>
          <i className="codicon codicon-arrow-up" aria-hidden />
        </button>
      )}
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
        <i className="codicon codicon-edit" aria-hidden />
      </button>
      <button type="button" className="icon" aria-label="Cancel queued message" title="Cancel" onClick={() => send({ type: "cancelQueued", runId })}>
        <i className="codicon codicon-close" aria-hidden />
      </button>
    </li>
  );
}
