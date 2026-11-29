// Minimal patches between two transcript row lists, so a streamed token sends one row, not the thread.
// Rows are compared by serialized content; the previous serialization is cached per id. Pure; tested.
import type { RowsPatch, TranscriptRow } from "../panel/protocol.ts";

export interface RowsSnapshot {
  readonly order: readonly string[];
  /** id -> JSON of the row last sent. */
  readonly sent: ReadonlyMap<string, string>;
}

export const emptyRowsSnapshot: RowsSnapshot = { order: [], sent: new Map() };

/** The patch from `previous` to `rows`, and the snapshot to diff against next time. */
export function diffRows(previous: RowsSnapshot, rows: readonly TranscriptRow[]): { patch: RowsPatch; next: RowsSnapshot } {
  const sent = new Map<string, string>();
  const upsert: TranscriptRow[] = [];
  const order = rows.map((row) => row.id);
  for (const row of rows) {
    const json = JSON.stringify(row);
    sent.set(row.id, json);
    if (previous.sent.get(row.id) !== json) upsert.push(row);
  }
  const remove = previous.order.filter((id) => !sent.has(id));
  const sameOrder = order.length === previous.order.length && order.every((id, i) => id === previous.order[i]);
  return { patch: { upsert, remove, order: sameOrder ? null : order }, next: { order, sent } };
}

export const isEmptyPatch = (patch: RowsPatch) => patch.upsert.length === 0 && patch.remove.length === 0 && patch.order === null;
