import { useCallback, useSyncExternalStore } from "react";
import { onHostMessage, send } from "../../bridge.ts";

type Listener = () => void;

function keyedStore<V>() {
  let values: ReadonlyMap<string, V> = new Map();
  const listeners = new Set<Listener>();
  return {
    get: (key: string) => values.get(key),
    set(key: string, value: V) {
      values = new Map(values).set(key, value);
      for (const listener of listeners) listener();
    },
    snapshot: () => values,
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

const toggles = keyedStore<boolean>();

export function useOpen(id: string, fallback: boolean): readonly [boolean, (next: boolean) => void] {
  const chosen = useSyncExternalStore(toggles.subscribe, () => toggles.get(id));
  const set = useCallback((next: boolean) => toggles.set(id, next), [id]);
  return [chosen ?? fallback, set] as const;
}

export const useToggles = (): ReadonlyMap<string, boolean> => useSyncExternalStore(toggles.subscribe, toggles.snapshot);

export interface CommandOutput {
  readonly text: string;
  readonly truncated: boolean;
  readonly running: boolean;
}

const outputs = keyedStore<CommandOutput>();
const MAX_CHARS = 200_000;

onHostMessage((message) => {
  if (message.type !== "commandOutput") return;
  const previous = message.mode === "append" ? (outputs.get(message.itemId)?.text ?? "") : "";
  const joined = previous + message.text;
  const cut = joined.length > MAX_CHARS;
  outputs.set(message.itemId, {
    text: cut ? joined.slice(-MAX_CHARS) : joined,
    truncated: message.truncated || cut || (message.mode === "append" && outputs.get(message.itemId)?.truncated === true),
    running: message.running,
  });
});

export const useCommandOutput = (itemId: string): CommandOutput | undefined => useSyncExternalStore(outputs.subscribe, () => outputs.get(itemId));

const requested = new Map<string, number>();
const REASK_MS = 10_000;
let queued: string[] = [];
let flushTimer: ReturnType<typeof setTimeout> | undefined;

export function requestImageUrl(attachmentId: string): void {
  const now = Date.now();
  if (now - (requested.get(attachmentId) ?? 0) < REASK_MS) return;
  requested.set(attachmentId, now);
  queued.push(attachmentId);
  flushTimer ??= setTimeout(() => {
    flushTimer = undefined;
    const ids = queued;
    queued = [];
    send({ type: "signAttachments", ids });
  }, 30);
}
