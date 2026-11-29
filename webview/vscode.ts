// Bridge to the extension host plus the tiny UI state VS Code persists for us (drafts, toggled
// rows). Outside a webview (the dev preview) posts are re-dispatched as a `t3dock:post` DOM event.

import { useSyncExternalStore } from "react";
import type { WebviewMessage } from "../src/protocol.ts";

interface VsCodeApi {
  postMessage(message: WebviewMessage): void;
  getState(): unknown;
  setState(state: UiState): void;
}

declare global {
  function acquireVsCodeApi(): VsCodeApi;
}

const devApi: VsCodeApi = {
  postMessage: (message) => window.dispatchEvent(new CustomEvent("t3dock:post", { detail: message })),
  getState: () => undefined,
  setState: () => {},
};

const api: VsCodeApi = typeof acquireVsCodeApi === "function" ? acquireVsCodeApi() : devApi;

export const post = (message: WebviewMessage): void => api.postMessage(message);

interface UiState {
  /** Composer drafts keyed by thread id ("new" for the launch form). */
  readonly drafts: Readonly<Record<string, string>>;
  /** Item ids whose expanded state differs from their default. */
  readonly toggled: readonly string[];
}

const MAX_TOGGLED = 200;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** Saved state can come from an older build, so keep only the fields that still look right. */
function readUiState(raw: unknown): UiState {
  if (!isRecord(raw)) return { drafts: {}, toggled: [] };
  const drafts = isRecord(raw.drafts)
    ? Object.fromEntries(Object.entries(raw.drafts).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
    : {};
  const toggled = Array.isArray(raw.toggled) ? raw.toggled.filter((id): id is string => typeof id === "string") : [];
  return { drafts, toggled };
}

let ui = readUiState(api.getState());
const listeners = new Set<() => void>();

function update(next: UiState): void {
  ui = next;
  api.setState(ui);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const useUi = <T,>(select: (state: UiState) => T): T => useSyncExternalStore(subscribe, () => select(ui));

/** Persisted composer text for one thread. */
export function useDraft(key: string): readonly [string, (text: string) => void] {
  const draft = useUi((state) => state.drafts[key] ?? "");
  const setDraft = (text: string) => {
    const { [key]: _old, ...rest } = ui.drafts;
    update({ ...ui, drafts: text === "" ? rest : { ...rest, [key]: text } });
  };
  return [draft, setDraft];
}

/** Persisted open/closed state for an expandable row. `defaultOpen` rows close on toggle. */
export function useExpanded(id: string, defaultOpen = false): readonly [boolean, () => void] {
  const toggled = useUi((state) => state.toggled.includes(id));
  const toggle = () => {
    const rest = ui.toggled.filter((other) => other !== id);
    update({ ...ui, toggled: toggled ? rest : [...rest, id].slice(-MAX_TOGGLED) });
  };
  return [defaultOpen !== toggled, toggle];
}
