// The writing surface both composers share: context chips and image thumbnails, the auto-growing
// textarea with @ (thread) and $ (skill) pickers, paste/drop/clip images, the active editor attach, and a
// footer with the caller's controls and actions.
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { ComposerContext } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { useStore } from "../../store.ts";
import { findTrigger, IMAGE_TYPES, keyAction, matchItems, replaceTrigger, type SendMode } from "./logic.ts";
import type { Draft, LocalImage } from "./useDraft.ts";

const MAX_HEIGHT = 240;

interface Suggestion {
  readonly key: string;
  readonly icon: string;
  readonly label: string;
  readonly pick: () => void;
}

const CONTEXT_ICON: Record<ComposerContext["kind"], string> = { thread: "comment-discussion", skill: "symbol-event", mention: "file", file: "selection" };
const contextLabel = (c: ComposerContext) => (c.kind === "thread" ? c.title || "Thread" : c.kind === "skill" ? c.name : c.label);

export function ComposerBox(props: {
  draft: Draft;
  placeholder: string;
  running: boolean;
  onSubmit: (mode: SendMode) => void;
  /** Left of the footer: modes, model, workspace. */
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
          icon: "comment-discussion",
          label: t.title,
          pick: () => {
            applyTrigger("");
            draft.addContext({ kind: "thread", threadId: t.id, title: t.title });
          },
        }))
      : matchItems(skills, trigger.query, (s) => s).map((s) => ({
          key: s,
          icon: "symbol-event",
          label: s,
          pick: () => {
            applyTrigger(`$${s} `);
            draft.addContext({ kind: "skill", name: s });
          },
        }));
  const active = Math.min(highlight, Math.max(0, suggestions.length - 1));

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (trigger && suggestions.length > 0) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setHighlight((active + (e.key === "ArrowDown" ? 1 : suggestions.length - 1)) % suggestions.length);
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
      {trigger && suggestions.length > 0 ? (
        <div className="composer-suggest" role="listbox" aria-label={trigger.sigil === "@" ? "Threads" : "Skills"}>
          {suggestions.map((s, i) => (
            <button
              key={s.key}
              type="button"
              role="option"
              aria-selected={i === active}
              className={i === active ? "active" : undefined}
              onMouseDown={(e) => {
                e.preventDefault();
                s.pick();
              }}
              onMouseEnter={() => setHighlight(i)}
            >
              <i className={`codicon codicon-${s.icon}`} aria-hidden />
              <span>{s.label}</span>
            </button>
          ))}
        </div>
      ) : null}
      {draft.contexts.length > 0 || draft.images.length > 0 ? (
        <div className="composer-chips">
          {draft.images.map((image) => (
            <Thumbnail key={image.localId} image={image} onRemove={() => draft.removeImage(image.localId)} />
          ))}
          {draft.contexts.map((c) => (
            <span key={`${c.kind}:${contextLabel(c)}`} className="composer-chip" title={c.kind === "mention" ? c.path : contextLabel(c)}>
              <i className={`codicon codicon-${CONTEXT_ICON[c.kind]}`} aria-hidden />
              <span>{contextLabel(c)}</span>
              <button type="button" aria-label={`Remove ${contextLabel(c)}`} onClick={() => draft.removeContext(c)}>
                <i className="codicon codicon-close" />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <textarea
        ref={textarea}
        rows={1}
        value={draft.text}
        placeholder={props.placeholder}
        aria-label="Message"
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
        <button type="button" className="icon" title="Attach images" aria-label="Attach images" onClick={() => fileInput.current?.click()}>
          <i className="codicon codicon-attach" />
        </button>
        <button type="button" className="icon" title="Attach the active file or selection" aria-label="Attach the active file or selection" onClick={() => send({ type: "attachEditor" })}>
          <i className="codicon codicon-go-to-file" />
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
        <span className="spacer" />
        {props.actions}
      </div>
      {draft.error ? (
        <div className="composer-error" role="alert">
          <i className="codicon codicon-error" aria-hidden />
          <span>{draft.error}</span>
          <button type="button" className="icon" aria-label="Dismiss" onClick={draft.dismissError}>
            <i className="codicon codicon-close" />
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Thumbnail({ image, onRemove }: { image: LocalImage; onRemove: () => void }) {
  return (
    <span className={`composer-thumb ${image.status}`} title={image.error ?? image.name}>
      <img src={image.previewUrl} alt={image.name} />
      {image.status === "uploading" ? (
        <span className="progress" aria-label={`Uploading ${Math.round(image.progress * 100)}%`}>
          <span style={{ width: `${Math.round(image.progress * 100)}%` }} />
        </span>
      ) : null}
      {image.status === "failed" ? <i className="codicon codicon-error failed-mark" aria-label="Upload failed" /> : null}
      <button type="button" aria-label={`Remove ${image.name}`} onClick={onRemove}>
        <i className="codicon codicon-close" />
      </button>
    </span>
  );
}
