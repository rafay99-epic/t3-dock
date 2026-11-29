import { findBlock, type Hunk } from "../views/patch.ts";

const bare = (text: string) => (text.endsWith("\r") ? text.slice(0, -1) : text);

export function hunkSides(hunk: Hunk): { readonly after: string[]; readonly before: string[] } {
  return {
    after: hunk.lines.filter((l) => l.op !== "-").map((l) => bare(l.text)),
    before: hunk.lines.filter((l) => l.op !== "+").map((l) => bare(l.text)),
  };
}

export function locateHunk(lines: readonly string[], hunk: Hunk): number | null {
  return findBlock(lines, hunkSides(hunk).after, Math.max(0, hunk.newStart - 1));
}

export interface HunkMarks {
  readonly added: readonly number[];
  readonly removed: readonly { readonly line: number; readonly count: number }[];
  readonly first: number;
}

export function hunkMarks(start: number, hunk: Hunk): HunkMarks {
  const added: number[] = [];
  const removed: { line: number; count: number }[] = [];
  let line = start;
  let adds = 0;
  let dels = 0;
  const endBlock = () => {
    if (dels > 0 && adds === 0) removed.push({ line, count: dels });
    adds = 0;
    dels = 0;
  };
  for (const l of hunk.lines) {
    if (l.op === " ") {
      endBlock();
      line++;
    } else if (l.op === "+") {
      added.push(line++);
      adds++;
    } else dels++;
  }
  endBlock();
  return { added, removed, first: Math.min(added[0] ?? Infinity, removed[0]?.line ?? Infinity, line) };
}

export interface LineEdit {
  readonly start: number;
  readonly end: number;
  readonly lines: readonly string[];
}

export function undoHunk(current: readonly string[], hunk: Hunk): LineEdit | null {
  const at = locateHunk(current, hunk);
  if (at === null) return null;
  const { after, before } = hunkSides(hunk);
  let head = 0;
  while (head < after.length && head < before.length && after[head] === before[head]) head++;
  let tail = 0;
  while (tail < after.length - head && tail < before.length - head && after[after.length - 1 - tail] === before[before.length - 1 - tail]) tail++;
  return { start: at + head, end: at + after.length - tail, lines: before.slice(head, before.length - tail) };
}

export interface TextEditSpan {
  readonly startLine: number;
  readonly startChar: number;
  readonly endLine: number;
  readonly endChar: number;
  readonly text: string;
}

export function toTextEdit(edit: LineEdit, lineCount: number, lineLength: (line: number) => number, eol: string): TextEditSpan {
  const last = lineCount - 1;
  if (edit.end < lineCount) return { startLine: edit.start, startChar: 0, endLine: edit.end, endChar: 0, text: edit.lines.map((l) => l + eol).join("") };
  if (edit.start > last) return { startLine: last, startChar: lineLength(last), endLine: last, endChar: lineLength(last), text: edit.lines.map((l) => eol + l).join("") };
  if (edit.lines.length === 0 && edit.start > 0) {
    return { startLine: edit.start - 1, startChar: lineLength(edit.start - 1), endLine: last, endChar: lineLength(last), text: "" };
  }
  return { startLine: edit.start, startChar: 0, endLine: last, endChar: lineLength(last), text: edit.lines.join(eol) };
}

export function applyLineEdit(lines: readonly string[], edit: LineEdit): string[] {
  return [...lines.slice(0, edit.start), ...edit.lines, ...lines.slice(edit.end)];
}
