// Unified git patches (what T3's getTurnDiff returns) turned into the two sides of a native diff.
// Pure: no vscode imports, covered by test/patch.test.ts.

export type PatchLine = { readonly op: " " | "-" | "+"; readonly text: string };

export interface Hunk {
  readonly oldStart: number;
  readonly newStart: number;
  readonly lines: readonly PatchLine[];
}

export interface FilePatch {
  /** Repository-relative path (the new path, or the old one for deletions). */
  readonly path: string;
  readonly status: "A" | "M" | "D";
  readonly additions: number;
  readonly deletions: number;
  readonly hunks: readonly Hunk[];
}

const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export function parseUnifiedDiff(diff: string): FilePatch[] {
  const files: FilePatch[] = [];
  let current: { path: string; status: FilePatch["status"]; hunks: { oldStart: number; newStart: number; lines: PatchLine[] }[] } | null = null;
  let oldPath: string | null = null;

  const flush = () => {
    if (!current) return;
    const lines = current.hunks.flatMap((h) => h.lines);
    files.push({
      ...current,
      additions: lines.filter((l) => l.op === "+").length,
      deletions: lines.filter((l) => l.op === "-").length,
    });
    current = null;
  };

  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      flush();
      oldPath = null;
      const m = / b\/(.+)$/.exec(line);
      current = { path: m?.[1] ?? "", status: "M", hunks: [] };
    } else if (!current) {
      continue;
    } else if (line.startsWith("new file mode")) {
      current.status = "A";
    } else if (line.startsWith("deleted file mode")) {
      current.status = "D";
    } else if (line.startsWith("--- ")) {
      oldPath = line.slice(4).replace(/^a\//, "");
    } else if (line.startsWith("+++ ")) {
      const next = line.slice(4);
      current.path = next === "/dev/null" ? (oldPath ?? current.path) : next.replace(/^b\//, "");
    } else {
      const header = HUNK_HEADER.exec(line);
      if (header) {
        current.hunks.push({ oldStart: Number(header[1]), newStart: Number(header[2]), lines: [] });
        continue;
      }
      const hunk = current.hunks.at(-1);
      const op = line[0];
      if (hunk && (op === " " || op === "-" || op === "+")) hunk.lines.push({ op, text: line.slice(1) });
    }
  }
  flush();
  return files;
}

/**
 * Rebuilds the file before the patch by reverse-applying each hunk to `current`. Hunks may have
 * moved if lines were added above them since, so each is searched for near its recorded position.
 * Returns null when the current file no longer contains a hunk's "after" lines.
 */
export function reconstructBefore(current: string, patch: FilePatch): string | null {
  if (patch.status === "A") return "";
  const lines = current.split("\n");
  let offset = 0;
  for (const hunk of patch.hunks) {
    const after = hunk.lines.filter((l) => l.op !== "-").map((l) => l.text);
    const before = hunk.lines.filter((l) => l.op !== "+").map((l) => l.text);
    const expected = Math.max(0, hunk.newStart - 1 + offset);
    const at = findBlock(lines, after, expected);
    if (at === null) return null;
    lines.splice(at, after.length, ...before);
    offset += before.length - after.length + (at - expected);
  }
  return lines.join("\n");
}

/** Searches outward from `near` for `block` as a contiguous run of lines. Also used by inline review. */
export function findBlock(lines: readonly string[], block: readonly string[], near: number): number | null {
  const matches = (at: number) => block.every((text, i) => lines[at + i] === text);
  for (let d = 0; d <= lines.length; d++) {
    if (near - d >= 0 && matches(near - d)) return near - d;
    if (d > 0 && near + d + block.length <= lines.length && matches(near + d)) return near + d;
  }
  return null;
}

/** Fallback sides: only the changed regions, hunks separated by a `⋯` line. */
export function hunkSides(patch: FilePatch): { before: string; after: string } {
  const side = (keep: "-" | "+") =>
    patch.hunks.map((h) => h.lines.filter((l) => l.op === " " || l.op === keep).map((l) => l.text).join("\n")).join("\n⋯\n");
  return { before: side("-"), after: side("+") };
}

/** A turn item's file name may be absolute or relative; match it against patch paths by suffix. */
export function findFilePatch(files: readonly FilePatch[], fileName: string): FilePatch | undefined {
  const name = fileName.replaceAll("\\", "/");
  return files.find((f) => name === f.path || name.endsWith(`/${f.path}`));
}
