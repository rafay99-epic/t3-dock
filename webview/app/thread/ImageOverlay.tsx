// Full-size view of images the agent opened (viewed-images rows), in the same frame as T3's
// ExpandedImageDialog: dark backdrop, centered image, arrows for several, Escape closes.
import { useEffect, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon, XIcon } from "lucide-react";
import type { TimelineImage } from "../timeline/context.tsx";

export function ImageOverlay({ images, index: start, onClose }: { images: ReadonlyArray<TimelineImage>; index: number; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  const count = images.length;
  const step = (by: number) => setIndex((i) => (((i + by) % count) + count) % count);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") step(-1);
      if (e.key === "ArrowRight") step(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const image = images[index];
  if (!image) return null;
  return (
    <div role="dialog" aria-label={image.name} className="fixed inset-0 z-50 flex items-center justify-center bg-black/80" onClick={onClose}>
      <img src={image.src} alt={image.name} className="max-h-[92%] max-w-[92%] rounded-lg border border-border/70 object-contain shadow-2xl" onClick={(e) => e.stopPropagation()} />
      <button type="button" aria-label="Close" className="absolute top-3 right-3 rounded-md p-1.5 text-white/80 hover:bg-white/10" onClick={onClose}>
        <XIcon className="size-4" />
      </button>
      {count > 1 ? (
        <>
          <button type="button" aria-label="Previous image" className="absolute left-3 rounded-md p-1.5 text-white/80 hover:bg-white/10" onClick={(e) => (e.stopPropagation(), step(-1))}>
            <ChevronLeftIcon className="size-5" />
          </button>
          <button type="button" aria-label="Next image" className="absolute right-3 rounded-md p-1.5 text-white/80 hover:bg-white/10" onClick={(e) => (e.stopPropagation(), step(1))}>
            <ChevronRightIcon className="size-5" />
          </button>
        </>
      ) : null}
    </div>
  );
}
