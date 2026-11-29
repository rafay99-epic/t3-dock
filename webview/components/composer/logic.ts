// The composer's pure rules: what a key does, @ and $ triggers, labels, image checks. No DOM; tested in
// test/writing.test.ts.
import type { RuntimeModeValue } from "../../../src/panel/protocol.ts";

export type SendMode = "send" | "steer" | "queue";

interface KeyLike {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly isComposing: boolean;
}

/**
 * What a key press in the composer does. Idle: Enter sends. While a run is active: Enter steers it and
 * Cmd/Ctrl+Enter queues a follow-up. Shift+Enter (and IME composition) types a newline.
 */
export function keyAction(e: KeyLike, running: boolean): SendMode | null {
  if (e.key !== "Enter" || e.shiftKey || e.isComposing) return null;
  if (e.metaKey || e.ctrlKey) return running ? "queue" : "send";
  return running ? "steer" : "send";
}

export interface Trigger {
  readonly sigil: "@" | "$";
  readonly query: string;
  /** Index of the sigil in the text. */
  readonly start: number;
}

/** An @ (thread) or $ (skill) token ending at the caret, typed at the start of a word. "$5" is money, not a skill. */
export function findTrigger(text: string, caret: number): Trigger | null {
  const before = text.slice(0, caret);
  const match = /(^|\s)([@$])([^\s@$]*)$/.exec(before);
  if (!match) return null;
  const sigil = match[2] === "@" ? "@" : "$";
  const query = match[3] ?? "";
  if (sigil === "$" && /^\d/.test(query)) return null;
  return { sigil, query, start: caret - query.length - 1 };
}

/** The text with the trigger token replaced (a skill keeps `$name ` in the text, as T3 web does). */
export function replaceTrigger(text: string, caret: number, trigger: Trigger, replacement: string): { text: string; caret: number } {
  const next = text.slice(0, trigger.start) + replacement + text.slice(caret);
  return { text: next, caret: trigger.start + replacement.length };
}

/** Items matching a query: prefix matches first, then substring, at most `limit`. */
export function matchItems<T>(items: readonly T[], query: string, labelOf: (item: T) => string, limit = 8): T[] {
  const q = query.toLowerCase();
  if (!q) return items.slice(0, limit);
  const starts = items.filter((i) => labelOf(i).toLowerCase().startsWith(q));
  const contains = items.filter((i) => !labelOf(i).toLowerCase().startsWith(q) && labelOf(i).toLowerCase().includes(q));
  return [...starts, ...contains].slice(0, limit);
}

/**
 * The next active option in a listbox driven from a text field (model filter, @ and $ suggestions):
 * Up/Down wrap, Home/End jump to the ends. Null for keys the list doesn't handle.
 */
export function listMove(key: string, active: number, count: number): number | null {
  if (count === 0) return null;
  if (key === "ArrowDown") return (active + 1) % count;
  if (key === "ArrowUp") return (active + count - 1) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

export const RUNTIME_MODES: readonly { readonly value: RuntimeModeValue; readonly label: string; readonly title: string }[] = [
  { value: "approval-required", label: "Ask first", title: "Ask before running commands and editing files" },
  { value: "auto-accept-edits", label: "Accept edits", title: "Edit files freely, ask before commands" },
  { value: "auto", label: "Auto", title: "Run and edit, ask only for risky actions" },
  { value: "full-access", label: "Full access", title: "Run anything without asking" },
];

const EFFORT_LABELS: Readonly<Record<string, string>> = { xhigh: "Extra high", "t3:default": "Default" };
export const effortLabel = (effort: string) => EFFORT_LABELS[effort] ?? effort.charAt(0).toUpperCase() + effort.slice(1);

// T3's limits (chatAttachment.ts), checked here too so a bad paste fails before any upload.
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 80 * 1024 * 1024;
const MAX_ATTACHMENTS = 100;

/** Why this image can't be attached next to `held` (sizes already attached), or null. */
export function imageProblem(type: string, size: number, held: readonly number[]): string | null {
  if (!IMAGE_TYPES.includes(type)) return "Only PNG, JPEG, GIF and WebP images can be attached.";
  if (size > MAX_IMAGE_BYTES) return "Images can be up to 10 MB.";
  if (held.length >= MAX_ATTACHMENTS) return "A message can carry up to 100 attachments.";
  if (held.reduce((a, b) => a + b, size) > MAX_TOTAL_IMAGE_BYTES) return "Images can total up to 80 MB per message.";
  return null;
}
