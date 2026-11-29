import assert from "node:assert/strict";
import { test } from "node:test";
import * as DateTime from "effect/DateTime";
import { toChatItems, type RuntimeRequest, type TurnItem } from "../src/state/chatModel.ts";

const at = (s: number) => DateTime.makeUnsafe(Date.UTC(2026, 10, 29, 12, 0, s));
let n = 0;
// Fixtures carry only the fields toChatItems reads; the cast is test-only.
const item = (fields: Record<string, unknown>): TurnItem =>
  ({ id: `i${++n}`, status: "completed", title: null, startedAt: null, completedAt: null, ...fields }) as unknown as TurnItem;
const request = (fields: Record<string, unknown>): RuntimeRequest => fields as unknown as RuntimeRequest;

test("groups consecutive file changes into one block", () => {
  const items = toChatItems(
    [
      item({ type: "file_change", fileName: "src/a.ts", additions: 3, deletions: 1 }),
      item({ type: "file_change", fileName: "src/b.ts" }),
      item({ type: "assistant_message", text: "done", streaming: false }),
      item({ type: "file_change", fileName: "src/c.ts", additions: 1, deletions: 0 }),
    ],
    [],
  );
  assert.deepEqual(items.map((i) => i.kind), ["files", "assistant", "files"]);
  const first = items[0];
  assert.ok(first?.kind === "files");
  assert.deepEqual(first.files.map((f) => [f.path, f.additions, f.deletions]), [["src/a.ts", 3, 1], ["src/b.ts", 0, 0]]);
});

test("command status, duration and failure output", () => {
  const output = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join("\n");
  const [running, done, failed] = toChatItems(
    [
      item({ type: "command_execution", status: "running", input: "pnpm tsc" }),
      item({ type: "command_execution", input: "ls", exitCode: 0, startedAt: at(0), completedAt: at(3) }),
      item({ type: "command_execution", input: "pnpm test", exitCode: 1, output }),
    ],
    [],
  );
  assert.deepEqual(running && { s: running.kind === "command" && running.status }, { s: "running" });
  assert.ok(done?.kind === "command" && done.status === "done" && done.durationMs === 3000);
  assert.ok(failed?.kind === "command" && failed.status === "failed");
  assert.equal(failed.output?.split("\n").length, 40);
  assert.ok(failed.output?.endsWith("line 50"));
});

test("approval status comes from the runtime request", () => {
  const items = toChatItems(
    [
      item({ type: "approval_request", requestId: "r1", requestKind: "command", prompt: "pnpm add effect", status: "waiting" }),
      item({ type: "approval_request", requestId: "r2", requestKind: "command", prompt: "rm -rf vendor" }),
      item({ type: "approval_request", requestId: "r3", requestKind: "file-change", reason: "src/x.ts" }),
    ],
    [
      request({ id: "r1", status: "pending" }),
      request({ id: "r2", status: "resolved", decision: "decline" }),
      request({ id: "r3", status: "resolved", decision: "acceptForSession" }),
    ],
  );
  assert.deepEqual(
    items.map((i) => i.kind === "approval" && [i.status, i.title, i.detail]),
    [["pending", "Run this command?", "pnpm add effect"], ["denied", "Run this command?", "rm -rf vendor"], ["approved", "Edit this file?", "src/x.ts"]],
  );
});

test("todo steps, reasoning time and checkpoint numbering", () => {
  const items = toChatItems(
    [
      item({ type: "todo_list", steps: [{ id: "1", text: "Pair", status: "completed" }, { id: "2", text: "Stream", status: "running" }, { id: "3", text: "Ship", status: "pending" }] }),
      item({ type: "reasoning", text: "hmm", streaming: false, startedAt: at(0), completedAt: at(6) }),
      item({ type: "checkpoint", checkpointId: "c1", files: [{}, {}] }),
      item({ type: "checkpoint", checkpointId: "c2", files: [], filesTotal: { count: 4, additions: 1, deletions: 1 } }),
    ],
    [],
  );
  const [todo, reasoning, c1, c2] = items;
  assert.ok(todo?.kind === "todo");
  assert.deepEqual(todo.steps.map((s) => s.state), ["done", "active", "pending"]);
  assert.ok(reasoning?.kind === "reasoning" && reasoning.seconds === 6);
  assert.deepEqual([c1, c2].map((c) => c?.kind === "checkpoint" && [c.ordinal, c.files]), [[1, 2], [2, 4]]);
});

test("drops bookkeeping items and keeps notices", () => {
  const items = toChatItems(
    [
      item({ type: "thread_created" }),
      item({ type: "fork" }),
      item({ type: "system_notice", message: "MCP server offline", level: "warning" }),
      item({ type: "error", failure: { class: "provider", message: "Rate limited", code: null, retryable: true } }),
    ],
    [],
  );
  assert.deepEqual(items.map((i) => i.kind === "notice" && [i.level, i.text]), [["warning", "MCP server offline"], ["error", "Rate limited"]]);
});
