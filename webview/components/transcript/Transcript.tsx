// The transcript: rows in order, pinned to the bottom while you're at the bottom, with
// "Load earlier turns" at the top when the loaded window doesn't reach the start of the thread.
import { useLayoutEffect, useRef, useState } from "react";
import { send } from "../../bridge.ts";
import { useStore } from "../../store.ts";
import { Row } from "./Row.tsx";

const STICK_PX = 40;

export function Transcript({ hasEarlier }: { hasEarlier: boolean }) {
  const order = useStore((s) => s.order);
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const fromBottom = useRef<number | null>(null);
  const [loading, setLoading] = useState(false);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (fromBottom.current !== null) {
      // Older turns landed above: keep the reader's place.
      el.scrollTop = el.scrollHeight - fromBottom.current;
      fromBottom.current = null;
      setLoading(false);
    } else if (atBottom.current) el.scrollTop = el.scrollHeight;
  }, [order]);

  const loadEarlier = () => {
    const el = scroller.current;
    if (el) fromBottom.current = el.scrollHeight - el.scrollTop;
    setLoading(true);
    send({ type: "loadEarlier" });
  };

  return (
    <div
      ref={scroller}
      className="transcript"
      onScroll={(e) => {
        const el = e.currentTarget;
        atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
      }}
    >
      {hasEarlier ? (
        <button type="button" className="earlier" disabled={loading} onClick={loadEarlier}>
          {loading ? "Loading..." : "Load earlier turns"}
        </button>
      ) : null}
      {order.map((id) => (
        <Row key={id} id={id} />
      ))}
    </div>
  );
}
