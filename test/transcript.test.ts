import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as Schema from "effect/Schema";
import { OrchestrationV2ThreadProjection } from "@t3tools/contracts";
import { buildTranscript } from "../src/model/transcript.ts";
import type { TranscriptRow } from "../src/panel/protocol.ts";

// Real thread projections captured read-only from a T3 server (a few runs each, long text cut,
// token-like values redacted): test/fixtures/thread-*.json.
const load = (name: string) =>
  Schema.decodeUnknownSync(Schema.toCodecJson(OrchestrationV2ThreadProjection))(JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8")));
const busy = load("thread-busy.json");
const deploy = load("thread-deploy.json");

type Row<K extends TranscriptRow["kind"]> = Extract<TranscriptRow, { kind: K }>;
const ofKind = <K extends TranscriptRow["kind"]>(rows: readonly TranscriptRow[], kind: K) => rows.filter((r): r is Row<K> => r.kind === kind);

for (const [name, projection] of [["busy", busy], ["deploy", deploy]] as const) {
  test(`${name}: ids are unique and every item type is known`, () => {
    const rows = buildTranscript(projection);
    assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
    assert.deepEqual(ofKind(rows, "unknown"), []);
  });

  test(`${name}: work and thinking fold into far fewer rows than turn items`, () => {
    const rows = buildTranscript(projection);
    assert.ok(rows.length < projection.visibleTurnItems.length * 0.7, `${rows.length} rows for ${projection.visibleTurnItems.length} items`);
    for (const work of ofKind(rows, "work")) assert.ok(work.entries.some((e) => e.kind !== "thought"), "a work row has real work");
  });

  test(`${name}: finished turns fold their steps above the final answer`, () => {
    const rows = buildTranscript(projection);
    const indexOf = new Map(rows.map((r, i) => [r.id, i]));
    const turns = ofKind(rows, "turn");
    assert.ok(turns.length > 0);
    for (const turn of turns) {
      const index = indexOf.get(turn.id) ?? -1;
      assert.equal(rows[index + 1]?.kind ?? "assistant", "assistant", "a turn row sits right above its answer");
      for (const id of turn.foldedIds ?? []) {
        const at = indexOf.get(id);
        assert.ok(at !== undefined, `folded row ${id} exists`);
        assert.ok(at < index, "folded rows come before their turn row");
        assert.ok(rows[at]?.kind !== "user" && rows[at]?.kind !== "divider");
      }
    }
  });
}

test("busy: user message with an image, compaction divider, question card, subagent card", () => {
  const rows = buildTranscript(busy, { urls: { get: (id) => `https://t3.test/${id}` } });
  const withImage = ofKind(rows, "user").find((r) => r.attachments.length > 0);
  assert.ok(withImage);
  const [image] = withImage.attachments;
  assert.equal(image?.kind, "image");
  assert.equal(image?.url, `https://t3.test/${image?.id}`);
  // The image's context record is the attachment itself: no duplicate chip.
  assert.deepEqual(withImage.contexts, []);

  assert.equal(ofKind(rows, "divider")[0]?.text, "Context compacted (676k to 26k tokens)");

  const question = ofKind(rows, "question")[0];
  assert.equal(question?.status, "answered");
  assert.ok((question?.questions.length ?? 0) > 0);

  const agents = ofKind(rows, "agents")[0];
  assert.equal(agents?.cards[0]?.title, "Spec T3 web thread layout");
  assert.equal(agents?.cards[0]?.status, "done");
});

test("busy: without signed URLs images wait for one", () => {
  const image = ofKind(buildTranscript(busy), "user").flatMap((r) => r.attachments)[0];
  assert.equal(image?.url, null);
});

test("deploy: a run steered mid-way gets a fold per answer, and only the last offers the diff", () => {
  const turns = ofKind(buildTranscript(deploy), "turn");
  const earlier = turns.filter((t) => t.id !== `turn:${t.runId}`);
  assert.ok(earlier.length > 0);
  const ids = new Set(turns.map((t) => t.id));
  for (const turn of earlier) {
    assert.equal(turn.diffable, false);
    assert.ok(ids.has(`turn:${turn.runId}`), "the run's own turn row follows");
  }
});

test("deploy: secret card, web searches and checkpoint file counts", () => {
  const rows = buildTranscript(deploy);
  const secret = ofKind(rows, "secret")[0];
  assert.ok(secret);
  assert.equal(secret.requestId, secret.id);
  assert.deepEqual(secret.fields.map((f) => f.name), ["secret"]);
  assert.equal(secret.status, "ended");
  assert.ok(ofKind(rows, "work").some((r) => r.entries.some((e) => e.kind === "search" && e.web)));
  assert.ok(ofKind(rows, "turn").some((t) => t.filesChanged > 0 && t.diffable === true));
});
