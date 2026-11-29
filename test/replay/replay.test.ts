// Replays recorded thread projections (test/replay/fixtures/*.json.gz, made by record.ts) through the
// host pipeline, transcriptRows -> diffRows, with no server. Checks that real data builds without
// throwing, that a streamed token patches one row, and that a full rebuild stays inside the frame
// budget: the provider rebuilds the transcript on every coalesced update (src/panel/provider.ts).
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import * as Schema from "effect/Schema";
import { OrchestrationV2ThreadProjection } from "@t3tools/contracts";
import { diffRows, emptyRowsSnapshot, isEmptyPatch } from "../../src/model/patch.ts";
import { transcriptRows } from "../../src/model/transcript.ts";

/**
 * Median full rebuild budget per fixture (rows + patch): one 60 Hz frame, since the provider rebuilds at
 * most once per frame while a thread streams. Measured 2026-11-29 on an M-series Mac: under 1 ms for
 * 500 items, about 2 ms for 1561, so this catches quadratic regressions with room for slow CI.
 * T3DOCK_REPLAY_BUDGET_MS overrides.
 */
const BUDGET_MS = Number(process.env.T3DOCK_REPLAY_BUDGET_MS ?? 16);
const RUNS = 7;

type Projection = typeof OrchestrationV2ThreadProjection.Type;
const decode = Schema.decodeUnknownSync(Schema.toCodecJson(OrchestrationV2ThreadProjection));

const fixtures = globSync(path.join(import.meta.dirname, "fixtures", "*.json.gz")).map((file) => ({
  name: path.basename(file, ".json.gz"),
  projection: decode(JSON.parse(gunzipSync(readFileSync(file)).toString("utf8"))),
}));

/** The full host pipeline for one update, from an empty panel. */
const pipeline = (projection: Projection) => diffRows(emptyRowsSnapshot, transcriptRows(projection));

const median = (values: readonly number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? Number.NaN;

/** The projection with one more token on its last assistant message, as a stream update would leave it. */
function withStreamedToken(projection: Projection): Projection | null {
  const index = projection.visibleTurnItems.findLastIndex((v) => v.item.type === "assistant_message");
  const target = projection.visibleTurnItems[index];
  if (target === undefined || target.item.type !== "assistant_message") return null;
  const visibleTurnItems = projection.visibleTurnItems.with(index, { ...target, item: { ...target.item, text: `${target.item.text} token` } });
  return { ...projection, visibleTurnItems };
}

test("replay fixtures are present", () => {
  assert.ok(fixtures.length > 0, "record one with: node test/replay/record.ts <threadId> <name>");
});

for (const { name, projection } of fixtures) {
  const items = projection.visibleTurnItems.length;

  test(`${name}: builds unique rows from ${items} items`, () => {
    const rows = transcriptRows(projection);
    assert.ok(rows.length > 0);
    assert.equal(new Set(rows.map((row) => row.id)).size, rows.length, "row ids must be unique for patches to target them");
    const { patch, next } = pipeline(projection);
    assert.equal(patch.upsert.length, rows.length);
    assert.ok(isEmptyPatch(diffRows(next, transcriptRows(projection)).patch), "an unchanged projection must produce an empty patch");
  });

  test(`${name}: a streamed token patches only what changed`, (t) => {
    const streamed = withStreamedToken(projection);
    if (streamed === null) return t.skip("no assistant message");
    const { next } = pipeline(projection);
    const { patch } = diffRows(next, transcriptRows(streamed));
    assert.equal(patch.remove.length, 0);
    assert.equal(patch.order, null);
    assert.ok(patch.upsert.length >= 1 && patch.upsert.length <= 2, `expected 1-2 changed rows, got ${patch.upsert.length}`);
  });

  test(`${name}: full rebuild under ${BUDGET_MS} ms (median of ${RUNS})`, () => {
    pipeline(projection); // warm up the JIT and caches
    const times = Array.from({ length: RUNS }, () => {
      const start = performance.now();
      pipeline(projection);
      return performance.now() - start;
    });
    const ms = median(times);
    assert.ok(ms < BUDGET_MS, `${name}: ${ms.toFixed(1)} ms for ${items} items (budget ${BUDGET_MS} ms)`);
  });
}
