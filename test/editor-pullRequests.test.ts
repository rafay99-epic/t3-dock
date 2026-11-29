import assert from "node:assert/strict";
import { test } from "node:test";
import * as Schema from "effect/Schema";
import { SourceControlProviderKind, type RepositoryIdentity, type ThreadPullRequestLink, type ThreadPullRequestSnapshot, type ThreadPullRequestWatch } from "@t3tools/contracts";
import { checksOutcomes, currentPullRequest, pullRequestView, resolvePullRequestInput } from "../src/editor/pullRequests.ts";

const snapshot = (fields: Partial<ThreadPullRequestSnapshot> = {}): ThreadPullRequestSnapshot => ({
  state: "open",
  title: "Fix the build",
  headBranch: "fix",
  baseBranch: "main",
  isDraft: false,
  updatedAt: "2026-11-29T12:00:00.000Z",
  syncedAt: "2026-11-29T12:00:00.000Z",
  ...fields,
});
const watch: ThreadPullRequestWatch = {
  startedAt: "2026-11-29T12:00:00.000Z",
  headSha: null,
  failedChecks: [],
  passed: false,
  passedChecks: [],
  remarksThrough: "2026-11-29T12:00:00.000Z",
  remarkIds: [],
  conflicting: false,
  wakes: 0,
};
const link = (number: number, fields: Partial<ThreadPullRequestLink> = {}): ThreadPullRequestLink => ({
  host: "github.com",
  repository: "acme/web",
  number,
  url: `https://github.com/acme/web/pull/${number}`,
  source: "manual",
  linkedAt: "2026-11-29T11:00:00.000Z",
  snapshot: snapshot(),
  stack: null,
  ...fields,
});

test("PR view: state, draft, checks as words, watching; no snapshot yet reads open with no checks", () => {
  assert.deepEqual(pullRequestView(link(8, { snapshot: snapshot({ checksState: "pending" }), watch })), {
    number: 8,
    title: "Fix the build",
    url: "https://github.com/acme/web/pull/8",
    state: "open",
    checks: "running",
    watching: true,
  });
  assert.equal(pullRequestView(link(8, { snapshot: snapshot({ isDraft: true }) })).state, "draft");
  assert.equal(pullRequestView(link(8, { snapshot: snapshot({ state: "merged", checksState: "passing" }) })).checks, "passing");
  const fresh = pullRequestView(link(9, { snapshot: null }));
  assert.deepEqual([fresh.state, fresh.checks, fresh.title], ["open", "none", "acme/web#9"]);
});

test("the thread's PR is the open one, like T3", () => {
  const merged = link(3, { snapshot: snapshot({ state: "merged" }), linkedAt: "2026-11-29T12:30:00.000Z" });
  assert.equal(currentPullRequest({ pullRequests: [merged, link(4)] })?.number, 4);
  assert.equal(currentPullRequest({ pullRequests: [] }), null);
});

test("link input: a URL, a number in the project's repository, or a clear error", () => {
  const identity: RepositoryIdentity = {
    canonicalKey: "github.com/acme/web",
    locator: { source: "git-remote", remoteName: "origin", remoteUrl: "git@github.com:acme/web.git" },
    provider: Schema.decodeSync(SourceControlProviderKind)("github"),
    owner: "acme",
    name: "web",
    displayName: "acme/web",
    webUrl: "https://github.com/acme/web",
  };
  assert.deepEqual(resolvePullRequestInput(" https://github.com/acme/web/pull/42 ", null), {
    link: { host: "github.com", repository: "acme/web", number: 42, url: "https://github.com/acme/web/pull/42" },
  });
  assert.deepEqual(resolvePullRequestInput("#12", identity), { link: { host: "github.com", repository: "acme/web", number: 12, url: "https://github.com/acme/web/pull/12" } });
  assert.ok("error" in resolvePullRequestInput("12", null));
  assert.ok("error" in resolvePullRequestInput("not a pr", identity));
});

test("checks notifications: a watched PR's checks finishing or failing, nothing on first sight or unwatched", () => {
  const thread = (pullRequests: ThreadPullRequestLink[]) => ({ id: "t1", title: "Fix", pullRequests });
  const states = (prev: ThreadPullRequestLink[], next: ThreadPullRequestLink[]) =>
    checksOutcomes(new Map([["t1", thread(prev)]]), new Map([["t1", thread(next)]])).map((o) => `${o.pullRequest.number} ${o.outcome}`);
  const at = (checksState: ThreadPullRequestSnapshot["checksState"], watched: boolean) => link(5, { snapshot: snapshot({ checksState }), ...(watched ? { watch } : {}) });

  assert.deepEqual(states([at("pending", true)], [at("passing", true)]), ["5 passed"]);
  assert.deepEqual(states([at("passing", true)], [at("failing", true)]), ["5 failed"]);
  // The watch ends with the checks: still news.
  assert.deepEqual(states([at("pending", true)], [at("passing", false)]), ["5 passed"]);
  assert.deepEqual(states([at("pending", false)], [at("failing", false)]), []);
  assert.deepEqual(states([], [at("failing", true)]), []);
  assert.deepEqual(states([at(null, true)], [at("passing", true)]), []);
});
