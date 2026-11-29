// Ports T3 web's chat/ComposerAttachmentStrip.tsx (ComposerAttachmentMediaRow image tiles and
// ComposerAttachButton) with ComposerImageThumbnail.tsx's fallback. 64px tiles, remove button,
// upload progress, retry on failure.
import { useRef, useState } from "react";
import { ImageIcon, PaperclipIcon, RefreshCwIcon, XIcon } from "lucide-react";
import { buttonClassName } from "./ui.tsx";
import { formatUploadProgress, type ComposerImages } from "./useComposerImages.ts";

function ImageFallback() {
  return (
    <span role="img" aria-label="Image attachment" className="flex size-full items-center justify-center p-3 text-secondary-label">
      <ImageIcon aria-hidden="true" className="size-4" />
    </span>
  );
}

function Thumbnail({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? <ImageFallback /> : <img src={src} alt={alt} onError={() => setFailed(true)} className="h-full w-full object-cover" />;
}

export function ComposerAttachmentMediaRow({ images }: { images: ComposerImages }) {
  if (images.images.length === 0) return null;
  return (
    <div className="mb-3 flex max-w-full flex-wrap gap-2">
      {images.images.map((image) => (
        <div
          key={image.id}
          data-chat-composer-expanded-image="true"
          className="group/attachment relative h-16 w-16 shrink-0 snap-start overflow-hidden rounded-lg border border-border/80 bg-background"
        >
          <span className="block h-full w-full" title={image.name}>
            <Thumbnail src={image.previewUrl} alt={image.name} />
          </span>
          {image.upload.status === "uploading" ? (
            <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-background/85 px-1 text-center text-3xs text-foreground">
              {formatUploadProgress(image.upload.progress)}
            </span>
          ) : null}
          {image.upload.status === "failed" ? (
            <button
              type="button"
              className={buttonClassName("overlay", "icon-xs", "absolute bottom-1 left-1")}
              onClick={() => images.retry(image.id)}
              aria-label={`Retry upload for ${image.name}`}
              title={image.upload.reason}
            >
              <RefreshCwIcon />
            </button>
          ) : null}
          <span className="absolute top-1 right-1 flex">
            <button type="button" className={buttonClassName("media-close", "icon-xs")} onClick={() => images.remove(image.id)} aria-label={`Remove ${image.name}`}>
              <XIcon />
            </button>
          </span>
        </div>
      ))}
    </div>
  );
}

export function ComposerAttachButton({ onFiles }: { onFiles: (files: File[]) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/gif,image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          onFiles(files);
        }}
      />
      <button
        type="button"
        className={buttonClassName("ghost", "icon-sm")}
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => inputRef.current?.click()}
        aria-label="Attach files"
        title="Attach files"
      >
        {/* The clip's weight sits in its upper loop; 1px down reads as centered on the row. */}
        <PaperclipIcon className="translate-y-px" />
      </button>
    </>
  );
}
