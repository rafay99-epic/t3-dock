// Panel intents for the editor features: links (Simple Browser for local dev servers) and the thread's
// pull request (link, watch checks, sync). Returns null for intents this module doesn't handle.
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { ThreadId } from "@t3tools/contracts";
import { normalizeThreadPullRequestKey } from "@t3tools/client-runtime/thread-pull-requests";
import { openUrl } from "../../editor/browser.ts";
import { currentPullRequest, resolvePullRequestInput } from "../../editor/pullRequests.ts";
import type { PanelIntent } from "../protocol.ts";
import { newCommandId, type PanelContext } from "../intents.ts";
import { Connection } from "../../t3/connection.ts";
import type { Threads } from "../../t3/threads.ts";
import { Shell } from "../../t3/shell.ts";

/** A PR action that can't go ahead; the message is shown in the panel. */
class PullRequestActionError extends Data.TaggedError("PullRequestActionError")<{ readonly reason: string }> {
  override get message() {
    return this.reason;
  }
}

/** The thread and its project from the shell, or a failure the panel shows. */
const threadAndProject = (threadId: string) =>
  Effect.gen(function* () {
    const shell = yield* SubscriptionRef.get((yield* Shell).state);
    const thread = shell.threads.get(threadId);
    if (!thread) return yield* new PullRequestActionError({ reason: "That thread isn't loaded." });
    return { thread, project: shell.projects.get(thread.projectId) };
  });

const currentLink = (threadId: string) =>
  Effect.gen(function* () {
    const { thread } = yield* threadAndProject(threadId);
    const link = currentPullRequest(thread);
    if (!link) return yield* new PullRequestActionError({ reason: "This thread has no pull request linked." });
    return { thread, link };
  });

export function editorIntent(intent: PanelIntent, _ctx: PanelContext): Effect.Effect<void, unknown, Connection | Threads | Shell> | null {
  switch (intent.type) {
    case "openUrl":
      return Effect.tryPromise({ try: () => openUrl(intent.url), catch: (error) => error });
    case "linkPullRequest":
      return Effect.gen(function* () {
        const { project } = yield* threadAndProject(intent.threadId);
        const resolved = resolvePullRequestInput(intent.reference, project?.repositoryIdentity);
        if ("error" in resolved) return yield* new PullRequestActionError({ reason: resolved.error });
        const connection = yield* Connection;
        yield* connection.call((rpc) =>
          rpc["orchestration.dispatchCommand"]({
            type: "thread.pull-request.link",
            commandId: newCommandId(),
            threadId: ThreadId.make(intent.threadId),
            ...resolved.link,
            ...normalizeThreadPullRequestKey(resolved.link),
            source: "manual",
          }),
        );
        yield* Effect.logInfo("Linked a pull request", { threadId: intent.threadId, number: resolved.link.number });
      });
    case "watchPullRequest":
      return Effect.gen(function* () {
        const { link } = yield* currentLink(intent.threadId);
        const connection = yield* Connection;
        yield* connection.call((rpc) =>
          rpc["orchestration.dispatchCommand"]({
            type: "thread.pull-request.watch",
            commandId: newCommandId(),
            threadId: ThreadId.make(intent.threadId),
            host: link.host,
            repository: link.repository,
            number: link.number,
            watching: intent.watching,
          }),
        );
      });
    case "syncPullRequest":
      // T3 re-reads the PR from its host (pullRequests.invalidate requests a sync); the new snapshot
      // arrives on the shell stream.
      return Effect.gen(function* () {
        const { thread, link } = yield* currentLink(intent.threadId);
        const connection = yield* Connection;
        yield* connection.call((rpc) =>
          rpc["pullRequests.invalidate"]({ reference: { projectId: thread.projectId, host: link.host, repository: link.repository, number: link.number } }),
        );
      });
    default:
      return null;
  }
}
