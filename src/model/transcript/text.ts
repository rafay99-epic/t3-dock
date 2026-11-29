// Small pure helpers for the transcript builder: times, text tails, terminal escapes, paths.
import * as DateTime from "effect/DateTime";

/** Epoch ms of a DateTime, or null. */
export const ms = (value: DateTime.DateTime | null | undefined): number | null => (value ? DateTime.toEpochMillis(value) : null);

/** Milliseconds between two DateTimes when both are known and in order. */
export function span(start: DateTime.DateTime | null | undefined, end: DateTime.DateTime | null | undefined): number | null {
  const from = ms(start);
  const to = ms(end);
  return from !== null && to !== null && to >= from ? to - from : null;
}

// CSI sequences (colors, cursor moves), OSC sequences (titles, links), and lone escapes.
const ANSI = /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;

/** Plain text from terminal output: escapes removed, carriage-return redraws (progress bars) collapsed. */
export function plainTerminalText(text: string): string {
  return text
    .replace(ANSI, "")
    .split("\n")
    .map((line) => {
      const trimmed = line.endsWith("\r") ? line.slice(0, -1) : line;
      const cut = trimmed.lastIndexOf("\r");
      return cut === -1 ? trimmed : trimmed.slice(cut + 1);
    })
    .join("\n");
}

const TAIL_LINES = 12;
const TAIL_CHARS = 1_500;

/** The last few lines of command output, for the folded entry. Null when there's nothing to show. */
export function outputTail(output: string | undefined): string | null {
  if (output === undefined) return null;
  const text = plainTerminalText(output).replace(/\s+$/, "");
  if (!text) return null;
  const lines = text.split("\n");
  const tail = lines.slice(-TAIL_LINES).join("\n");
  return tail.length > TAIL_CHARS ? tail.slice(-TAIL_CHARS) : tail;
}

/** File name of a path, either separator. */
export const basename = (path: string): string => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? path;

/** First line of text, cut to `max` characters. */
export function firstLine(text: string, max = 120): string {
  const line = text.trim().split("\n", 1)[0] ?? "";
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/** "1 file" / "3 files". */
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
