// Transcript UI state that must outlive a row's mount (the list is virtualized, so rows unmount when
// scrolled away): the user's fold toggles, command output the host sent, and which images were asked
// to be signed. Plain module stores read with useSyncExternalStore.
import { useCallback, useSyncExternalStore } from "react";
import { onHostMessage, send } from "../../bridge.ts";

type Listener = () => void;

/** A tiny keyed store. */
function keyedStore<V>() {
  // Replaced (not mutated) on every write, so a snapshot can be a memo dependency.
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

/**
 * Open state for a row or entry: the user's own toggle when they made one, else `fallback` (the
 * host's auto-collapse rule), so live work can fold itself when it finishes until you touch it.
 */
export function useOpen(id: string, fallback: boolean): readonly [boolean, (next: boolean) => void] {
  const chosen = useSyncExternalStore(toggles.subscribe, () => toggles.get(id));
  const set = useCallback((next: boolean) => toggles.set(id, next), [id]);
  return [chosen ?? fallback, set] as const;
}

/** Every toggle the user made, as one value that changes whenever any toggle does. */
export const useToggles = (): ReadonlyMap<string, boolean> => useSyncExternalStore(toggles.subscribe, toggles.snapshot);

export interface CommandOutput {
  readonly text: string;
  readonly truncated: boolean;
  readonly running: boolean;
}

const outputs = keyedStore<CommandOutput>();
/** Output the panel keeps per command; the host streams a bounded tail. */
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

/** Output the host sent for a command, if any. */
export const useCommandOutput = (itemId: string): CommandOutput | undefined => useSyncExternalStore(outputs.subscribe, () => outputs.get(itemId));

/** When each image was last asked for: remounts don't ask again, and a broken URL can't loop. */
const requested = new Map<string, number>();
const REASK_MS = 10_000;
let queued: string[] = [];
let flushTimer: ReturnType<typeof setTimeout> | undefined;

/** Asks the host to sign an image's display URL (batched), at most once per 10 seconds per image. */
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
