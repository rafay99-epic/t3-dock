// The panel's state: the latest view model from the host, with transcript row patches applied by id.
// Components read slices with useStore(selector); a slice re-renders only when its value changes.
import { useSyncExternalStore } from "react";
import type { ConnectionState } from "../src/protocol.ts";
import type { HostToPanel, ModelOptionView, ProjectScope, ThreadHeaderView, ThreadRowView, TranscriptRow } from "../src/panel/protocol.ts";

export interface PanelState {
  readonly connection: ConnectionState;
  readonly versionNotice: string | null;
  readonly scope: ProjectScope;
  readonly threads: readonly ThreadRowView[];
  readonly header: ThreadHeaderView | null;
  readonly rowsById: ReadonlyMap<string, TranscriptRow>;
  readonly order: readonly string[];
  readonly models: readonly ModelOptionView[];
  readonly skills: readonly string[];
  readonly devtools: boolean;
  readonly error: string | null;
}

let state: PanelState = {
  connection: { kind: "connecting" },
  versionNotice: null,
  scope: { kind: "loading" },
  threads: [],
  header: null,
  rowsById: new Map(),
  order: [],
  models: [],
  skills: [],
  devtools: false,
  error: null,
};
const listeners = new Set<() => void>();

function set(patch: Partial<PanelState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

/** Applies one host message. */
export function apply(message: HostToPanel): void {
  switch (message.type) {
    case "connection":
      return set({ connection: message.state, versionNotice: message.versionNotice });
    case "scope":
      return set({ scope: message.scope });
    case "threads":
      return set({ threads: message.rows });
    case "thread":
      // A new (or closed) thread: start from an empty transcript; patches follow.
      return set({ header: message.header, rowsById: new Map(), order: [] });
    case "rows": {
      if (state.header?.id !== message.threadId) return;
      const rowsById = new Map(state.rowsById);
      for (const id of message.patch.remove) rowsById.delete(id);
      for (const row of message.patch.upsert) rowsById.set(row.id, row);
      return set({ rowsById, order: message.patch.order ?? state.order });
    }
    case "models":
      return set({ models: message.options, skills: message.skills });
    case "devtools":
      return set({ devtools: message.enabled });
    case "error":
      return set({ error: message.message });
  }
}

export const dismissError = () => set({ error: null });

export function useStore<T>(selector: (s: PanelState) => T): T {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => selector(state),
  );
}
