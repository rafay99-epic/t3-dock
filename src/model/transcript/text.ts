import * as DateTime from "effect/DateTime";

export const ms = (value: DateTime.DateTime | null | undefined): number | null => (value ? DateTime.toEpochMillis(value) : null);

export function span(start: DateTime.DateTime | null | undefined, end: DateTime.DateTime | null | undefined): number | null {
  const from = ms(start);
  const to = ms(end);
  return from !== null && to !== null && to >= from ? to - from : null;
}

const ANSI = /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;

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

export function outputTail(output: string | undefined): string | null {
  if (output === undefined) return null;
  const text = plainTerminalText(output).replace(/\s+$/, "");
  if (!text) return null;
  const lines = text.split("\n");
  const tail = lines.slice(-TAIL_LINES).join("\n");
  return tail.length > TAIL_CHARS ? tail.slice(-TAIL_CHARS) : tail;
}

export const basename = (path: string): string => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? path;

export function firstLine(text: string, max = 120): string {
  const line = text.trim().split("\n", 1)[0] ?? "";
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
