// Records a thread's projection from the live T3 server as a replay fixture (test/replay/fixtures).
// Read-only: one orchestration.subscribeShell or subscribeThread snapshot through the extension's own
// connection code; nothing is sent, approved or stopped. Token from ~/.t3-dock-dev-token (as test/live).
//
//   node test/replay/record.ts                                  lists recent threads
//   node test/replay/record.ts <threadId> <name> [--items=500]  writes test/replay/fixtures/<name>.json.gz
//
// Keeps the last --items visible turn items (default 500), like a bounded snapshot. Free text is
// scrambled by default (letters -> x, digits -> 0; markdown, code structure and lengths kept) so a
// fixture carries no conversation content or pasted secrets; --raw keeps it (don't commit that).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import os from "node:os";
import path from "node:path";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { OrchestrationV2ThreadProjection, ThreadId } from "@t3tools/contracts";
import { applyThreadStreamItem, initialThreadStreamState } from "@t3tools/client-runtime/state/thread-stream";
import { Connection, connectionLayer } from "../../src/t3/connection.ts";
import { TokenStore } from "../../src/t3/tokens.ts";

const server = process.env.T3DOCK_URL ?? "http://localhost:3773";
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const raw = process.argv.includes("--raw");
const [threadId, name] = args;
const keep = Number(process.argv.find((a) => a.startsWith("--items="))?.slice(8) ?? 500);

const devTokens = Layer.effect(
  TokenStore,
  Effect.gen(function* () {
    const token = readFileSync(path.join(os.homedir(), ".t3-dock-dev-token"), "utf8").trim();
    return TokenStore.of({ get: () => Effect.succeed(token), set: () => Effect.void, forget: () => Effect.void, changes: yield* PubSub.unbounded<void>() });
  }),
);

/** Fields holding free text (messages, commands, output, tool input, paths). Ids, enums and dates aren't. */
const CONTENT = new Set(["text", "input", "code", "prompt", "result", "output", "aggregatedOutput", "stdout", "stderr", "command", "summary", "detail", "message", "query", "label", "description", "title", "content", "markdown", "diff", "patch", "path", "paths", "filePath", "fileName", "viewedImagePath", "worktreePath", "cwd", "progress", "name", "question", "header", "answers"]);

const blur = (text: string) => text.replace(/\p{L}/gu, "x").replace(/\p{N}/gu, "0");

/** Copies `value` with every string under a CONTENT key blurred. */
function scramble(value: unknown, inContent = false): unknown {
  if (typeof value === "string") return inContent ? blur(value) : value;
  if (Array.isArray(value)) return value.map((v) => scramble(v, inContent));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scramble(v, inContent || CONTENT.has(k))]));
}

const codec = Schema.toCodecJson(OrchestrationV2ThreadProjection);
const encode = Schema.encodeSync(codec);
const decode = Schema.decodeUnknownSync(codec);

const listThreads = Effect.gen(function* () {
  const connection = yield* Connection;
  const item = yield* connection.stream((rpc) => rpc["orchestration.subscribeShell"]({})).pipe(Stream.runHead);
  if (item._tag !== "Some" || item.value.kind !== "snapshot") return yield* Effect.die("no shell snapshot");
  const threads = [...item.value.snapshot.threads].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 25);
  for (const t of threads) process.stdout.write(`${t.id}  ${t.title}\n`);
});

const recordThread = (id: string, fixture: string) =>
  Effect.gen(function* () {
    const connection = yield* Connection;
    let state = initialThreadStreamState;
    yield* connection.stream((rpc) => rpc["orchestration.subscribeThread"]({ threadId: ThreadId.make(id) })).pipe(
      Stream.map((item) => (state = applyThreadStreamItem(state, item))),
      Stream.takeUntil((current) => current.projection !== null),
      Stream.runDrain,
    );
    const full = state.projection;
    if (full === null) return yield* Effect.die("no thread snapshot");
    const visibleTurnItems = full.visibleTurnItems.slice(-keep);
    const ids = new Set(visibleTurnItems.map((v) => v.item.id));
    const projection = { ...full, visibleTurnItems, turnItems: full.turnItems.filter((item) => ids.has(item.id)) };
    const json = raw ? encode(projection) : scramble(encode(projection));
    decode(json); // A fixture that doesn't decode is useless; fail here, not in the test.
    const dir = path.join(import.meta.dirname, "fixtures");
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${fixture}.json.gz`);
    writeFileSync(file, gzipSync(JSON.stringify(json), { level: 9 }));
    process.stdout.write(`${file}: ${visibleTurnItems.length} of ${full.visibleTurnItems.length} visible items${raw ? " (raw text: don't commit)" : ""}\n`);
  });

const program: Effect.Effect<void, unknown, Connection> = threadId === undefined ? listThreads : recordThread(threadId, name ?? threadId);

await Effect.runPromise(program.pipe(Effect.timeout("30 seconds"), Effect.provide(connectionLayer(() => server).pipe(Layer.provide(devTokens)))));
process.exit(0);
