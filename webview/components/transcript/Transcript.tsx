// The transcript: a virtualized list (only rows near the viewport are mounted; heights are measured and
// remembered), pinned to the bottom while you're at the bottom, with "Load earlier turns" at the top
// that keeps your place when older turns land. Rows a folded turn covers ("Worked for 4m") are skipped.
// The list itself isn't a live region (virtualized rows mount and unmount as you scroll); one status line
// beside it announces new replies and requests as they arrive.
import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TranscriptRow } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { useStore } from "../../store.ts";
import { turnOpenByDefault } from "./Lines.tsx";
import { Row } from "./Row.tsx";
import { useToggles } from "./uiState.ts";

/** Within this many pixels of the bottom counts as "at the bottom" (new rows keep it pinned). */
const STICK_PX = 40;
/** Height assumed for a row until it's measured. */
const ESTIMATE_PX = 64;
/** Rows mounted beyond the viewport, above and below. */
const BUFFER_PX = 900;

/** Row ids in order, minus the rows folded under a collapsed turn summary. */
export function visibleIds(order: readonly string[], rows: ReadonlyMap<string, TranscriptRow>, isOpen: (row: Extract<TranscriptRow, { kind: "turn" }>) => boolean): string[] {
  const hidden = new Set<string>();
  for (const id of order) {
    const row = rows.get(id);
    if (row?.kind === "turn" && row.foldedIds && !isOpen(row)) for (const folded of row.foldedIds) hidden.add(folded);
  }
  return hidden.size === 0 ? [...order] : order.filter((id) => !hidden.has(id));
}

/** Index of the first offset greater than `y` (offsets ascending), minus one: the row containing `y`. */
function rowAt(offsets: readonly number[], y: number): number {
  let lo = 0;
  let hi = offsets.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((offsets[mid] ?? 0) <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** What the status line says when `row` arrives at the tail, or null for rows it stays quiet about. */
function announcement(row: TranscriptRow | undefined): string | null {
  switch (row?.kind) {
    case "assistant":
      return "Assistant replied";
    case "approval":
      return row.status === "pending" ? `Approval needed: ${row.title}` : null;
    case "question":
      return row.status === "pending" ? `Question: ${row.questions[0]?.question ?? "from the agent"}` : null;
    case "secret":
      return row.status === "pending" ? `Key needed: ${row.title}` : null;
    default:
      return null;
  }
}

/**
 * The announcement for rows appended after `before`'s last row (the newest that has one), or null.
 * Null too when `before`'s tail is gone: a first load or another thread, not new arrivals.
 */
export function tailAnnouncement(before: readonly string[], after: readonly string[], rows: ReadonlyMap<string, TranscriptRow>): string | null {
  const tail = before.at(-1);
  if (tail === undefined) return null;
  const from = after.lastIndexOf(tail);
  if (from === -1) return null;
  for (let i = after.length - 1; i > from; i--) {
    const id = after[i];
    const text = id === undefined ? null : announcement(rows.get(id));
    if (text !== null) return text;
  }
  return null;
}

/** A mounted row in a measured wrapper. */
const MeasuredRow = memo(function MeasuredRow({ id, observer }: { id: string; observer: ResizeObserver }) {
  const ref = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    observer.observe(el);
    return () => observer.unobserve(el);
  }, [observer]);
  return (
    <li ref={ref} className="vrow" data-id={id}>
      <Row id={id} />
    </li>
  );
});

export function Transcript({ hasEarlier }: { hasEarlier: boolean }) {
  const order = useStore((s) => s.order);
  const rows = useStore((s) => s.rowsById);
  const toggles = useToggles();
  const ids = useMemo(() => visibleIds(order, rows, (turn) => toggles.get(turn.id) ?? turnOpenByDefault(turn)), [order, rows, toggles]);

  const scroller = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  // Measured row heights: the ref is what the observer reads and writes; the state copy drives renders.
  const heights = useRef(new Map<string, number>());
  const [measured, setMeasured] = useState<ReadonlyMap<string, number>>(heights.current);
  const atBottom = useRef(true);
  const fromBottom = useRef<number | null>(null);
  const [viewport, setViewport] = useState({ top: 0, height: 800 });
  const [loading, setLoading] = useState(false);

  /** Keeps the rendered window in step with the real scroll position. */
  const syncViewport = () => {
    const el = scroller.current;
    if (!el) return;
    const top = el.scrollTop - (list.current?.offsetTop ?? 0);
    setViewport((v) => (Math.abs(v.top - top) < 1 && v.height === el.clientHeight ? v : { top, height: el.clientHeight }));
  };

  const [observer] = useState(
    () =>
      new ResizeObserver((entries) => {
        const el = scroller.current;
        let changed = false;
        let above = 0;
        for (const entry of entries) {
          const target = entry.target;
          if (!(target instanceof HTMLElement)) continue;
          const id = target.dataset.id;
          if (id === undefined) continue;
          const height = target.offsetHeight;
          const before = heights.current.get(id) ?? ESTIMATE_PX;
          if (height === before && heights.current.has(id)) continue;
          heights.current.set(id, height);
          changed = true;
          // A row above the viewport changed size: shift by the same amount so the reader stays put.
          if (el && !atBottom.current && target.offsetTop + before <= el.scrollTop) above += height - before;
        }
        if (el && above !== 0) el.scrollTop += above;
        if (changed) setMeasured(new Map(heights.current));
      }),
  );
  useLayoutEffect(() => () => observer.disconnect(), [observer]);

  // Prefix sums of row heights: offsets[i] is where row i starts; the last entry is the total.
  const offsets = useMemo(() => {
    const out = new Array<number>(ids.length + 1);
    let y = 0;
    out[0] = 0;
    ids.forEach((id, i) => {
      y += measured.get(id) ?? ESTIMATE_PX;
      out[i + 1] = y;
    });
    return out;
  }, [ids, measured]);

  const total = offsets[ids.length] ?? 0;
  const start = Math.max(0, rowAt(offsets, viewport.top - BUFFER_PX));
  const end = Math.min(ids.length, rowAt(offsets, viewport.top + viewport.height + BUFFER_PX) + 1);
  const windowIds = ids.slice(start, end);
  const padTop = offsets[start] ?? 0;
  const padBottom = total - (offsets[end] ?? total);

  // Announce rows that land at the tail. Written straight to the node: no render for a screen reader line.
  const status = useRef<HTMLDivElement>(null);
  const announcedOrder = useRef(order);
  useLayoutEffect(() => {
    const before = announcedOrder.current;
    if (before === order) return;
    announcedOrder.current = order;
    const text = tailAnnouncement(before, order, rows);
    if (text !== null && status.current) status.current.textContent = text;
  }, [order, rows]);

  const lastOrder = useRef(order);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    // An empty list is a new (or reset) thread: start pinned to the bottom.
    if (order.length === 0) atBottom.current = true;
    const orderChanged = lastOrder.current !== order;
    lastOrder.current = order;
    if (fromBottom.current !== null && orderChanged) {
      // Older turns landed above: keep the reader's place.
      el.scrollTop = el.scrollHeight - fromBottom.current;
      fromBottom.current = null;
      setLoading(false);
    } else if (atBottom.current) el.scrollTop = el.scrollHeight;
    // No viewport sync here: moving scrollTop fires a scroll event, which syncs on the next frame.
    // Syncing inside this effect could chain renders while unmeasured rows settle.
    // total: rerun when row heights change too, to stay pinned while rows are measured.
  }, [order, total]);

  const loadEarlier = () => {
    const el = scroller.current;
    if (el) fromBottom.current = el.scrollHeight - el.scrollTop;
    setLoading(true);
    send({ type: "loadEarlier" });
  };

  return (
    <>
      <div ref={status} className="sr-only" role="status" aria-live="polite" />
      <div
        ref={scroller}
        className="transcript virtual"
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
          syncViewport();
        }}
      >
        {hasEarlier ? (
          <button type="button" className="earlier" disabled={loading} onClick={loadEarlier}>
            {loading ? "Loading..." : "Load earlier turns"}
          </button>
        ) : null}
        <ul ref={list} className="vlist" aria-label="Transcript">
          <li style={{ height: padTop }} aria-hidden />
          {windowIds.map((id) => (
            <MeasuredRow key={id} id={id} observer={observer} />
          ))}
          <li style={{ height: padBottom }} aria-hidden />
        </ul>
      </div>
    </>
  );
}
