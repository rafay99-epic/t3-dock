// One icon vocabulary for the whole panel: run status, context chips and provider marks. Thread rows,
// agent cards, the family overlay, the composer and the transcript all import from here, so the same
// state never gets two different icons.
import type { ContextChipView } from "../../src/panel/protocol.ts";

export type RunStatus = "running" | "waiting" | "queued" | "done" | "failed" | "stopped";

const STATUS_ICON: Record<RunStatus, string> = {
  running: "loading codicon-modifier-spin",
  waiting: "bell-dot",
  queued: "clock",
  done: "check",
  failed: "error",
  stopped: "circle-slash",
};

/** A run status icon, tinted by `.status-<status>` (panel.css). Pass `label` when no visible word sits next to it. */
export function StatusIcon({ status, label }: { status: RunStatus; label?: string }) {
  return label === undefined ? (
    <i className={`codicon codicon-${STATUS_ICON[status]} status-${status}`} aria-hidden />
  ) : (
    <i className={`codicon codicon-${STATUS_ICON[status]} status-${status}`} role="img" aria-label={label} />
  );
}

/** Context chip icons, shared by the composer (ComposerContext kinds) and sent messages (ContextChipView kinds). */
export const CHIP_ICON: Record<ContextChipView["kind"] | "mention", string> = {
  thread: "comment-discussion",
  skill: "sparkle",
  file: "file",
  mention: "file",
  selection: "list-selection",
  terminal: "terminal",
  other: "tag",
};

/** A provider's mark by driver kind: small SVGs for Claude and Codex, codicons for the rest (never `terminal`, which means a command). */
export function ProviderIcon({ provider }: { provider: string }) {
  if (provider === "claudeAgent") {
    return (
      <svg className="provider-icon" viewBox="0 0 16 16" aria-hidden>
        <path d="M8 1.5v13M1.5 8h13M3.4 3.4l9.2 9.2M12.6 3.4l-9.2 9.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (provider === "codex") {
    return (
      <svg className="provider-icon" viewBox="0 0 16 16" aria-hidden>
        <path d="M8 1.8l5.4 3.1v6.2L8 14.2l-5.4-3.1V4.9z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        <circle cx="8" cy="8" r="1.8" fill="currentColor" />
      </svg>
    );
  }
  const codicon = provider === "opencode" ? "server-process" : provider === "cursor" ? "inspect" : "hubot";
  return <i className={`codicon codicon-${codicon} provider-icon`} aria-hidden />;
}
