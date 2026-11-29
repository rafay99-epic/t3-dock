import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TranscriptRow } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { useStore } from "../../store.ts";
import { turnOpenByDefault } from "./Lines.tsx";
import { Row } from "./Row.tsx";
import { useToggles } from "./uiState.ts";

const STICK_PX = 40;
const ESTIMATE_PX = 64;
const BUFFER_PX = 900;

export function visibleIds(order: readonly string[], rows: ReadonlyMap<string, TranscriptRow>, isOpen: (row: Extract<TranscriptRow, { kind: "turn" }>) => boolean): string[] {
  const hidden = new Set<string>();
  for (const id of order) {
    const row = rows.get(id);
    if (row?.kind === "turn" && row.foldedIds && !isOpen(row)) for (const folded of row.foldedIds) hidden.add(folded);
  }
  return hidden.size === 0 ? [...order] : order.filter((id) => !hidden.has(id));
}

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
  const heights = useRef(new Map<string, number>());
  const [measured, setMeasured] = useState<ReadonlyMap<string, number>>(heights.current);
  const atBottom = useRef(true);
  const fromBottom = useRef<number | null>(null);
  const [viewport, setViewport] = useState({ top: 0, height: 800 });
  const [loading, setLoading] = useState(false);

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
          if (el && !atBottom.current && target.offsetTop + before <= el.scrollTop) above += height - before;
        }
        if (el && above !== 0) el.scrollTop += above;
        if (changed) setMeasured(new Map(heights.current));
      }),
  );
  useLayoutEffect(() => () => observer.disconnect(), [observer]);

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
    if (order.length === 0) atBottom.current = true;
    const orderChanged = lastOrder.current !== order;
    lastOrder.current = order;
    if (fromBottom.current !== null && orderChanged) {
      el.scrollTop = el.scrollHeight - fromBottom.current;
      fromBottom.current = null;
      setLoading(false);
    } else if (atBottom.current) el.scrollTop = el.scrollHeight;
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
