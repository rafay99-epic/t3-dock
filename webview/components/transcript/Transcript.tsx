// The transcript: a virtualized list (only rows near the viewport are mounted; heights are measured and
// remembered), pinned to the bottom while you're at the bottom, with "Load earlier turns" at the top
// that keeps your place when older turns land. Rows a folded turn covers ("Worked for 4m") are skipped.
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

/** A mounted row in a measured wrapper. */
const MeasuredRow = memo(function MeasuredRow({ id, observer }: { id: string; observer: ResizeObserver }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    observer.observe(el);
    return () => observer.unobserve(el);
  }, [observer]);
  return (
    <div ref={ref} className="vrow" data-id={id}>
      <Row id={id} />
    </div>
  );
});

export function Transcript({ hasEarlier }: { hasEarlier: boolean }) {
  const order = useStore((s) => s.order);
  const rows = useStore((s) => s.rowsById);
  const toggles = useToggles();
  const ids = useMemo(() => visibleIds(order, rows, (turn) => toggles.get(turn.id) ?? turnOpenByDefault(turn)), [order, rows, toggles]);

  const scroller = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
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
      {/* A live log: screen readers announce rows as they're added (new rows, not edits to streaming ones). */}
      <div ref={list} className="vlist" role="log" aria-live="polite" aria-relevant="additions" aria-label="Transcript">
        <div style={{ height: padTop }} aria-hidden />
        {windowIds.map((id) => (
          <MeasuredRow key={id} id={id} observer={observer} />
        ))}
        <div style={{ height: padBottom }} aria-hidden />
      </div>
    </div>
  );
}
