// Which threads get a row and where, as T3's folder sidebar partitions them
// (apps/web/src/components/Sidebar.tsx partitionSidebarThreads + useSidebarThreads, boring mode):
// pinned rows on top, active threads in project folders, then the Snoozed and Settled shelves.
// Child threads (subagents, side chats, delegated tasks) live inside their parent, never in the list.
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isListedThread, type ProjectShell, type ShellState } from "../../../src/state/shell.ts";
import {
  effectiveSnoozed,
  latestUserMessageMs,
  pendingSubagentRequests,
  presentThread,
  sortSettledThreads,
  sortSnoozedThreads,
  sortThreadsBySend,
} from "./logic.ts";

export interface SidebarFolder {
  readonly project: ProjectShell;
  /** The project's folder is open in the editor. */
  readonly open: boolean;
  readonly threads: readonly EnvironmentThreadShell[];
}

export interface SidebarListing {
  readonly pinned: readonly EnvironmentThreadShell[];
  readonly folders: readonly SidebarFolder[];
  readonly snoozed: readonly EnvironmentThreadShell[];
  readonly settled: readonly EnvironmentThreadShell[];
  /** Every listed thread, for search. */
  readonly listed: readonly EnvironmentThreadShell[];
  readonly projectById: ReadonlyMap<string, ProjectShell>;
}

const normalizeRoot = (root: string) => root.replace(/[\\/]+$/, "");

export function sidebarListing(shell: ShellState, workspaceFolders: readonly string[], nowMs: number): SidebarListing {
  const requests = pendingSubagentRequests(shell.threads.values());
  const listed: EnvironmentThreadShell[] = [];
  const pinned: EnvironmentThreadShell[] = [];
  const active: EnvironmentThreadShell[] = [];
  const snoozed: EnvironmentThreadShell[] = [];
  const settled: EnvironmentThreadShell[] = [];
  for (const wire of shell.threads.values()) {
    if (!isListedThread(wire, shell)) continue;
    const thread = presentThread(wire, requests.get(wire.id) ?? null);
    listed.push(thread);
    if (effectiveSnoozed(thread, nowMs)) snoozed.push(thread);
    else if (thread.settledOverride === "settled") settled.push(thread);
    else if (thread.pinnedAt != null) pinned.push(thread);
    else active.push(thread);
  }

  // Projects by the latest message the user wrote in any listed thread, open editor folders first.
  const open = new Set(workspaceFolders.map(normalizeRoot));
  const latestByProject = new Map<string, number>();
  for (const thread of listed) {
    latestByProject.set(thread.projectId, Math.max(latestByProject.get(thread.projectId) ?? Number.NEGATIVE_INFINITY, latestUserMessageMs(thread)));
  }
  const activeByProject = new Map<string, EnvironmentThreadShell[]>();
  for (const thread of sortThreadsBySend(active)) {
    const list = activeByProject.get(thread.projectId);
    if (list) list.push(thread);
    else activeByProject.set(thread.projectId, [thread]);
  }
  const folders = [...shell.projects.values()]
    .map((project) => ({
      project,
      open: open.has(normalizeRoot(project.workspaceRoot)),
      threads: activeByProject.get(project.id) ?? [],
      latest: latestByProject.get(project.id) ?? (Date.parse(project.updatedAt) || Number.NEGATIVE_INFINITY),
    }))
    // An empty folder stays only when it can start a thread: open in the editor or pinned. Archived
    // projects keep a folder for their active threads, below the rest.
    .filter((f) => f.threads.length > 0 || (f.project.archivedAt == null && (f.open || f.project.pinnedAt != null)))
    .sort(
      (a, b) =>
        Number(a.project.archivedAt != null) - Number(b.project.archivedAt != null) ||
        Number(b.open) - Number(a.open) ||
        Number(b.project.pinnedAt != null) - Number(a.project.pinnedAt != null) ||
        b.latest - a.latest ||
        a.project.title.localeCompare(b.project.title),
    )
    .map(({ project, open: isOpen, threads }) => ({ project, open: isOpen, threads }));

  return {
    pinned: sortThreadsBySend(pinned),
    folders,
    snoozed: sortSnoozedThreads(snoozed),
    settled: sortSettledThreads(settled),
    listed,
    projectById: shell.projects,
  };
}

/**
 * The listed row standing in for a thread (T3's resolveListedAncestorThreadRef): a subagent or side
 * chat highlights its nearest listed ancestor. A broken chain resolves to the thread itself.
 */
export function listedAncestorId(shell: ShellState, threadId: string | null): string | null {
  if (threadId === null) return null;
  const seen = new Set<string>();
  let current = threadId;
  let thread = shell.threads.get(current);
  while (thread !== undefined && !isListedThread(thread, shell)) {
    const parent = thread.lineage.parentThreadId ?? thread.delegatedFrom?.threadId ?? null;
    if (parent === null || seen.has(current)) return threadId;
    seen.add(current);
    current = parent;
    thread = shell.threads.get(current);
  }
  return thread === undefined ? threadId : current;
}

/** The project a new thread goes in: the active thread's, else the first open editor folder's. */
export function newThreadProjectId(shell: ShellState, activeThreadId: string | null, folders: readonly SidebarFolder[]): string | null {
  const active = activeThreadId === null ? undefined : shell.threads.get(activeThreadId);
  if (active && shell.projects.has(active.projectId)) return active.projectId;
  return (folders.find((f) => f.open) ?? folders[0])?.project.id ?? null;
}
