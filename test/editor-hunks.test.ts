import assert from "node:assert/strict";
import { test } from "node:test";
import { applyLineEdit, hunkMarks, locateHunk, toTextEdit, undoHunk } from "../src/editor/hunks.ts";
import { parseUnifiedDiff, type Hunk } from "../src/views/patch.ts";

const hunksOf = (diff: string): Hunk[] => parseUnifiedDiff(diff).flatMap((f) => [...f.hunks]);

// Before: a b c d e f. The turn rewrote c and removed e.
const patch = `diff --git a/x.ts b/x.ts
--- a/x.ts
+++ b/x.ts
@@ -2,5 +2,4 @@
 b
-c
+C1
+C2
 d
-e
 f
`;
const [hunk] = hunksOf(patch);
const after = ["a", "b", "C1", "C2", "d", "f"];

test("finds a hunk where the patch put it, and after lines were added above it", () => {
  assert.ok(hunk);
  assert.equal(locateHunk(after, hunk), 1);
  assert.equal(locateHunk(["new", "lines", ...after], hunk), 3);
  // You edited inside it: it no longer matches.
  assert.equal(locateHunk(["a", "b", "C1", "mine", "d", "f"], hunk), null);
});

test("marks added lines and flags pure removals", () => {
  assert.ok(hunk);
  assert.deepEqual(hunkMarks(1, hunk), { added: [2, 3], removed: [{ line: 5, count: 1 }], first: 2 });
});

test("undo puts the original lines back, touching only the lines that differ", () => {
  assert.ok(hunk);
  const edit = undoHunk(after, hunk);
  assert.deepEqual(edit, { start: 2, end: 5, lines: ["c", "d", "e"] });
  assert.ok(edit);
  assert.deepEqual(applyLineEdit(after, edit), ["a", "b", "c", "d", "e", "f"]);
});

test("CRLF patches match editor lines, which carry no line endings", () => {
  const [crlf] = hunksOf(patch.replaceAll("\n", "\r\n"));
  assert.ok(crlf);
  assert.equal(locateHunk(after, crlf), 1);
  assert.deepEqual(undoHunk(after, crlf)?.lines, ["c", "d", "e"]);
});

test("text edits: mid-file replaces whole lines; at the end of a file without a final newline the break moves", () => {
  const len = (lines: string[]) => (n: number) => lines[n]?.length ?? 0;
  const doc = ["a", "b", "c"];
  assert.deepEqual(toTextEdit({ start: 1, end: 2, lines: ["B"] }, 3, len(doc), "\n"), { startLine: 1, startChar: 0, endLine: 2, endChar: 0, text: "B\n" });
  // Replace the last line.
  assert.deepEqual(toTextEdit({ start: 2, end: 3, lines: ["C"] }, 3, len(doc), "\n"), { startLine: 2, startChar: 0, endLine: 2, endChar: 1, text: "C" });
  // Remove the last line: take the break before it too.
  assert.deepEqual(toTextEdit({ start: 2, end: 3, lines: [] }, 3, len(doc), "\n"), { startLine: 1, startChar: 1, endLine: 2, endChar: 1, text: "" });
  // Restore lines after the last one.
  assert.deepEqual(toTextEdit({ start: 3, end: 3, lines: ["d"] }, 3, len(doc), "\r\n"), { startLine: 2, startChar: 1, endLine: 2, endChar: 1, text: "\r\nd" });
});
