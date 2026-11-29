// Scrolling list of chat items. Sticks to the bottom while the user is there, and keeps the
// visible content in place when older turns are prepended.

import { useLayoutEffect, useRef } from "react";
import type { ThreadView } from "../src/protocol.ts";
import { ChatItemView } from "./items/ChatItemView.tsx";
import { post } from "./vscode.ts";

const BOTTOM_SLACK_PX = 24;

/** Remount per thread (key by threadId) so a new thread starts at the bottom. */
export function Transcript({ view }: { readonly view: ThreadView }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const fromBottom = useRef(0);
  const firstId = useRef(view.items[0]?.id);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    fromBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight;
    atBottom.current = fromBottom.current <= BOTTOM_SLACK_PX;
  };

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const prepended = firstId.current !== view.items[0]?.id;
    firstId.current = view.items[0]?.id;
    if (atBottom.current) el.scrollTop = el.scrollHeight;
    else if (prepended) el.scrollTop = el.scrollHeight - el.clientHeight - fromBottom.current;
  }, [view.items]);

  return (
    <div className="scroll" ref={scrollRef} onScroll={onScroll}>
      <div className="transcript">
        {view.hasMoreHistory && (
          <button type="button" className="text-button load-older" onClick={() => post({ type: "loadOlder" })}>
            Load earlier turns
          </button>
        )}
        {view.items.map((item) => (
          <ChatItemView key={item.id} item={item} />
        ))}
      </div>
    </div>
  );
}
