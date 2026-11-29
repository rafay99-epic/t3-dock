// Panel intents for the reading features (the transcript): native diffs for one edit or a whole turn,
// full and live command output for an expanded entry, and signed URLs for message images. Return null
// for intents this module doesn't handle. Read-only toward T3: nothing here sends or changes anything.
import * as path from "node:path";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as vscode from "vscode";
import { ThreadId, TurnItemId, type OrchestrationV2ThreadProjection, type OrchestrationV2TurnItem } from "@t3tools/contracts";
import { turnPatches } from "../../editor/turnDiff.ts";
import { attachmentUrls } from "../../model/transcript/attachments.ts";
import { plainTerminalText } from "../../model/transcript/text.ts";
import { Connection } from "../../t3/connection.ts";
import type { Shell } from "../../t3/shell.ts";
import { Threads } from "../../t3/threads.ts";
import { DiffDocuments, openPatch, openPatchSources } from "../../views/diff.ts";
import { findFilePatch, parseUnifiedDiff } from "../../views/patch.ts";
import type { PanelIntent } from "../protocol.ts";
import type { PanelContext } from "../intents.ts";

type Requirements = Connection | Threads | Shell | Scope.Scope;

export function readingIntent(intent: PanelIntent, ctx: PanelContext): Effect.Effect<void, unknown, Requirements> | null {
  switch (intent.type) {
    case "openEditDiff":
      return openEditDiff(ctx, intent.itemId);
    case "openTurnDiff":
      return openTurnDiff(ctx, intent.runId);
    case "loadCommandOutput":
      return loadCommandOutput(ctx, intent.itemId);
    case "watchCommandOutput":
      return intent.watch ? watchCommandOutput(ctx, intent.itemId) : unwatchCommandOutput(ctx, intent.itemId);
    case "signAttachments":
      return signAttachments(ctx, intent.ids);
    default:
      return null;
  }
}

/** The thread the panel shows, or a failure when none is open. */
const openThreadId = (ctx: PanelContext) =>
  SubscriptionRef.get(ctx.openThread).pipe(Effect.flatMap((id) => (id === null ? Effect.fail(new Error("No thread is open")) : Effect.succeed(id))));

/** The open thread's current projection (it's already watched while the panel shows it). */
const projectionOf = (threadId: string) =>
  Effect.scoped(
    Effect.gen(function* () {
      const state = yield* (yield* Threads).watch(threadId);
      return (yield* SubscriptionRef.get(state)).projection;
    }),
  );

/** A turn item in full: getTurnItem has the bodies the stream leaves out (diffs, output). */
const fullTurnItem = (threadId: string, itemId: string) =>
  Effect.gen(function* () {
    const connection = yield* Connection;
    const result = yield* connection.call((rpc) => rpc["orchestration.getTurnItem"]({ threadId: ThreadId.make(threadId), itemId: TurnItemId.make(itemId) }));
    return result.item;
  });

const findItem = (projection: OrchestrationV2ThreadProjection | null, itemId: string) =>
  projection?.visibleTurnItems.find((v) => v.item.id === itemId)?.item ?? projection?.turnItems.find((i) => i.id === itemId);

let documents: DiffDocuments | undefined;
/** The "before" documents for diffs; registered once, on the first diff opened. */
const diffDocuments = () => (documents ??= new DiffDocuments());

const promise = (f: () => Thenable<unknown> | Promise<unknown>) => Effect.promise(() => Promise.resolve(f()));
const inform = (message: string) => Effect.sync(() => void vscode.window.showInformationMessage(message));

type FileChange = Extract<OrchestrationV2TurnItem, { type: "file_change" }>;

/**
 * A unified patch for one file change from its own fields, with the absolute path in the headers so
 * it opens against the real file (root "/"). Null when the item carries no diff.
 */
export function fileChangePatch(item: Pick<FileChange, "fileName" | "diffStr" | "oldStr" | "newStr">): string | null {
  const name = item.fileName.replaceAll("\\", "/").replace(/^\/+/, "");
  const header = `diff --git a/${name} b/${name}\n--- a/${name}\n+++ b/${name}\n`;
  const hunkStart = item.diffStr ? item.diffStr.search(/^@@ /m) : -1;
  if (item.diffStr && hunkStart !== -1) return header + item.diffStr.slice(hunkStart);
  if (item.newStr !== undefined || item.oldStr !== undefined) {
    const lines = (text: string | undefined) => (text ? text.replace(/\n$/, "").split("\n") : []);
    const before = lines(item.oldStr);
    const after = lines(item.newStr);
    const body = [...before.map((l) => `-${l}`), ...after.map((l) => `+${l}`)].join("\n");
    return `${header}@@ -1,${before.length} +1,${after.length} @@\n${body}\n`;
  }
  return null;
}

/** One edit in the native diff: the item's own patch, else that file's part of its turn's diff. */
function openEditDiff(ctx: PanelContext, itemId: string) {
  return Effect.gen(function* () {
    const threadId = yield* openThreadId(ctx);
    const known = findItem(yield* projectionOf(threadId), itemId);
    const full = yield* fullTurnItem(threadId, itemId).pipe(Effect.orElseSucceed(() => null));
    const item = full ?? known;
    if (item?.type !== "file_change") return yield* inform("T3 has no file change for this item.");
    const own = fileChangePatch(item);
    if (own !== null) {
      yield* promise(() => openPatch(diffDocuments(), { title: path.basename(item.fileName), patch: own, workspaceRoot: "/", filePath: item.fileName }));
      return;
    }
    if (item.runId === null) return yield* inform(`T3 has no recorded change for ${path.basename(item.fileName)}.`);
    for (const source of yield* turnPatches(threadId, item.runId)) {
      const relative = source.root && path.isAbsolute(item.fileName) ? path.relative(source.root, item.fileName) : item.fileName;
      if (!findFilePatch(parseUnifiedDiff(source.patch), relative)) continue;
      yield* promise(() => openPatch(diffDocuments(), { title: path.basename(item.fileName), patch: source.patch, workspaceRoot: source.root, filePath: item.fileName }));
      return;
    }
    yield* inform(`T3 has no recorded change for ${path.basename(item.fileName)}.`);
  });
}

/** A whole turn in the multi-file diff editor, from its checkpoint range (orchestration.getTurnDiff). */
function openTurnDiff(ctx: PanelContext, runId: string) {
  return Effect.gen(function* () {
    const threadId = yield* openThreadId(ctx);
    const projection = yield* projectionOf(threadId);
    const run = projection?.runs.find((r) => r.id === runId);
    const title = `${projection?.thread.title || "Thread"}, turn ${run?.ordinal ?? ""}`.trim();
    const sources = yield* turnPatches(threadId, runId);
    if (sources.length === 0) return yield* inform("T3 recorded no file changes for this turn.");
    yield* promise(() => openPatchSources(diffDocuments(), title, sources));
  });
}

/** Output the panel holds at most; older text is cut and the frame marked truncated. */
const MAX_OUTPUT_CHARS = 200_000;

/** A command's full output (getTurnItem), for "Show full output". */
function loadCommandOutput(ctx: PanelContext, itemId: string) {
  return Effect.gen(function* () {
    const threadId = yield* openThreadId(ctx);
    const item = yield* fullTurnItem(threadId, itemId);
    if (item?.type !== "command_execution") return yield* Effect.logWarning("Command output requested for an item that isn't a command", { itemId });
    const text = plainTerminalText(item.output ?? "");
    const truncated = text.length > MAX_OUTPUT_CHARS;
    const running = item.status === "running" || item.status === "pending";
    yield* ctx.post({ type: "commandOutput", itemId, mode: "replace", text: truncated ? text.slice(-MAX_OUTPUT_CHARS) : text, truncated, running });
  });
}

/** Live output subscriptions per panel, by item id. */
const watchers = new WeakMap<PanelContext["view"], Map<string, Fiber.Fiber<void, unknown>>>();

function panelWatchers(ctx: PanelContext): Map<string, Fiber.Fiber<void, unknown>> {
  const existing = watchers.get(ctx.view);
  if (existing) return existing;
  const created = new Map<string, Fiber.Fiber<void, unknown>>();
  watchers.set(ctx.view, created);
  ctx.view.onDidDispose(() => {
    for (const fiber of created.values()) Effect.runFork(Fiber.interrupt(fiber));
    created.clear();
  });
  return created;
}

/**
 * Streams a running command's output to the panel while its entry is expanded
 * (orchestration.subscribeCommandOutput). Ends by itself when the command does.
 */
function watchCommandOutput(ctx: PanelContext, itemId: string) {
  return Effect.gen(function* () {
    const running = panelWatchers(ctx);
    if (running.has(itemId)) return;
    const threadId = yield* openThreadId(ctx);
    const connection = yield* Connection;
    const frames = connection
      .stream((rpc) => rpc["orchestration.subscribeCommandOutput"]({ threadId: ThreadId.make(threadId), itemId: TurnItemId.make(itemId) }))
      .pipe(
        Stream.takeUntil((frame) => !frame.running),
        Stream.runForEach((frame) =>
          ctx.post({ type: "commandOutput", itemId, mode: frame.kind, text: plainTerminalText(frame.text), truncated: frame.truncated, running: frame.running }),
        ),
        Effect.catchCause((cause) => Effect.logWarning("Command output stream ended", { itemId, cause })),
        Effect.ensuring(Effect.sync(() => running.delete(itemId))),
      );
    running.set(itemId, yield* Effect.forkDetach(frames));
  });
}

function unwatchCommandOutput(ctx: PanelContext, itemId: string) {
  return Effect.gen(function* () {
    const running = panelWatchers(ctx);
    const fiber = running.get(itemId);
    if (!fiber) return;
    running.delete(itemId);
    yield* Fiber.interrupt(fiber);
  });
}

/**
 * Signs display URLs for message images (assets.createUrl) into the host cache, then nudges the open
 * thread so its rows are rebuilt with them. Every requested id is signed again: the panel asks only
 * for images it has no working URL for.
 */
function signAttachments(ctx: PanelContext, ids: readonly string[]) {
  return Effect.gen(function* () {
    const threadId = yield* openThreadId(ctx);
    const connection = yield* Connection;
    const base = connection.baseUrl();
    const unique = [...new Set(ids)].slice(0, 50);
    let signed = 0;
    yield* Effect.forEach(
      unique,
      (attachmentId) =>
        connection.call((rpc) => rpc["assets.createUrl"]({ resource: { _tag: "attachment", attachmentId, disposition: "inline" } })).pipe(
          Effect.map((result) => {
            attachmentUrls.set(attachmentId, new URL(result.relativeUrl, base).toString(), result.expiresAt);
            signed++;
          }),
          Effect.catchCause((cause) => Effect.logWarning("Couldn't sign an attachment URL", { attachmentId, cause })),
        ),
      { concurrency: 4, discard: true },
    );
    if (signed === 0) return;
    // The provider re-renders on thread state changes; a shallow copy is a change with the same data.
    yield* Effect.scoped(
      Effect.gen(function* () {
        const state = yield* (yield* Threads).watch(threadId);
        yield* SubscriptionRef.update(state, (current) => ({ ...current }));
      }),
    );
  });
}
