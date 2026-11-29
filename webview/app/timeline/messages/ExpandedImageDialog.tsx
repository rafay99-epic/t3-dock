// T3 web's ExpandedImageDialog (components/chat/ExpandedImageDialog.tsx): a dark full-window overlay
// with the image centered, Back at the top left, previous/next for several images, the name and
// position under the image. Escape closes, arrow keys move, a click on the backdrop closes. No zoom.
import { ArrowLeftIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAttachmentUrlState } from "../../t3/attachments.ts";
import { Button } from "./ui.tsx";

/** One image of a message, by attachment id; the dialog resolves its URL. */
export interface ExpandedImageItem {
  readonly attachmentId: string;
  readonly name: string;
}

function ExpandedImage({ item }: { item: ExpandedImageItem }) {
  const state = useAttachmentUrlState(item.attachmentId);
  const [failed, setFailed] = useState(false);
  if (state.status === "loading") return <div className="h-48 w-[min(var(--media-width),32rem)]" />;
  if (state.status === "failed" || failed) {
    return (
      <div
        role="alert"
        className="flex aspect-auto h-48 min-h-0 w-[min(var(--media-width),32rem)] flex-col items-center justify-center gap-3 rounded-lg border border-border/70 bg-black p-6 text-center text-sm text-white shadow-2xl"
      >
        <p>Image unavailable. The file may have been moved or deleted.</p>
      </div>
    );
  }
  return (
    <img
      src={state.url}
      alt={item.name}
      onError={() => setFailed(true)}
      className="block max-h-[var(--media-height)] w-auto max-w-[var(--media-width)] rounded-lg border border-border/70 object-contain shadow-2xl"
    />
  );
}

export function ExpandedImageDialog({
  images,
  index: startIndex,
  onClose,
}: {
  images: ReadonlyArray<ExpandedImageItem>;
  index: number;
  onClose: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const count = images.length;
  const index = count > 0 ? (((startIndex + offset) % count) + count) % count : 0;
  const item = images[index];

  useEffect(() => {
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    return () => returnFocus?.focus({ preventScroll: true });
  }, []);

  const close = useEffectEvent(onClose);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
      else if (count > 1 && event.key === "ArrowLeft") setOffset((current) => current - 1);
      else if (count > 1 && event.key === "ArrowRight") setOffset((current) => current + 1);
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [count]);

  if (!item) return null;
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center px-4 pt-6 pb-6">
      {/* DialogBackdrop, variant media. */}
      <div className="absolute inset-0 bg-black/75" aria-hidden onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Expanded image preview"
        className="relative flex h-full max-h-[92vh] w-[92vw] max-w-[92vw] items-center justify-center [--media-width:92vw] [--media-height:min(86vh,calc(100vh-160px))] sm:[--media-width:calc(92vw-96px)]"
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <Button
          ref={closeButtonRef}
          size="sm"
          variant="media-close"
          className="absolute left-0 top-0 z-20"
          onClick={onClose}
          aria-label="Back, close image preview"
        >
          <ArrowLeftIcon aria-hidden="true" />
          Back
        </Button>
        {count > 1 && (
          <Button
            size="icon"
            variant="media-navigation"
            className="left-0 top-auto bottom-0 translate-y-0 sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2"
            aria-label="Previous media"
            onClick={() => setOffset((current) => current - 1)}
          >
            <ChevronLeftIcon className="size-5" />
          </Button>
        )}
        <div className="relative isolate z-10 flex max-h-full max-w-[var(--media-width)] flex-col items-center">
          <ExpandedImage key={item.attachmentId} item={item} />
          <div className="mt-2 flex max-w-[var(--media-width)] items-center justify-center gap-1.5 text-xs text-white/80 max-sm:px-10">
            <span className="truncate" aria-live="polite" aria-atomic="true">
              {item.name}
              {count > 1 ? ` (${index + 1}/${count})` : ""}
            </span>
          </div>
        </div>
        {count > 1 && (
          <Button
            size="icon"
            variant="media-navigation"
            className="right-0 top-auto bottom-0 translate-y-0 sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2"
            aria-label="Next media"
            onClick={() => setOffset((current) => current + 1)}
          >
            <ChevronRightIcon className="size-5" />
          </Button>
        )}
      </div>
    </div>,
    document.body,
  );
}
