// T3's recorded patches for one turn or a whole thread (orchestration.getTurnDiff / getFullThreadDiff),
// each with the folder its paths are relative to. Turn counts come from the thread's ready checkpoints
// (a checkpoint's appRunOrdinal), as T3 web's diff panel reads them. No vscode here.
import * as path from "node:path";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { ThreadId, type OrchestrationGetTurnDiffResult, type OrchestrationV2ThreadProjection } from "@t3tools/contracts";
import { Connection } from "../t3/connection.ts";
import { Shell } from "../t3/shell.ts";
import { Threads } from "../t3/threads.ts";

export interface PatchSource {
  readonly patch: string;
  /** The folder the patch's paths are relative to; null when the thread's folder is unknown. */
  readonly root: string | null;
}

type Projection = Pick<OrchestrationV2ThreadProjection, "checkpoints">;

/** A run's ready checkpoint: its turn count, and whether it changed any file. Undefined until captured. */
export function runCheckpoint(projection: Projection, runId: string): { readonly turnCount: number; readonly changed: boolean } | undefined {
  const ready = projection.checkpoints.filter((c) => c.runId === runId && c.status === "ready");
  const turnCount = ready.find((c) => c.appRunOrdinal !== null)?.appRunOrdinal;
  if (turnCount == null) return undefined;
  return { turnCount, changed: ready.some((c) => c.files.length > 0 || (c.filesTotal?.count ?? 0) > 0) };
}

/** The latest ready turn count, the end of a whole-thread diff; null before any. */
export function latestTurnCount(projection: Projection): number | null {
  let latest: number | null = null;
  for (const c of projection.checkpoints) {
    if (c.status === "ready" && c.appRunOrdinal !== null && (latest === null || c.appRunOrdinal > latest)) latest = c.appRunOrdinal;
  }
  return latest;
}

/** The thread folder's patch, then each other tracked repository's, skipping empty ones. */
export function patchSources(diff: Pick<OrchestrationGetTurnDiffResult, "diff" | "repositories">, cwd: string | null): PatchSource[] {
  const sources: PatchSource[] = diff.diff.trim() ? [{ patch: diff.diff, root: cwd }] : [];
  for (const repo of diff.repositories ?? []) {
    const root = cwd === null ? null : path.resolve(cwd, repo.relativePath);
    if (repo.diff.trim() && !(sources.length > 0 && root === cwd)) sources.push({ patch: repo.diff, root });
  }
  return sources;
}

/** Where a thread works: its worktree, else its project's folder. */
const threadCwd = (threadId: string) =>
  Effect.gen(function* () {
    const shell = yield* SubscriptionRef.get((yield* Shell).state);
    const thread = shell.threads.get(threadId);
    if (!thread) return null;
    return thread.worktreePath ?? shell.projects.get(thread.projectId)?.workspaceRoot ?? null;
  });

/** Watches the thread until `pick` finds something in its projection, or the timeout passes (None). */
const firstFromProjection = <A>(threadId: string, pick: (projection: OrchestrationV2ThreadProjection) => A | undefined, timeout: Duration.Input) =>
  Effect.scoped(
    Effect.gen(function* () {
      const state = yield* (yield* Threads).watch(threadId);
      return yield* SubscriptionRef.changes(state).pipe(
        Stream.map((s) => (s.projection === null ? undefined : pick(s.projection))),
        Stream.filter((a): a is A => a !== undefined),
        Stream.runHead,
        Effect.timeoutOption(timeout),
        Effect.map(Option.flatten),
      );
    }),
  );

/**
 * One run's patches, once its checkpoint is captured (it lands shortly after the run ends). Empty when
 * the run changed no files or no checkpoint shows up within 30 seconds.
 */
export const turnPatches = (threadId: string, runId: string) =>
  Effect.gen(function* () {
    const checkpoint = yield* firstFromProjection(threadId, (p) => runCheckpoint(p, runId), "30 seconds");
    if (Option.isNone(checkpoint) || !checkpoint.value.changed) return [];
    const { turnCount } = checkpoint.value;
    const connection = yield* Connection;
    const diff = yield* connection.call((rpc) =>
      rpc["orchestration.getTurnDiff"]({ threadId: ThreadId.make(threadId), fromTurnCount: Math.max(0, turnCount - 1), toTurnCount: turnCount }),
    );
    return patchSources(diff, yield* threadCwd(threadId));
  });

/** Every change the thread made, from its first turn to its latest. Empty before any checkpoint. */
export const threadPatches = (threadId: string) =>
  Effect.gen(function* () {
    const loaded = yield* firstFromProjection(threadId, (p) => ({ latest: latestTurnCount(p) }), "10 seconds");
    const latest = Option.isSome(loaded) ? loaded.value.latest : null;
    if (latest === null) return [];
    const connection = yield* Connection;
    const diff = yield* connection.call((rpc) => rpc["orchestration.getFullThreadDiff"]({ threadId: ThreadId.make(threadId), toTurnCount: latest }));
    return patchSources(diff, yield* threadCwd(threadId));
  });
