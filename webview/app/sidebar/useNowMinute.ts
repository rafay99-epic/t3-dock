// One shared minute tick (T3's hooks/useNowMinute.ts), so relative times and snooze wakes
// re-render on the minute without a timer per row.
import { useSyncExternalStore } from "react";

let now = Date.now();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

function schedule() {
  timer = setTimeout(() => {
    now = Date.now();
    for (const listener of listeners) listener();
    schedule();
  }, 60_000 - (Date.now() % 60_000));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (timer === undefined) {
    now = Date.now();
    schedule();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearTimeout(timer);
      timer = undefined;
    }
  };
}

/** Epoch ms, updated at each wall-clock minute. */
export function useNowMinute(): number {
  return useSyncExternalStore(subscribe, () => now);
}
