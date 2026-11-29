// A clock for live elapsed timers: re-renders once a second while `active`, and not at all otherwise.
import { useEffect, useState } from "react";

/** Epoch ms, refreshed every second while `active` (e.g. the header's run timer while a run is going). */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    // A stale start value only reads as 0s until the first tick (durations clamp at zero).
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}
