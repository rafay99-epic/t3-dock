import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as Schema from "effect/Schema";
import { OrchestrationV2RuntimeRequest, OrchestrationV2ThreadProjection, OrchestrationV2TurnItem, RunId } from "@t3tools/contracts";
import { buildTranscript, workSummary } from "../src/model/transcript.ts";
import type { TranscriptRow, WorkEntryView } from "../src/panel/protocol.ts";

// The grouping and auto-collapse rules over small synthetic threads. Items are decoded from JSON with
// T3's own schemas; the thread and run records come from a real fixture.
const decodeProjection = Schema.decodeUnknownSync(Schema.toCodecJson(OrchestrationV2ThreadProjection));
const decodeItem = Schema.decodeUnknownSync(Schema.toCodecJson(OrchestrationV2TurnItem));
const decodeRequest = Schema.decodeUnknownSync(Schema.toCodecJson(OrchestrationV2RuntimeRequest));
const base = decodeProjection(JSON.parse(readFileSync(new URL("fixtures/thread-deploy.json", import.meta.url), "utf8")));
const templateRun = base.runs[0] ?? assert.fail("fixture has no run");

type Item = typeof OrchestrationV2TurnItem.Type;
type Row<K extends TranscriptRow["kind"]> = Extract<TranscriptRow, { kind: K }>;
const ofKind = <K extends TranscriptRow["kind"]>(rows: readonly TranscriptRow[], kind: K) => rows.filter((r): r is Row<K> => r.kind === kind);

let ordinal = 0;
const at = (s: number) => new Date(Date.UTC(2026, 10, 29, 12, 0, s)).toISOString();

/** A turn item of `type` in run `runId`, decoded with T3's schema. */
function item(runId: string, type: string, fields: Record<string, unknown> = {}): Item {
  const n = ++ordinal;
  return decodeItem({
    id: `item-${n}`,
    threadId: base.thread.id,
    runId,
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: n,
    status: "completed",
    title: null,
    startedAt: at(n),
    completedAt: at(n + 1),
    updatedAt: at(n + 1),
    type,
    ...fields,
  });
}

const user = (runId: string, text = "do it") => item(runId, "user_message", { createdBy: "user", creationSource: "web", messageId: `m-${ordinal + 1}`, inputIntent: "turn_start", text, attachments: [] });
const assistant = (runId: string, text = "ok") => item(runId, "assistant_message", { messageId: `m-${ordinal + 1}`, text, streaming: false });
const command = (runId: string, input: string, fields: Record<string, unknown> = {}) => item(runId, "command_execution", { input, exitCode: 0, ...fields });
const thought = (runId: string) => item(runId, "reasoning", { text: "thinking", streaming: false });
const edit = (runId: string, fileName: string) => item(runId, "file_change", { fileName });
const read = (runId: string, path: string) => item(runId, "dynamic_tool", { toolName: "Read", input: { file_path: path } });

function thread(runs: Record<string, typeof templateRun.status>, items: readonly Item[], requests: readonly unknown[] = []) {
  return {
    ...base,
    runs: Object.entries(runs).map(([id, status]) => ({ ...templateRun, id: RunId.make(id), status })),
    checkpoints: [],
    subagents: [],
    messages: [],
    runtimeRequests: requests.map((r) => decodeRequest(r)),
    visibleTurnItems: items.map((i, position) => ({ position, visibility: "local" as const, sourceThreadId: i.threadId, sourceItemId: i.id, item: i })),
  };
}

test("consecutive work and the thinking between it fold into one work row", () => {
  const rows = buildTranscript(thread({ r1: "running" }, [user("r1"), thought("r1"), command("r1", "ls"), read("r1", "/a/x.ts"), thought("r1"), edit("r1", "/a/x.ts"), command("r1", "pnpm test")]));
  const work = ofKind(rows, "work");
  assert.equal(work.length, 1);
  assert.equal(work[0]?.entries.length, 6);
  assert.equal(work[0]?.summary, "Ran 2 commands, edited 1 file, read 1 file");
});

test("an assistant message splits work groups", () => {
  const rows = buildTranscript(thread({ r1: "running" }, [user("r1"), command("r1", "ls"), assistant("r1", "looking"), command("r1", "pwd")]));
  assert.deepEqual(rows.map((r) => r.kind), ["user", "work", "assistant", "work"]);
});

test("thinking alone is a reasoning row", () => {
  const rows = buildTranscript(thread({ r1: "running" }, [user("r1"), thought("r1"), thought("r1"), assistant("r1")]));
  assert.deepEqual(rows.map((r) => r.kind), ["user", "reasoning", "assistant"]);
  assert.equal(ofKind(rows, "reasoning")[0]?.durationMs, 2000);
});

test("live work is open and says what it's doing; no turn row while the run goes", () => {
  const rows = buildTranscript(thread({ r1: "running" }, [user("r1"), command("r1", "ls"), command("r1", "pnpm test", { status: "running", completedAt: null })]));
  const [work] = ofKind(rows, "work");
  assert.equal(work?.status, "running");
  assert.equal(work?.defaultOpen, true);
  assert.equal(work?.summary, "Running pnpm test");
  assert.deepEqual(ofKind(rows, "turn"), []);
});

test("a live group counts long or parallel commands instead of repeating them", () => {
  const live = { status: "running", completedAt: null } as const;
  const long = buildTranscript(thread({ r1: "running" }, [user("r1"), command("r1", "pnpm turbo run build --filter=web", live)]));
  assert.equal(ofKind(long, "work")[0]?.summary, "Running a command");
  const two = buildTranscript(thread({ r1: "running" }, [user("r1"), command("r1", "ls", live), command("r1", "pwd", live)]));
  assert.equal(ofKind(two, "work")[0]?.summary, "Running 2 commands");
  const tool = buildTranscript(thread({ r1: "running" }, [user("r1"), item("r1", "dynamic_tool", { toolName: "mcp__figma__use_figma", title: "Create the settings frame", input: {}, ...live })]));
  assert.equal(ofKind(tool, "work")[0]?.summary, "Running a tool");
});

test("a failed tool carries its error text when T3 sent the output", () => {
  const failed = { toolName: "loud_Write", input: {}, status: "failed" } as const;
  const rows = buildTranscript(thread({ r1: "completed" }, [user("r1"), item("r1", "dynamic_tool", { ...failed, output: { error: "EACCES:\n permission denied" } }), item("r1", "dynamic_tool", { ...failed, outputOmitted: true })]));
  const tools = ofKind(rows, "work").flatMap((w) => w.entries).filter((e) => e.kind === "tool");
  assert.deepEqual(tools.map((e) => e.error), ["EACCES: permission denied", undefined]);
});

test("a finished turn folds its work and commentary above the final answer", () => {
  const items = [user("r1"), command("r1", "ls"), assistant("r1", "checking"), edit("r1", "/a/x.ts"), assistant("r1", "done")];
  const rows = buildTranscript(thread({ r1: "completed" }, items));
  assert.deepEqual(rows.map((r) => r.kind), ["user", "work", "assistant", "work", "turn", "assistant"]);
  const [turn] = ofKind(rows, "turn");
  assert.deepEqual(turn?.foldedIds, [rows[1]?.id, rows[2]?.id, rows[3]?.id]);
  assert.equal(turn?.filesChanged, 1);
  for (const work of ofKind(rows, "work")) assert.equal(work.defaultOpen, false);
});

test("a quick answer with nothing to fold gets no turn row", () => {
  const rows = buildTranscript(thread({ r1: "completed" }, [user("r1"), assistant("r1")]));
  assert.deepEqual(rows.map((r) => r.kind), ["user", "assistant"]);
});

test("failed work stays open and says so", () => {
  const rows = buildTranscript(thread({ r1: "completed" }, [user("r1"), command("r1", "pnpm build", { exitCode: 1 }), command("r1", "ls"), assistant("r1")]));
  const [work] = ofKind(rows, "work");
  assert.equal(work?.status, "failed");
  assert.equal(work?.defaultOpen, true);
  assert.equal(work?.summary, "Ran 2 commands (1 failed)");
});

test("an item still marked running in an ended run shows as done", () => {
  const rows = buildTranscript(thread({ r1: "interrupted" }, [user("r1"), command("r1", "sleep 100", { status: "running", completedAt: null }), assistant("r1")]));
  assert.equal(ofKind(rows, "work")[0]?.status, "done");
  assert.equal(ofKind(rows, "turn")[0]?.interrupted, true);
});

test("a pending approval is never folded; a declined one shows as denied", () => {
  const approval = (runId: string, requestId: string) => item(runId, "approval_request", { requestId, requestKind: "command", prompt: "rm -rf build", status: "waiting" });
  const request = (id: string, status: string, decision?: string) => ({
    id,
    nodeId: "n",
    providerTurnId: null,
    nativeRequestRef: null,
    kind: "command",
    status,
    responseCapability: { type: "message" },
    createdAt: at(0),
    resolvedAt: null,
    ...(decision ? { decision } : {}),
  });
  const items = [user("r1"), command("r1", "ls"), approval("r1", "q1"), approval("r1", "q2"), assistant("r1")];
  const rows = buildTranscript(thread({ r1: "completed" }, items, [request("q1", "pending"), request("q2", "resolved", "decline")]));
  const [pending, denied] = ofKind(rows, "approval");
  assert.equal(pending?.status, "pending");
  assert.equal(denied?.status, "denied");
  assert.equal(pending?.title, "Run this command?");
  const folded = ofKind(rows, "turn")[0]?.foldedIds ?? [];
  assert.ok(!folded.includes(pending?.id ?? ""));
  assert.ok(folded.includes(denied?.id ?? ""));
});

test("tool calls another card shows are hidden", () => {
  const rows = buildTranscript(thread({ r1: "running" }, [user("r1"), item("r1", "dynamic_tool", { toolName: "AskUserQuestion", input: {} }), command("r1", "ls")]));
  assert.equal(ofKind(rows, "work")[0]?.entries.length, 1);
});

test("a model switch on a message adds a divider above it", () => {
  const switched = item("r1", "user_message", {
    createdBy: "user",
    creationSource: "web",
    messageId: "m-x",
    inputIntent: "turn_start",
    text: "go",
    attachments: [],
    modelSwitch: { from: { instanceId: "claudeAgent", model: "claude-opus-5-5" }, to: { instanceId: "claudeAgent", model: "claude-fable-5" } },
  });
  const rows = buildTranscript(thread({ r1: "running" }, [switched]));
  assert.deepEqual(rows.map((r) => r.kind), ["divider", "user"]);
  assert.equal(ofKind(rows, "divider")[0]?.text, "Switched to claude-fable-5");
});

test("summary wording", () => {
  const entry = (e: Partial<WorkEntryView> & Pick<WorkEntryView, "kind">): WorkEntryView => {
    const common = { id: String(++ordinal), status: "done" as const };
    switch (e.kind) {
      case "command":
        return { ...common, kind: "command", command: "ls", exitCode: 0, durationMs: null, outputTail: null };
      case "search":
        return { ...common, kind: "search", query: "x", web: "web" in e && e.web === true };
      case "tool":
        return { ...common, kind: "tool", title: "figma: Use Figma", detail: null };
      default:
        return { ...common, kind: "thought", text: "", durationMs: null };
    }
  };
  assert.equal(workSummary([entry({ kind: "command" })]), "Ran 1 command");
  assert.equal(workSummary([entry({ kind: "search" }), entry({ kind: "search" }), entry({ kind: "search", web: true })]), "Searched the code 2 times, searched the web");
  assert.equal(workSummary([entry({ kind: "tool" }), entry({ kind: "tool" })]), "Used 2 tools");
  assert.equal(workSummary([entry({ kind: "thought" })]), "Thought it over");
});
