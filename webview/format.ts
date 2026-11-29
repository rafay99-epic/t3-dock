// Display helpers for durations and runtime modes.

import type { RuntimeModeOption } from "../src/protocol.ts";

/** "12s", "1m 12s", "2h 5m". */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

/** "412ms", "3.1s", then elapsed style for anything over a minute. */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return formatElapsed(ms);
}

const RUNTIME_LABELS: Record<RuntimeModeOption, string> = {
  "full-access": "Full access",
  auto: "Auto",
  "auto-accept-edits": "Accept edits",
  "approval-required": "Ask first",
};

const isRuntimeMode = (mode: string): mode is RuntimeModeOption => Object.hasOwn(RUNTIME_LABELS, mode);

/** Human label for a runtime mode; unknown modes from newer servers show as sent. */
export const runtimeLabel = (mode: string): string => (isRuntimeMode(mode) ? RUNTIME_LABELS[mode] : mode);

export const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? "" : "s"}`;
