// The user's message: a right-aligned bubble with image thumbnails, context chips (threads, skills,
// files...), a steer marker, and a fold for long text. Images open in a full-size preview.
import { useEffect, useRef, useState } from "react";
import type { AttachmentView, ContextChipView, TranscriptRow } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { requestImageUrl, useOpen } from "./uiState.ts";

type UserRowView = Extract<TranscriptRow, { kind: "user" }>;

const LONG_CHARS = 700;
const LONG_LINES = 14;

const CHIP_ICON: Record<ContextChipView["kind"], string> = {
  thread: "comment-discussion",
  skill: "sparkle",
  file: "file",
  selection: "list-selection",
  terminal: "terminal",
  other: "tag",
};

function Chip({ chip }: { chip: ContextChipView }) {
  const open =
    chip.threadId !== undefined
      ? () => send({ type: "openThread", threadId: chip.threadId ?? "" })
      : chip.path !== undefined && chip.path.startsWith("/")
        ? () => send({ type: "openFile", path: chip.path ?? "" })
        : null;
  const body = (
    <>
      <i className={`codicon codicon-${CHIP_ICON[chip.kind]}`} aria-hidden />
      <span>{chip.label}</span>
    </>
  );
  return open ? (
    <button type="button" className="chip" title={chip.path ?? chip.label} onClick={open}>
      {body}
    </button>
  ) : (
    <span className="chip" title={chip.label}>
      {body}
    </span>
  );
}

/** One image: asks the host for a signed URL until it has one; a broken URL asks again. */
function Thumbnail({ image, onOpen }: { image: AttachmentView; onOpen: () => void }) {
  useEffect(() => {
    if (image.url === null) requestImageUrl(image.id);
  }, [image.id, image.url]);
  if (image.url === null) {
    return (
      <span className="thumb placeholder" title={image.name}>
        <i className="codicon codicon-file-media" aria-hidden />
      </span>
    );
  }
  return (
    <button type="button" className="thumb" title={image.name} onClick={onOpen}>
      <img src={image.url} alt={image.name} loading="lazy" onError={() => requestImageUrl(image.id)} />
    </button>
  );
}

/** Full-size preview in a modal dialog, with arrows (buttons or keys) between the message's images. */
function ImagePreview({ images, start, onClose }: { images: readonly AttachmentView[]; start: number; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  const dialog = useRef<HTMLDialogElement>(null);
  const image = images[index];
  const step = (delta: number) => setIndex((i) => (i + delta + images.length) % images.length);
  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);
  if (!image) return null;
  return (
    <dialog
      ref={dialog}
      className="image-preview"
      aria-label={image.name}
      onClose={onClose}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") step(1);
        else if (e.key === "ArrowLeft") step(-1);
      }}
    >
      <div className="image-preview-bar">
        <span>{image.name}</span>
        {images.length > 1 ? (
          <>
            <button type="button" className="icon" aria-label="Previous image" onClick={() => step(-1)}>
              <i className="codicon codicon-chevron-left" />
            </button>
            <span className="muted">
              {index + 1} / {images.length}
            </span>
            <button type="button" className="icon" aria-label="Next image" onClick={() => step(1)}>
              <i className="codicon codicon-chevron-right" />
            </button>
          </>
        ) : null}
        <button type="button" className="icon" aria-label="Close preview" onClick={() => dialog.current?.close()}>
          <i className="codicon codicon-close" />
        </button>
      </div>
      {image.url ? <img src={image.url} alt={image.name} /> : null}
    </dialog>
  );
}

export function UserRow({ row }: { row: UserRowView }) {
  const images = row.attachments.filter((a) => a.kind === "image");
  const files = row.attachments.filter((a) => a.kind !== "image");
  const long = row.text.length > LONG_CHARS || row.text.split("\n").length > LONG_LINES;
  const [expanded, setExpanded] = useOpen(`${row.id}:text`, false);
  const [preview, setPreview] = useState<number | null>(null);
  return (
    <div className="user-row">
      {row.steer ? (
        <span className="steer" title="Sent while the agent was working, to redirect it">
          <i className="codicon codicon-debug-step-over" aria-hidden /> Steer
        </span>
      ) : null}
      <div className="msg user">
        {images.length > 0 ? (
          <div className="thumbs">
            {images.map((image, i) => (
              <Thumbnail key={image.id} image={image} onOpen={() => setPreview(i)} />
            ))}
          </div>
        ) : null}
        {row.text ? <div className={long && !expanded ? "user-text clamped" : "user-text"}>{row.text}</div> : null}
        {long ? (
          <button type="button" className="link more" onClick={() => setExpanded(!expanded)}>
            {expanded ? "Show less" : "Show more"}
          </button>
        ) : null}
        {files.length > 0 || row.contexts.length > 0 ? (
          <div className="chips">
            {files.map((file) => (
              <Chip key={file.id} chip={{ kind: "file", label: file.name }} />
            ))}
            {row.contexts.map((chip) => (
              <Chip key={`${chip.kind}:${chip.label}:${chip.threadId ?? chip.path ?? ""}`} chip={chip} />
            ))}
          </div>
        ) : null}
      </div>
      {preview !== null ? <ImagePreview images={images} start={preview} onClose={() => setPreview(null)} /> : null}
    </div>
  );
}
