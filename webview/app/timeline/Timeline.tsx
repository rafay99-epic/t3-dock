// The scrolling thread timeline: T3's rows in T3's centered content lane, pinned to the bottom while
// the reader is at the bottom, with "Load earlier turns" when the snapshot is a window.
import { useLayoutEffect, useRef, useState } from "react";
import type { MessagesTimelineRow } from "~/components/chat/MessagesTimeline.logic";
import { TimelineRow } from "./TimelineRow.tsx";

const STICK_PX = 48;

export function Timeline({
  rows,
  hasEarlier,
  onLoadEarlier,
}: {
  rows: ReadonlyArray<MessagesTimelineRow>;
  hasEarlier: boolean;
  onLoadEarlier: () => Promise<void>;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const [loading, setLoading] = useState(false);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [rows]);

  const loadEarlier = async () => {
    const el = scroller.current;
    const fromBottom = el ? el.scrollHeight - el.scrollTop : 0;
    setLoading(true);
    try {
      await onLoadEarlier();
    } finally {
      setLoading(false);
      // Keep the reader's place once older rows land above.
      requestAnimationFrame(() => {
        if (el) el.scrollTop = el.scrollHeight - fromBottom;
      });
    }
  };

  return (
    <div
      ref={scroller}
      className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-3 sm:px-12"
      onScroll={(e) => {
        const el = e.currentTarget;
        atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
      }}
    >
      <div className="chat-content-lane pt-3 sm:pt-4">
        {hasEarlier ? (
          <div className="flex justify-center pb-3">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadEarlier()}
              className="rounded-full border border-border px-3 py-1 text-muted-foreground text-xs hover:bg-accent disabled:opacity-60"
            >
              {loading ? "Loading..." : "Load earlier turns"}
            </button>
          </div>
        ) : null}
        {rows.map((row) => (
          <TimelineRow key={row.id} row={row} />
        ))}
      </div>
    </div>
  );
}
