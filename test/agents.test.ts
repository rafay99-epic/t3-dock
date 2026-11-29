import assert from "node:assert/strict";
import { test } from "node:test";
import * as DateTime from "effect/DateTime";
import type { OrchestrationV2Subagent, OrchestrationV2ThreadProjection } from "@t3tools/contracts";
import { agentCard, childAgentRows, familyMembers, findingsCount, mergeByTime, subagentCards, type SubagentItem } from "../src/model/agents.ts";
import type { ShellState, ThreadShell } from "../src/state/shell.ts";

const at = (m: number) => DateTime.makeUnsafe(Date.UTC(2026, 10, 29, 12, m));
const t = (m: number) => Date.UTC(2026, 10, 29, 12, m);
// Fixtures carry only the fields the mapping reads; the casts are test-only.
const subagent = (id: string, fields: Record<string, unknown> = {}) =>
  ({
    id,
    threadId: "parent",
    runId: "run1",
    origin: "provider_native",
    driver: "claudeAgent",
    providerInstanceId: "claudeAgent",
    childThreadId: `child-${id}`,
    prompt: "Read the wrangler logs\nand more",
    title: `Agent ${id}`,
    model: "claude-haiku-5-5",
    status: "running",
    progress: "Reading wrangler.toml",
    result: null,
    startedAt: at(0),
    completedAt: null,
    updatedAt: at(0),
    ...fields,
  }) as unknown as OrchestrationV2Subagent;
const item = (subagentId: string, fields: Record<string, unknown> = {}) =>
  ({ type: "subagent", id: `item-${subagentId}`, subagentId, origin: "provider_native", driver: "claudeAgent", providerInstanceId: "claudeAgent", childThreadId: null, prompt: "", progress: undefined, result: null, status: "running", title: null, startedAt: at(0), completedAt: null, updatedAt: at(0), ...fields }) as unknown as SubagentItem;
const thread = (id: string, fields: Record<string, unknown> = {}) =>
  ({
    id,
    title: id,
    projectId: "p1",
    providerInstanceId: "opencode_command_code",
    modelSelection: { instanceId: "opencode_command_code", model: "hub/commandcode/z-ai/glm-5.3-flash", options: [{ id: "variant", value: "high" }] },
    creationSource: "mcp",
    lineage: { parentThreadId: "parent", relationshipToParent: "subagent", rootThreadId: "parent" },
    status: "completed",
    activeRunId: null,
    latestRunId: "r",
    pendingRuntimeRequest: null,
    lastError: null,
    latestVisibleMessage: null,
    createdAt: at(5),
    latestRunStartedAt: at(5),
    latestRunCompletedAt: at(9),
    ...fields,
  }) as unknown as ThreadShell;
const shellOf = (...threads: ThreadShell[]): ShellState => ({ sequence: 1, projects: new Map(), threads: new Map(threads.map((x) => [x.id as string, x])) });
type Projection = Pick<OrchestrationV2ThreadProjection, "subagents" | "runs" | "visibleTurnItems">;
const projection = (fields: { subagents?: OrchestrationV2Subagent[]; items?: { type: string; subagentId?: string; runId?: string; startedAt: DateTime.Utc }[]; runs?: { id: string; requestedAt: DateTime.Utc }[] }) =>
  ({ subagents: fields.subagents ?? [], runs: fields.runs ?? [], visibleTurnItems: (fields.items ?? []).map((i) => ({ item: { updatedAt: i.startedAt, ...i } })) }) as unknown as Projection;

test("a running provider subagent: progress line, model, stoppable", () => {
  const [card] = subagentCards([item("a")], { subagents: [subagent("a")] });
  assert.deepEqual(card, {
    id: "a",
    kind: "subagent",
    title: "Agent a",
    model: { instanceId: "claudeAgent", model: "claude-haiku-5-5", label: "claude-haiku-5-5", provider: "claudeAgent", effort: null },
    agentType: null,
    status: "running",
    line: "Reading wrangler.toml",
    startedAt: t(0),
    completedAt: null,
    childThreadId: "child-a",
    canStop: true,
  });
});

test("a finished subagent shows the first line of its result and can't be stopped", () => {
  const card = agentCard({ subagent: subagent("a", { status: "completed", result: "Done: two unused imports.\nDetails...", completedAt: at(3) }) });
  assert.equal(card.status, "done");
  assert.equal(card.line, "Done: two unused imports.");
  assert.equal(card.completedAt, t(3));
  assert.equal(card.canStop, false);
});

test("an item without a record falls back to the item and the prompt", () => {
  const card = agentCard({ item: item("x", { prompt: "Find the bug\nin detail", status: "interrupted", childThreadId: "c" }) });
  assert.equal(card.title, "Find the bug");
  assert.equal(card.status, "stopped");
  assert.equal(card.childThreadId, "c");
  assert.equal(card.canStop, false);
});

test("an app-owned task is a delegated card with its model's effort", () => {
  const card = agentCard({ subagent: subagent("d", { origin: "app_owned", driver: "opencode", providerInstanceId: "opencode_command_code", modelSelection: { instanceId: "opencode_command_code", model: "glm", options: [{ id: "variant", value: "high" }] } }) });
  assert.equal(card.kind, "delegated");
  assert.deepEqual(card.model, { instanceId: "opencode_command_code", model: "glm", label: "glm", provider: "opencode", effort: "high" });
});

test("a delegated child thread with no record becomes a card from the shell", () => {
  const card = agentCard({ child: thread("council-glm", { title: "Council R1: GLM edge cases" }) });
  assert.equal(card.kind, "delegated");
  assert.equal(card.status, "done");
  assert.equal(card.startedAt, t(5));
  assert.equal(card.completedAt, t(9));
  assert.equal(card.childThreadId, "council-glm");
  assert.equal(card.canStop, false);
});

test("child thread states map to card statuses", () => {
  assert.equal(agentCard({ child: thread("c", { activeRunId: "r", status: "running" }) }).status, "running");
  assert.equal(agentCard({ child: thread("c", { activeRunId: "r", status: "running", pendingRuntimeRequest: { id: "q" } }) }).status, "waiting");
  assert.equal(agentCard({ child: thread("c", { status: "failed", lastError: "boom" }) }).line, "boom");
  assert.equal(agentCard({ child: thread("c", { status: "interrupted" }) }).status, "stopped");
});

test("findings: numbered items in a reviewer's result, nothing for other agents", () => {
  const review = "Report written.\n\n1. **HIGH** dup row\n2. **MEDIUM** reminder\n   1. nested detail\n3. LOW nit";
  assert.equal(findingsCount("Council R1: DeepSeek edge cases", review), 3);
  assert.equal(findingsCount("Spec review", "- **High** one\n- **low** two\n- context"), 2);
  assert.equal(findingsCount("Ponytail review", "No findings. LGTM."), 0);
  assert.equal(findingsCount("Ponytail review", "Looked around."), null);
  assert.equal(findingsCount("Port T3 message rows", review), null);
  const card = agentCard({ subagent: subagent("r", { title: "Council R2: caveman review", status: "completed", result: review }) });
  assert.equal(card.findings, 3);
});

test("child rows: agents with no visible item, grouped by run, window-clipped", () => {
  const p = projection({
    runs: [
      { id: "run1", requestedAt: at(1) },
      { id: "run2", requestedAt: at(20) },
    ],
    items: [
      { type: "user_message", startedAt: at(2) },
      { type: "subagent", subagentId: "seen", startedAt: at(3) },
    ],
    subagents: [subagent("seen", { childThreadId: "c-seen" }), subagent("hidden", { runId: "run2", startedAt: at(21), childThreadId: "c-hidden" }), subagent("old", { startedAt: at(0) })],
  });
  const shell = shellOf(
    thread("c-seen"),
    thread("c-hidden"),
    thread("council-1", { createdAt: at(22) }),
    thread("council-2", { createdAt: at(23) }),
    thread("early", { createdAt: at(1) }),
    thread("fork", { createdAt: at(24), lineage: { parentThreadId: "parent", relationshipToParent: "fork", rootThreadId: "parent" } }),
    thread("elsewhere", { createdAt: at(24), lineage: { parentThreadId: "other", relationshipToParent: "subagent", rootThreadId: "other" } }),
  );
  const rows = childAgentRows(p, shell, "parent");
  assert.deepEqual(
    rows.map((r) => [r.id, r.at, r.cards.map((c) => c.id)]),
    [["agents:run2", t(21), ["hidden", "council-1", "council-2"]]],
  );
});

test("mergeByTime puts extra rows before the first later row, ties after", () => {
  const rows = [{ at: 1, id: "a" }, { at: 5, id: "b" }];
  assert.deepEqual(mergeByTime(rows, [{ at: 9, id: "z" }, { at: 3, id: "x" }, { at: 5, id: "y" }]).map((r) => r.id), ["a", "x", "b", "y", "z"]);
});

test("family: tree order with roles, depth and the open thread marked", () => {
  const root = thread("parent", { lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: "parent" }, creationSource: "web", createdAt: at(0) });
  const members = familyMembers(
    [
      thread("delegated-b", { createdAt: at(6) }),
      root,
      thread("delegated-a", { createdAt: at(2) }),
      thread("sub-of-a", { creationSource: "provider", createdAt: at(3), lineage: { parentThreadId: "delegated-a", relationshipToParent: "subagent", rootThreadId: "parent" } }),
      thread("side", { createdAt: at(7), lineage: { parentThreadId: "parent", relationshipToParent: "fork", rootThreadId: "parent", sideChat: true } }),
    ],
    "sub-of-a",
  );
  assert.deepEqual(
    members.map((m) => [m.id, m.role, m.depth, m.current]),
    [
      ["parent", "orchestrator", 0, false],
      ["delegated-a", "delegated", 1, false],
      ["sub-of-a", "subagent", 2, true],
      ["delegated-b", "delegated", 1, false],
      ["side", "sideChat", 1, false],
    ],
  );
});

test("child rows: a run that starts before the window keeps its agents", () => {
  const p = projection({
    runs: [{ id: "run1", requestedAt: at(1) }],
    items: [{ type: "assistant_message", runId: "run1", startedAt: at(4) }],
    subagents: [subagent("early-in-run", { startedAt: at(2) })],
  });
  assert.deepEqual(childAgentRows(p, null, "parent").map((r) => r.cards.map((c) => c.id)), [["early-in-run"]]);
});

test("family: a provider subagent takes its status and times from the parent's record", () => {
  const root = thread("parent", { lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: "parent" }, creationSource: "web", createdAt: at(0) });
  const sub = thread("child-a", { creationSource: "provider", status: "idle", latestRunId: null, latestRunStartedAt: null, latestRunCompletedAt: null, createdAt: at(1) });
  const [, alone] = familyMembers([root, sub], "parent");
  assert.equal(alone?.status, "done");
  const [, recorded] = familyMembers([root, sub], "parent", [subagent("a", { startedAt: at(1) })]);
  assert.equal(recorded?.status, "running");
  assert.equal(recorded?.startedAt, t(1));
});
