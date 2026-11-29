// The writing surface both composers share: context chips and image thumbnails, the auto-growing
// textarea with @ (thread) and $ (skill) pickers, paste/drop/clip images, the active editor attach, and a
// footer with the caller's controls and actions.
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { ComposerContext } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { useStore } from "../../store.ts";
import { CHIP_ICON } from "../icons.tsx";
import { findTrigger, IMAGE_TYPES, keyAction, listMove, matchItems, replaceTrigger, type SendMode } from "./logic.ts";
import type { Draft, LocalImage } from "./useDraft.ts";

const MAX_HEIGHT = 240;

interface Suggestion {
  readonly key: string;
  readonly label: string;
  readonly pick: () => void;
}

const contextLabel = (c: ComposerContext) => (c.kind === "thread" ? c.title || "Thread" : c.kind === "skill" ? c.name : c.label);

export function ComposerBox(props: {
  draft: Draft;
  placeholder: string;
  running: boolean;
  onSubmit: (mode: SendMode) => void;
  /** Left of the footer: model, modes, workspace. */
  controls: ReactNode;
  /** Right of the footer: send, stop. */
  actions: ReactNode;
  /** The open thread, left out of the @ list. */
  currentThreadId?: string;
}) {
  const { draft } = props;
  const threads = useStore((s) => s.threads);
  const skills = useStore((s) => s.skills);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const nextCaret = useRef<number | null>(null);
  const [caret, setCaret] = useState(0);
  const [highlight, setHighlight] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const listId = useId();
  const optionId = (i: number) => `${listId}-${i}`;

  // Grow with the text up to MAX_HEIGHT, then scroll; restore the caret after a picker edit.
  useLayoutEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
    if (nextCaret.current !== null) {
      el.setSelectionRange(nextCaret.current, nextCaret.current);
      nextCaret.current = null;
    }
  }, [draft.text]);

  const found = findTrigger(draft.text, caret);
  const trigger = found !== null && found.start !== dismissedAt ? found : null;
  const noun = trigger?.sigil === "@" ? "Threads" : "Skills";

  const applyTrigger = (replacement: string) => {
    if (!trigger) return;
    const next = replaceTrigger(draft.text, caret, trigger, replacement);
    nextCaret.current = next.caret;
    setCaret(next.caret);
    draft.setText(next.text);
  };

  const suggestions: Suggestion[] = !trigger
    ? []
    : trigger.sigil === "@"
      ? matchItems(
          threads.filter((t) => t.id !== props.currentThreadId),
          trigger.query,
          (t) => t.title,
        ).map((t) => ({
          key: t.id,
          label: t.title,
          pick: () => {
            applyTrigger("");
            draft.addContext({ kind: "thread", threadId: t.id, title: t.title });
          },
        }))
      : matchItems(skills, trigger.query, (s) => s).map((s) => ({
          key: s,
          label: s,
          pick: () => {
            applyTrigger(`$${s} `);
            draft.addContext({ kind: "skill", name: s });
          },
        }));
  const active = Math.min(highlight, Math.max(0, suggestions.length - 1));
  const listOpen = trigger !== null && suggestions.length > 0;

  // Keep the keyboard's row in view as it moves.
  useLayoutEffect(() => {
    if (listOpen) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [listOpen, active, listId]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (listOpen) {
      // Home/End keep their caret meaning on a line; the list takes them only while it's open.
      const next = listMove(e.key, active, suggestions.length);
      if (next !== null) {
        e.preventDefault();
        setHighlight(next);
        return;
      }
      if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
        e.preventDefault();
        suggestions[active]?.pick();
        return;
      }
    }
    if (trigger && e.key === "Escape") {
      e.preventDefault();
      setDismissedAt(trigger.start);
      return;
    }
    const mode = keyAction(e.nativeEvent, props.running);
    if (mode) {
      e.preventDefault();
      props.onSubmit(mode);
    }
  };

  const takeImages = (files: FileList | null) => {
    const images = [...(files ?? [])].filter((f) => f.type.startsWith("image/"));
    if (images.length > 0) draft.addFiles(images);
    return images.length > 0;
  };

  const failed = draft.images.filter((i) => i.status === "failed");

  return (
    <div
      className={`composer-box${dragging ? " dragging" : ""}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        setDragging(false);
        if (takeImages(e.dataTransfer.files)) e.preventDefault();
      }}
    >
      {trigger ? (
        <div className="composer-suggest">
          <div className="composer-suggest-head" aria-hidden>
            {noun}
          </div>
          {listOpen ? (
            <div id={listId} role="listbox" aria-label={noun}>
              {suggestions.map((s, i) => (
                <button
                  key={s.key}
                  id={optionId(i)}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={i === active}
                  className={i === active ? "active" : undefined}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    s.pick();
                  }}
                  onMouseEnter={() => setHighlight(i)}
                >
                  <i className={`codicon codicon-${CHIP_ICON[trigger.sigil === "@" ? "thread" : "skill"]}`} aria-hidden />
                  <span>{s.label}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="composer-suggest-empty" role="status">
              No {noun.toLowerCase()} match
            </p>
          )}
        </div>
      ) : null}
      {draft.contexts.length > 0 || draft.images.length > 0 ? (
        <div className="composer-chips">
          {draft.images.map((image) => (
            <Thumbnail key={image.localId} image={image} onRemove={() => draft.removeImage(image.localId)} />
          ))}
          {draft.contexts.map((c) => (
            <span key={`${c.kind}:${contextLabel(c)}`} className="composer-chip" title={c.kind === "mention" ? c.path : contextLabel(c)}>
              <i className={`codicon codicon-${CHIP_ICON[c.kind]}`} aria-hidden />
              <span>{contextLabel(c)}</span>
              <button type="button" aria-label={`Remove ${contextLabel(c)}`} onClick={() => draft.removeContext(c)}>
                <i className="codicon codicon-close" aria-hidden />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      {failed.map((image) => (
        <p key={image.localId} className="composer-upload-error" title={image.error ?? undefined}>
          <i className="codicon codicon-error" aria-hidden />
          <span>{image.name} didn't upload. Remove it and attach it again.</span>
        </p>
      ))}
      <textarea
        ref={textarea}
        rows={1}
        value={draft.text}
        placeholder={props.placeholder}
        aria-label="Message"
        aria-autocomplete={trigger ? "list" : undefined}
        aria-controls={listOpen ? listId : undefined}
        aria-activedescendant={listOpen ? optionId(active) : undefined}
        onChange={(e) => {
          draft.setText(e.target.value);
          setCaret(e.target.selectionStart);
          setHighlight(0);
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onKeyDown={onKeyDown}
        onPaste={(e) => {
          if (takeImages(e.clipboardData.files)) e.preventDefault();
        }}
      />
      <div className="composer-foot">
        <button type="button" className="icon attach" title="Attach images" aria-label="Attach images" onClick={() => fileInput.current?.click()}>
          <i className="codicon codicon-file-media" aria-hidden />
        </button>
        <button type="button" className="icon attach" title="Attach the active file or selection" aria-label="Attach the active file or selection" onClick={() => send({ type: "attachEditor" })}>
          <i className="codicon codicon-code" aria-hidden />
        </button>
        <input
          ref={fileInput}
          type="file"
          accept={IMAGE_TYPES.join(",")}
          multiple
          hidden
          onChange={(e) => {
            takeImages(e.target.files);
            e.target.value = "";
          }}
        />
        {props.controls}
        <span className="composer-actions">{props.actions}</span>
      </div>
      {draft.error ? (
        <div className="composer-error" role="alert">
          <i className="codicon codicon-error" aria-hidden />
          <span>{draft.error}</span>
          <button type="button" className="icon" aria-label="Dismiss" onClick={draft.dismissError}>
            <i className="codicon codicon-close" aria-hidden />
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** An attached image: dimmed with a progress bar while uploading, outlined with a warning badge when the upload failed. */
function Thumbnail({ image, onRemove }: { image: LocalImage; onRemove: () => void }) {
  const percent = Math.round(image.progress * 100);
  return (
    <span className={`composer-thumb ${image.status}`} title={image.error ?? image.name}>
      <img src={image.previewUrl} alt={image.name} />
      {image.status === "uploading" ? (
        <span className="progress" role="progressbar" aria-label={`Uploading ${image.name}`} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ width: `${percent}%` }} />
        </span>
      ) : null}
      {image.status === "failed" ? <i className="codicon codicon-warning failed-mark" role="img" aria-label="Upload failed" /> : null}
      <button type="button" aria-label={`Remove ${image.name}`} onClick={onRemove}>
        <i className="codicon codicon-close" aria-hidden />
      </button>
    </span>
  );
}
