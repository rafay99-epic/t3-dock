// Display helpers for the chat UI. Elapsed time and runtime labels are shared with the host.

import { formatElapsed } from "../src/format.ts";

export { formatElapsed, runtimeLabel } from "../src/format.ts";

/** "412ms", "3.1s", then elapsed style for anything over a minute. */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return formatElapsed(ms);
}

export const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? "" : "s"}`;
