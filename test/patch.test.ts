import assert from "node:assert/strict";
import { test } from "node:test";
import { findFilePatch, hunkSides, parseUnifiedDiff, reconstructBefore } from "../src/views/patch.ts";

const DIFF = [
  "diff --git a/src/a.ts b/src/a.ts",
  "index 111..222 100644",
  "--- a/src/a.ts",
  "+++ b/src/a.ts",
  "@@ -1,3 +1,4 @@",
  " one",
  "-two",
  "+TWO",
  "+three",
  " four",
  "diff --git a/new.txt b/new.txt",
  "new file mode 100644",
  "--- /dev/null",
  "+++ b/new.txt",
  "@@ -0,0 +1,2 @@",
  "+hello",
  "+world",
  "\\ No newline at end of file",
  "diff --git a/gone.txt b/gone.txt",
  "deleted file mode 100644",
  "--- a/gone.txt",
  "+++ /dev/null",
  "@@ -1 +0,0 @@",
  "-bye",
  "",
].join("\n");

test("parses files, status and line counts", () => {
  const files = parseUnifiedDiff(DIFF);
  assert.deepEqual(
    files.map((f) => [f.path, f.status, f.additions, f.deletions]),
    [["src/a.ts", "M", 2, 1], ["new.txt", "A", 2, 0], ["gone.txt", "D", 0, 1]],
  );
});

test("reverse-applies hunks to the current file", () => {
  const [a] = parseUnifiedDiff(DIFF);
  assert.ok(a);
  assert.equal(reconstructBefore("one\nTWO\nthree\nfour\n", a), "one\ntwo\nfour\n");
});

test("finds hunks that moved because lines were added above them", () => {
  const [a] = parseUnifiedDiff(DIFF);
  assert.ok(a);
  assert.equal(reconstructBefore("zero\none\nTWO\nthree\nfour\n", a), "zero\none\ntwo\nfour\n");
});

test("gives up when the current file no longer matches", () => {
  const [a] = parseUnifiedDiff(DIFF);
  assert.ok(a);
  assert.equal(reconstructBefore("one\nsomething else\nfour\n", a), null);
});

test("an added file had no previous content", () => {
  const [, added] = parseUnifiedDiff(DIFF);
  assert.ok(added);
  assert.equal(reconstructBefore("hello\nworld", added), "");
});

test("hunk-only sides when the full file can't be rebuilt", () => {
  const [a] = parseUnifiedDiff(DIFF);
  assert.ok(a);
  assert.deepEqual(hunkSides(a), { before: "one\ntwo\nfour", after: "one\nTWO\nthree\nfour" });
});

test("matches a turn item's file name against patch paths", () => {
  const files = parseUnifiedDiff(DIFF);
  assert.equal(findFilePatch(files, "/Users/me/code/app/src/a.ts")?.path, "src/a.ts");
  assert.equal(findFilePatch(files, "src/a.ts")?.path, "src/a.ts");
  assert.equal(findFilePatch(files, "a.ts"), undefined);
});
