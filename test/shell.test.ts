import assert from "node:assert/strict";
import { test } from "node:test";
import * as DateTime from "effect/DateTime";
import { applyShellItem, emptyShell, groupForTree, isListedThread, runStateOf, type ShellItem, type ThreadShell } from "../src/state/shell.ts";

const at = (m: number) => DateTime.makeUnsafe(Date.UTC(2026, 10, 29, 12, m));
// Fixtures carry only the fields the reducer reads; the cast is test-only.
const thread = (id: string, projectId: string, fields: Record<string, unknown> = {}) =>
  ({ id, projectId, title: id, activeRunId: null, pendingRuntimeRequest: null, lastError: null, updatedAt: at(0), archivedAt: null, deletedAt: null, lineage: { relationshipToParent: null, sideChat: false }, ...fields }) as unknown as ThreadShell;
const item = (x: Record<string, unknown>) => x as unknown as ShellItem;
const project = (id: string, workspaceRoot: string) => ({ id, title: id, workspaceRoot });

const snapshot = item({
  kind: "snapshot",
  snapshot: { snapshotSequence: 10, projects: [project("p1", "/code/a"), project("p2", "/code/b")], threads: [thread("t1", "p1"), thread("t2", "p2", { updatedAt: at(5) })] },
});

test("snapshot replaces state", () => {
  const s = applyShellItem(emptyShell, snapshot);
  assert.equal(s.sequence, 10);
  assert.deepEqual([...s.threads.keys()], ["t1", "t2"]);
  assert.deepEqual([...s.projects.keys()], ["p1", "p2"]);
});

test("an enrichment snapshot only refreshes its projects", () => {
  const s = applyShellItem(
    applyShellItem(emptyShell, snapshot),
    item({
      kind: "snapshot",
      resolvedRepositoryIdentityRoots: ["/code/a"],
      snapshot: { snapshotSequence: 10, projects: [{ ...project("p1", "/code/a"), title: "renamed" }], threads: [] },
    }),
  );
  assert.deepEqual([...s.threads.keys()], ["t1", "t2"]);
  assert.equal(s.projects.get("p1")?.title, "renamed");
  assert.equal(s.projects.size, 2);
});

test("updates upsert, archive moves out, removals delete, stale sequences are ignored", () => {
  let s = applyShellItem(emptyShell, snapshot);
  s = applyShellItem(s, item({ kind: "thread.updated", sequence: 11, location: "active", thread: thread("t3", "p1") }));
  s = applyShellItem(s, item({ kind: "thread.updated", sequence: 12, location: "archive", thread: thread("t1", "p1") }));
  s = applyShellItem(s, item({ kind: "project.removed", sequence: 13, projectId: "p2" }));
  s = applyShellItem(s, item({ kind: "thread.updated", sequence: 9, location: "active", thread: thread("old", "p1") }));
  assert.deepEqual([...s.threads.keys()].sort(), ["t2", "t3"]);
  assert.deepEqual([...s.projects.keys()], ["p1"]);
  assert.equal(s.sequence, 13);
});

test("run state: approval beats running beats failed", () => {
  assert.equal(runStateOf(thread("a", "p", { pendingRuntimeRequest: { id: "r" }, activeRunId: "run" })), "needs-input");
  assert.equal(runStateOf(thread("a", "p", { activeRunId: "run" })), "running");
  assert.equal(runStateOf(thread("a", "p", { lastError: "boom" })), "failed");
  assert.equal(runStateOf(thread("a", "p")), "idle");
});

test("tree groups open workspace folders first, threads newest first", () => {
  const s = applyShellItem(
    applyShellItem(emptyShell, snapshot),
    item({ kind: "thread.updated", sequence: 11, location: "active", thread: thread("t4", "p2", { updatedAt: at(9) }) }),
  );
  const groups = groupForTree(s, ["/code/a"]);
  assert.deepEqual(groups.map((g) => [g.project.id, g.open, g.threads.map((t) => t.id)]), [
    ["p1", true, ["t1"]],
    ["p2", false, ["t4", "t2"]],
  ]);
});

test("subagents, side chats and threads delegated from a listed thread get no row, like T3", () => {
  const s = applyShellItem(emptyShell, item({
    kind: "snapshot",
    snapshot: {
      snapshotSequence: 1,
      projects: [project("p1", "/code/a")],
      threads: [
        thread("parent", "p1"),
        thread("sub", "p1", { lineage: { relationshipToParent: "subagent", sideChat: false } }),
        thread("side", "p1", { lineage: { relationshipToParent: null, sideChat: true } }),
        thread("delegated", "p1", { delegatedFrom: { threadId: "parent" } }),
        thread("orphan", "p1", { delegatedFrom: { threadId: "gone" } }),
      ],
    },
  }));
  assert.deepEqual([...s.threads.values()].filter((t) => isListedThread(t, s)).map((t) => t.id).sort(), ["orphan", "parent"]);
  assert.deepEqual(groupForTree(s, [])[0]?.threads.map((t) => t.id).sort(), ["orphan", "parent"]);
});
