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
  readonly root: string | null;
}

type Projection = Pick<OrchestrationV2ThreadProjection, "checkpoints">;

export function runCheckpoint(projection: Projection, runId: string): { readonly turnCount: number; readonly changed: boolean } | undefined {
  const ready = projection.checkpoints.filter((c) => c.runId === runId && c.status === "ready");
  const turnCount = ready.find((c) => c.appRunOrdinal !== null)?.appRunOrdinal;
  if (turnCount == null) return undefined;
  return { turnCount, changed: ready.some((c) => c.files.length > 0 || (c.filesTotal?.count ?? 0) > 0) };
}

export function latestTurnCount(projection: Projection): number | null {
  let latest: number | null = null;
  for (const c of projection.checkpoints) {
    if (c.status === "ready" && c.appRunOrdinal !== null && (latest === null || c.appRunOrdinal > latest)) latest = c.appRunOrdinal;
  }
  return latest;
}

export function patchSources(diff: Pick<OrchestrationGetTurnDiffResult, "diff" | "repositories">, cwd: string | null): PatchSource[] {
  const sources: PatchSource[] = diff.diff.trim() ? [{ patch: diff.diff, root: cwd }] : [];
  for (const repo of diff.repositories ?? []) {
    const root = cwd === null ? null : path.resolve(cwd, repo.relativePath);
    if (repo.diff.trim() && !(sources.length > 0 && root === cwd)) sources.push({ patch: repo.diff, root });
  }
  return sources;
}

const threadCwd = (threadId: string) =>
  Effect.gen(function* () {
    const shell = yield* SubscriptionRef.get((yield* Shell).state);
    const thread = shell.threads.get(threadId);
    if (!thread) return null;
    return thread.worktreePath ?? shell.projects.get(thread.projectId)?.workspaceRoot ?? null;
  });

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

export const threadPatches = (threadId: string) =>
  Effect.gen(function* () {
    const loaded = yield* firstFromProjection(threadId, (p) => ({ latest: latestTurnCount(p) }), "10 seconds");
    const latest = Option.isSome(loaded) ? loaded.value.latest : null;
    if (latest === null) return [];
    const connection = yield* Connection;
    const diff = yield* connection.call((rpc) => rpc["orchestration.getFullThreadDiff"]({ threadId: ThreadId.make(threadId), toTurnCount: latest }));
    return patchSources(diff, yield* threadCwd(threadId));
  });
