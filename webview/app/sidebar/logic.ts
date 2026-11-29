// Pure sidebar logic ported from T3 web: row status, unread, recede and folder dot
// (apps/web/src/components/Sidebar.logic.ts), snooze and failure checks
// (client-runtime state/threadSettled.ts), sort orders (state/threadSort.ts, state/threadInbox.ts),
// subagent request roll-up (state/threadShell.ts) and the compact time label (apps/web/src/timestampFormat.ts).
import * as DateTime from "effect/DateTime";
import { EnvironmentId, isProviderNativeSubagentThread, type ThreadId } from "@t3tools/contracts";
import {
  presentThreadShell,
  type EnvironmentThreadShell,
  type PendingSubagentRequest,
} from "@t3tools/client-runtime/state/models";
import type { ThreadShell } from "../../../src/state/shell.ts";

/** The dock talks to one server, so every thread shares one environment id. */
const LOCAL_ENVIRONMENT = EnvironmentId.make("local");

const presented = new WeakMap<ThreadShell, { request: PendingSubagentRequest | null; row: EnvironmentThreadShell }>();

/** T3's EnvironmentThreadShell for a wire shell, cached per shell object so unchanged threads cost nothing. */
export function presentThread(thread: ThreadShell, request: PendingSubagentRequest | null): EnvironmentThreadShell {
  const hit = presented.get(thread);
  if (hit && hit.request === request) return hit.row;
  const row = presentThreadShell(LOCAL_ENVIRONMENT, thread, request);
  presented.set(thread, { request, row });
  return row;
}

// The activity run stays set when a follow-up is queued behind a blocked run (threadShell.ts).
const isChildRunLive = (thread: ThreadShell) =>
  thread.activityRunStatus !== undefined
    ? thread.activityRunStatus !== null
    : thread.status === "preparing" || thread.status === "starting" || thread.status === "running" || thread.status === "waiting";

function subagentRequest(thread: ThreadShell): PendingSubagentRequest | null {
  const kind = thread.pendingRuntimeRequest?.kind;
  if (
    kind === undefined ||
    kind === "auth_refresh" ||
    (thread.lineage.relationshipToParent !== "subagent" && thread.delegatedFrom === undefined) ||
    isProviderNativeSubagentThread(thread) ||
    !isChildRunLive(thread)
  ) {
    return null;
  }
  return kind === "user_input" ? "user_input" : "approval";
}

function sideChatRequest(thread: ThreadShell): PendingSubagentRequest | null {
  const kind = thread.pendingRuntimeRequest?.kind;
  if (kind === undefined || kind === "auth_refresh" || thread.lineage.sideChat !== true) return null;
  return kind === "user_input" ? "user_input" : "approval";
}

type RolledUpRequest = PendingSubagentRequest | "user_only_input";

/**
 * Threads to flag for a child's live request (T3's pendingSubagentRequestsByThread): approvals and
 * user-only cards walk up the subagent chain; a side chat flags its parent for questions too.
 */
export function pendingSubagentRequests(threads: Iterable<ThreadShell>): ReadonlyMap<string, PendingSubagentRequest> {
  const all = [...threads];
  const requests = new Map<ThreadId, RolledUpRequest>();
  let byId: ReadonlyMap<ThreadId, ThreadShell> | undefined;
  const flag = (firstParentId: ThreadId | null, request: RolledUpRequest, seen: Set<ThreadId>) => {
    if (request === "user_input") return;
    byId ??= new Map(all.map((t) => [t.id, t] as const));
    let parentId = firstParentId;
    while (parentId !== null && !seen.has(parentId)) {
      seen.add(parentId);
      if (requests.get(parentId) !== "approval") requests.set(parentId, request);
      const parent = byId.get(parentId);
      parentId = parent?.lineage.relationshipToParent === "subagent" || parent?.lineage.sideChat === true ? parent.lineage.parentThreadId : null;
    }
  };
  for (const child of all) {
    const parentId = child.lineage.parentThreadId;
    if (child.lineage.sideChat === true) {
      const request = sideChatRequest(child);
      if (parentId !== null && request !== null && requests.get(parentId) !== "approval") requests.set(parentId, request);
      continue;
    }
    if (child.lineage.relationshipToParent !== "subagent") continue;
    const request = subagentRequest(child);
    const rolled = request === "user_input" && child.pendingRuntimeRequest?.userOnly === true ? "user_only_input" : request;
    if (rolled !== null) flag(parentId, rolled, new Set([child.id]));
  }
  // Clients read a user-only card as user_input.
  return new Map([...requests].map(([id, r]) => [id as string, r === "user_only_input" ? "user_input" : r]));
}

export type SidebarThreadStatus = "approval" | "input" | "request" | "preparing" | "working" | "waiting" | "failed" | "limited" | "ready";

export function resolveSidebarThreadStatus(thread: EnvironmentThreadShell): SidebarThreadStatus {
  if (thread.hasPendingApprovals || thread.pendingSubagentRequest === "approval") return "approval";
  if (thread.hasPendingUserInput || thread.pendingSubagentRequest === "user_input") return "input";
  if ((thread.pendingGuestMessageCount ?? 0) > 0) return "request";
  if (thread.runtime?.status === "running" && thread.blockedOnThreadWait === true) return "waiting";
  if (thread.runtime?.status === "preparing") return "preparing";
  if (thread.runtime !== null && ["queued", "starting", "running", "waiting"].includes(thread.runtime.status)) return "working";
  if (thread.runtime?.status === "idle") return "waiting";
  if (thread.runtime?.status === "failed") return thread.runtime.lastErrorClass === "usage_limit" ? "limited" : "failed";
  return "ready";
}

/** Whether the latest run failed after the user last saw the thread (threadSettled.ts). */
function hasUnseenRunFailure(thread: EnvironmentThreadShell): boolean {
  const run = thread.latestRun;
  if (run?.status !== "failed") return false;
  if (!thread.lastVisitedAt) return true;
  const failedAtMs = Date.parse(run.completedAt ?? run.startedAt ?? run.requestedAt ?? "");
  const lastVisitedAtMs = Date.parse(thread.lastVisitedAt);
  if (Number.isNaN(failedAtMs) || Number.isNaN(lastVisitedAtMs)) return true;
  return failedAtMs > lastVisitedAtMs;
}

/** Sidebar row status: a failure the user has already opened settles to ready, like Done. */
export function resolveSidebarRowStatus(thread: EnvironmentThreadShell): SidebarThreadStatus {
  const status = resolveSidebarThreadStatus(thread);
  if (status !== "failed" || thread.latestRun?.status !== "failed") return status;
  return hasUnseenRunFailure(thread) ? status : "ready";
}

export function hasUnseenCompletion(thread: EnvironmentThreadShell): boolean {
  if (!thread.latestRun?.completedAt) return false;
  if (thread.latestRun.status === "interrupted" || thread.latestRun.status === "cancelled") return false;
  const completedAt = Date.parse(thread.latestRun.completedAt);
  if (Number.isNaN(completedAt)) return false;
  if (!thread.lastVisitedAt) return false;
  const lastVisitedAt = Date.parse(thread.lastVisitedAt);
  if (Number.isNaN(lastVisitedAt)) return true;
  return completedAt > lastVisitedAt;
}

export function shouldRecedeSidebarThread(input: {
  status: SidebarThreadStatus;
  isUnread: boolean;
  isWoke: boolean;
  isActive: boolean;
}): boolean {
  if (input.isActive || input.status === "input" || input.status === "request") return false;
  if (input.status === "preparing" || input.status === "working" || input.status === "waiting") return true;
  if (input.status === "ready" || input.status === "approval") return !input.isUnread && !input.isWoke;
  return false;
}

export type SidebarFolderDot = "attention" | "failed" | "unread" | "working";

/** The dot on a closed folder: the most urgent state among its hidden threads. */
export function resolveSidebarFolderDot(threads: readonly EnvironmentThreadShell[]): SidebarFolderDot | null {
  const statuses = new Set(threads.map(resolveSidebarRowStatus));
  if (statuses.has("input") || statuses.has("approval") || statuses.has("request") || statuses.has("limited")) return "attention";
  if (statuses.has("failed")) return "failed";
  if (threads.some((t) => resolveSidebarRowStatus(t) === "ready" && hasUnseenCompletion(t))) return "unread";
  if (statuses.has("working") || statuses.has("preparing")) return "working";
  return null;
}

// Snooze (threadSettled.ts): only a request for the user or a fresh failure ends a snooze early.
function pendingQuestionAt(thread: EnvironmentThreadShell): string | null {
  const request = thread.source.pendingRuntimeRequest;
  return thread.pendingUserInputAt ?? (request?.kind === "user_input" ? DateTime.formatIso(request.createdAt) : null);
}

function failureEdgeAt(thread: EnvironmentThreadShell): string | null | undefined {
  if (thread.runtime?.status !== "failed") return undefined;
  if (thread.latestRun?.status === "failed") return thread.latestRun.completedAt ?? null;
  return thread.runtime.updatedAt ?? null;
}

function raisedHandWhileSnoozed(thread: EnvironmentThreadShell): boolean {
  const request = thread.source.pendingRuntimeRequest;
  if (thread.hasPendingApprovals || (request != null && request.kind !== "user_input")) return true;
  const questionAt = pendingQuestionAt(thread);
  if (
    (thread.hasPendingUserInput || request?.kind === "user_input") &&
    (thread.snoozedAt == null || questionAt == null || !(Date.parse(questionAt) <= Date.parse(thread.snoozedAt)))
  ) {
    return true;
  }
  if (thread.pendingSubagentRequest != null) return true;
  if ((thread.pendingGuestMessageCount ?? 0) > 0) return true;
  const failedAt = failureEdgeAt(thread);
  return failedAt !== undefined && (thread.snoozedAt == null || (failedAt != null && Date.parse(failedAt) > Date.parse(thread.snoozedAt)));
}

export function effectiveSnoozed(thread: EnvironmentThreadShell, nowMs: number): boolean {
  if (thread.snoozedUntil == null) return false;
  const wakeAtMs = Date.parse(thread.snoozedUntil);
  if (Number.isNaN(wakeAtMs) || wakeAtMs <= nowMs) return false;
  return !raisedHandWhileSnoozed(thread);
}

/** When a snoozed thread woke, early (a raised hand) or on its timer; null while asleep or never snoozed. */
export function threadWokeAt(thread: EnvironmentThreadShell, nowMs: number): string | null {
  if (thread.snoozedUntil == null) return null;
  const wakeAtMs = Date.parse(thread.snoozedUntil);
  if (Number.isNaN(wakeAtMs)) return null;
  if (raisedHandWhileSnoozed(thread)) {
    const failedAt = failureEdgeAt(thread);
    const questionAt = pendingQuestionAt(thread);
    const freshFailure = failedAt != null && (thread.snoozedAt == null || Date.parse(failedAt) > Date.parse(thread.snoozedAt));
    const freshQuestion = questionAt != null && thread.snoozedAt != null && Date.parse(questionAt) > Date.parse(thread.snoozedAt);
    if (freshFailure && (!freshQuestion || Date.parse(failedAt) >= Date.parse(questionAt))) return failedAt;
    if (freshQuestion) return questionAt;
    return thread.runtime?.updatedAt ?? thread.snoozedAt ?? null;
  }
  return wakeAtMs <= nowMs ? thread.snoozedUntil : null;
}

/** A woken thread the user hasn't looked at since it woke (SidebarThreadRow's isWoke). */
export function isWokeUnseen(thread: EnvironmentThreadShell, nowMs: number): boolean {
  const wokeAt = threadWokeAt(thread, nowMs);
  if (wokeAt === null || thread.settledOverride === "settled") return false;
  const wokeMs = Date.parse(wokeAt);
  const visitedMs = thread.lastVisitedAt ? Date.parse(thread.lastVisitedAt) : Number.NaN;
  return !Number.isNaN(wokeMs) && (Number.isNaN(visitedMs) || visitedMs < wokeMs);
}

const sortable = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
};

/** The time a row shows: the latest of the user's message and the run's request, start and end. */
export function resolveThreadActivityTimestamp(thread: EnvironmentThreadShell): string | null {
  let latest: string | null = null;
  let latestMs = Number.NEGATIVE_INFINITY;
  for (const candidate of [thread.latestUserMessageAt, thread.latestRun?.requestedAt, thread.latestRun?.startedAt, thread.latestRun?.completedAt]) {
    const parsed = sortable(candidate);
    if (candidate != null && parsed !== null && parsed > latestMs) {
      latest = candidate;
      latestMs = parsed;
    }
  }
  return latest ?? (sortable(thread.updatedAt) === null ? null : thread.updatedAt);
}

export function resolveSettledThreadTimestamp(thread: EnvironmentThreadShell): string | null {
  return thread.settledAt != null && sortable(thread.settledAt) !== null ? thread.settledAt : resolveThreadActivityTimestamp(thread);
}

const byNewest = <T extends EnvironmentThreadShell>(threads: readonly T[], at: (t: T) => number): T[] =>
  threads
    .map((thread) => ({ thread, ms: at(thread) }))
    .sort((a, b) => b.ms - a.ms || (a.thread.id < b.thread.id ? -1 : a.thread.id > b.thread.id ? 1 : 0))
    .map(({ thread }) => thread);

/** Folder order: newest user send first (threadInbox.ts sortWorkingThreadsBySend). */
export const sortThreadsBySend = (threads: readonly EnvironmentThreadShell[]) =>
  byNewest(threads, (t) =>
    Math.max(
      sortable(t.createdAt) ?? 0,
      sortable(t.latestUserAuthoredMessageAt === undefined ? t.latestRun?.requestedAt : t.latestUserAuthoredMessageAt) ?? 0,
    ),
  );

/** Settled shelf order: most recently settled first (threadSort.ts sortSettledThreads). */
export const sortSettledThreads = (threads: readonly EnvironmentThreadShell[]) =>
  byNewest(threads, (t) => {
    const at = resolveSettledThreadTimestamp(t);
    return at === null ? 0 : Date.parse(at);
  });

/** Snoozed shelf order: soonest wake first. */
export const sortSnoozedThreads = (threads: readonly EnvironmentThreadShell[]) =>
  [...threads].sort((a, b) => (sortable(a.snoozedUntil) ?? 0) - (sortable(b.snoozedUntil) ?? 0));

/** Project order key (Sidebar.logic.ts "updated_at"): the latest message the user wrote in any of its threads. */
export function latestUserMessageMs(thread: EnvironmentThreadShell): number {
  if (thread.latestUserAuthoredMessageAt !== undefined) {
    return sortable(thread.latestUserAuthoredMessageAt) ?? sortable(thread.createdAt) ?? sortable(thread.updatedAt) ?? Number.NEGATIVE_INFINITY;
  }
  return sortable(thread.latestUserMessageAt) ?? sortable(thread.updatedAt) ?? sortable(thread.createdAt) ?? Number.NEGATIVE_INFINITY;
}

/** SidebarThreadRow's compact time label: "now", then 5m, 3h, 2d. */
export function compactTimeLabel(iso: string | null, nowMs: number): string {
  const ms = sortable(iso);
  if (ms === null) return "";
  const minutes = Math.floor(Math.max(0, nowMs - ms) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

/** How long until a snoozed thread wakes, in clock minutes (threadSettled.ts snoozeWakeLabel). */
export function snoozeWakeLabel(snoozedUntil: string, nowMs: number): string {
  const wakeMs = Date.parse(snoozedUntil);
  if (Number.isNaN(wakeMs) || wakeMs <= nowMs) return "now";
  const minutes = Math.max(1, Math.floor(wakeMs / 60_000) - Math.floor(nowMs / 60_000));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.ceil(minutes / 60)}h`;
  return `${Math.ceil(minutes / (24 * 60))}d`;
}

/** Thread title search fold (paletteSearch's foldSearchQuery, simplified to case and accents). */
export const foldSearch = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase()
    .trim();
