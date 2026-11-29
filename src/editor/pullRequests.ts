// Pull requests linked to threads: the panel's PR chip, what "link a PR" input means, and which watched
// checks just finished (for notifications). Pure; tested in test/editor-pullRequests.test.ts.
import type { RepositoryIdentity, ThreadLinkedPullRequest, ThreadPullRequestLink } from "@t3tools/contracts";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { resolveThreadCurrentPullRequestLink, threadPullRequestKeyOf, threadPullRequestsOf } from "@t3tools/client-runtime/thread-pull-requests";
import { canonicalizeGitCafePullRequestUrl } from "@t3tools/source-control-definitions/registry";
import type { PullRequestView } from "../panel/protocol.ts";

/** The PR fields of a thread shell or projection thread. */
export interface PullRequestThread {
  readonly pullRequests?: ReadonlyArray<ThreadPullRequestLink> | undefined;
  readonly linkedPullRequest?: ThreadLinkedPullRequest | null | undefined;
}

const CHECKS = { passing: "passing", failing: "failing", pending: "running", none: "none" } as const;

/** One linked PR as the panel shows it. Before T3 first syncs it there is no snapshot: open, no checks. */
export function pullRequestView(link: ThreadPullRequestLink): PullRequestView {
  const snapshot = link.snapshot;
  return {
    number: link.number,
    title: snapshot?.title ?? `${link.repository}#${link.number}`,
    url: link.url,
    state: snapshot === null ? "open" : snapshot.state === "open" && snapshot.isDraft ? "draft" : snapshot.state,
    checks: CHECKS[snapshot?.checksState ?? "none"],
    watching: link.watch !== undefined,
  };
}

/** The PR a thread is about, chosen the way T3 does (the open one, the top of a stack, else the latest). */
export function currentPullRequest(thread: PullRequestThread): ThreadPullRequestLink | null {
  return resolveThreadCurrentPullRequestLink(threadPullRequestsOf(thread));
}

/** The thread's current PR for its row and header, or null. */
export function threadPullRequestView(thread: PullRequestThread): PullRequestView | null {
  const link = currentPullRequest(thread);
  return link === null ? null : pullRequestView(link);
}

export interface PullRequestTarget {
  readonly host: string;
  readonly repository: string;
  readonly number: number;
  readonly url: string;
}

/**
 * What the user typed in "Link a PR": a PR URL, or 123 / #123 in the project's repository. Mirrors T3's
 * resolveLinkPullRequestInput (client-runtime pullRequestLinkInput.ts), which this build doesn't vendor.
 */
export function resolvePullRequestInput(input: string, identity: RepositoryIdentity | null | undefined): { readonly link: PullRequestTarget } | { readonly error: string } {
  const trimmed = input.trim();
  // "gh pr checkout 42" and host-specific references become a URL or number first.
  const reference = sourceControlClients.definitions.map((d) => d.checkoutCommandArgument(trimmed)).find((arg) => arg !== null) ?? trimmed;
  const fromUrl = sourceControlClients.parseChangeRequestUrl(reference)?.link;
  if (fromUrl !== undefined) {
    return { link: { host: fromUrl.host, repository: fromUrl.repository, number: fromUrl.number, url: canonicalizeGitCafePullRequestUrl(reference) } };
  }
  const number = Number(/^#?(\d+)$/.exec(reference)?.[1]);
  if (!Number.isSafeInteger(number) || number < 1) return { error: "Use a pull request URL, 123 or #123." };
  const repository = identity ? (identity.displayName ?? (identity.owner && identity.name ? `${identity.owner}/${identity.name}` : null)) : null;
  if (!identity || repository === null) return { error: "This project has no repository to find that number in. Paste the full URL." };
  const definition = sourceControlClients.get(identity.provider ?? "unknown");
  const host = sourceControlClients.changeRequestHost(identity, definition.kind);
  const url = definition.changeRequestUrl({ host, repository, number, remoteUrl: identity.locator.remoteUrl, webUrl: identity.webUrl });
  const parsed = url === null ? undefined : sourceControlClients.parseChangeRequestUrl(url)?.link;
  if (url === null || parsed === undefined) return { error: `This project's host has no known ${definition.changeRequest.singular} URL. Paste the full URL.` };
  return { link: { host: parsed.host, repository: parsed.repository, number: parsed.number, url } };
}

export interface ChecksOutcome {
  readonly threadId: string;
  readonly threadTitle: string;
  readonly pullRequest: PullRequestView;
  readonly outcome: "passed" | "failed";
}

type ThreadWithPullRequests = PullRequestThread & { readonly id: string; readonly title: string };

/**
 * Watched PRs whose checks just finished, from two shell states: running to passing, or anything to
 * failing. A PR seen for the first time reports nothing; the watch may end with the checks, so a link
 * watched on either side counts.
 */
export function checksOutcomes(prev: ReadonlyMap<string, ThreadWithPullRequests>, next: ReadonlyMap<string, ThreadWithPullRequests>): ChecksOutcome[] {
  const outcomes: ChecksOutcome[] = [];
  for (const thread of next.values()) {
    const before = prev.get(thread.id);
    if (!before || before.pullRequests === thread.pullRequests) continue;
    const earlier = new Map(threadPullRequestsOf(before).map((link) => [threadPullRequestKeyOf(link), link]));
    for (const link of threadPullRequestsOf(thread)) {
      const old = earlier.get(threadPullRequestKeyOf(link));
      if (!old || (old.watch === undefined && link.watch === undefined)) continue;
      const was = old.snapshot?.checksState ?? null;
      const now = link.snapshot?.checksState ?? null;
      if (was === now) continue;
      const outcome = now === "failing" ? "failed" : now === "passing" && was === "pending" ? "passed" : null;
      if (outcome) outcomes.push({ threadId: thread.id, threadTitle: thread.title, pullRequest: pullRequestView(link), outcome });
    }
  }
  return outcomes;
}
