import assert from "node:assert/strict";
import { test } from "node:test";
import { RunId, ThreadId, type OrchestrationV2Checkpoint } from "@t3tools/contracts";
import { endedRuns } from "../src/editor/runs.ts";
import { latestTurnCount, patchSources, runCheckpoint } from "../src/editor/turnDiff.ts";

const run = (n: number) => RunId.make(`run-${n}`);
const thread = (activeRunId: string | null, status: "running" | "completed" | "failed" = activeRunId ? "running" : "completed") => ({
  id: ThreadId.make("t1"),
  title: "Fix",
  activeRunId: activeRunId === null ? null : RunId.make(activeRunId),
  status,
});

test("a run ends when the active run goes away or another takes its place", () => {
  const ended = (prev: ReturnType<typeof thread>, next: ReturnType<typeof thread>) => endedRuns(new Map([["t1", prev]]), new Map([["t1", next]])).map((r) => `${r.runId} ${r.status}`);
  assert.deepEqual(ended(thread("run-1"), thread(null, "failed")), ["run-1 failed"]);
  assert.deepEqual(ended(thread("run-1"), thread("run-2")), ["run-1 running"]);
  assert.deepEqual(ended(thread("run-1"), thread("run-1")), []);
  assert.deepEqual(ended(thread(null), thread("run-1")), []);
  assert.deepEqual(endedRuns(new Map(), new Map([["t1", thread(null)]])), []);
});

// Checkpoints carry only what the turn-count reads look at; the cast is test-only.
const checkpoint = (runId: string | null, appRunOrdinal: number | null, files: number, status: OrchestrationV2Checkpoint["status"] = "ready") =>
  ({ runId: runId === null ? null : RunId.make(runId), appRunOrdinal, status, files: Array.from({ length: files }, (_, i) => ({ path: `f${i}`, kind: "M", additions: 1, deletions: 0 })) }) as unknown as OrchestrationV2Checkpoint;

test("turn counts come from ready checkpoints", () => {
  const projection = { checkpoints: [checkpoint(null, null, 0), checkpoint("run-1", 1, 2), checkpoint("run-2", 2, 0), checkpoint("run-3", 3, 1, "missing")] };
  assert.deepEqual(runCheckpoint(projection, run(1)), { turnCount: 1, changed: true });
  assert.deepEqual(runCheckpoint(projection, run(2)), { turnCount: 2, changed: false });
  assert.equal(runCheckpoint(projection, run(3)), undefined);
  assert.equal(latestTurnCount(projection), 2);
  assert.equal(latestTurnCount({ checkpoints: [] }), null);
});

test("patch sources: the thread folder, then other repositories, without empties or repeats", () => {
  const repo = (relativePath: string, diff: string) => ({ name: relativePath, repositoryPath: relativePath, relativePath, diff });
  assert.deepEqual(patchSources({ diff: "A", repositories: [repo(".", "A"), repo("../lib", "B"), repo("../empty", " ")] }, "/code/app"), [
    { patch: "A", root: "/code/app" },
    { patch: "B", root: "/code/lib" },
  ]);
  assert.deepEqual(patchSources({ diff: "" }, null), []);
});
