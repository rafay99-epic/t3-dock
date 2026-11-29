// Projects and threads from orchestration.subscribeShell. Pure reducer; covered by test/shell.test.ts.
import * as DateTime from "effect/DateTime";
import { isListedThreadLineage, type OrchestrationProjectShell } from "@t3tools/contracts";
import type { OrchestrationV2ShellStreamItem, OrchestrationV2ThreadShell } from "@t3tools/contracts";
import type { RunState } from "../protocol.ts";

export type ShellItem = OrchestrationV2ShellStreamItem;
export type ThreadShell = OrchestrationV2ThreadShell;
export type ProjectShell = OrchestrationProjectShell;

export interface ShellState {
  readonly sequence: number;
  readonly projects: ReadonlyMap<string, ProjectShell>;
  /** Active (not archived, not deleted) threads only. */
  readonly threads: ReadonlyMap<string, ThreadShell>;
}

export const emptyShell: ShellState = { sequence: -1, projects: new Map(), threads: new Map() };

const isLive = (t: ThreadShell) => t.archivedAt == null && t.deletedAt == null;

/** Applies one shell stream item. `snapshot-required` is handled by the caller (resubscribe). */
export function applyShellItem(state: ShellState, item: ShellItem): ShellState {
  switch (item.kind) {
    case "snapshot": {
      const { snapshot } = item;
      // A snapshot naming resolved identity roots is an enrichment refresh: it carries only the
      // projects whose repository identity changed and no threads. Merge, don't replace.
      if (item.resolvedRepositoryIdentityRoots !== undefined) {
        const projects = new Map(state.projects);
        for (const p of snapshot.projects) projects.set(p.id, p);
        return { ...state, projects };
      }
      return {
        sequence: snapshot.snapshotSequence,
        projects: new Map(snapshot.projects.map((p) => [p.id as string, p])),
        threads: new Map(snapshot.threads.filter(isLive).map((t) => [t.id as string, t])),
      };
    }
    case "synchronized":
    case "snapshot-required":
      return state;
    default:
      if (item.sequence <= state.sequence) return state;
  }
  switch (item.kind) {
    case "project.updated": {
      const projects = new Map(state.projects).set(item.project.id, item.project);
      return { ...state, sequence: item.sequence, projects };
    }
    case "project.removed": {
      const projects = new Map(state.projects);
      projects.delete(item.projectId);
      return { ...state, sequence: item.sequence, projects };
    }
    case "thread.updated": {
      const threads = new Map(state.threads);
      if (item.location === "active" && isLive(item.thread)) threads.set(item.thread.id, item.thread);
      else threads.delete(item.thread.id);
      return { ...state, sequence: item.sequence, threads };
    }
    case "thread.removed": {
      const threads = new Map(state.threads);
      threads.delete(item.threadId);
      return { ...state, sequence: item.sequence, threads };
    }
  }
}

/** One state per thread for the tree, status bar and chat. Waiting on you outranks everything. */
export function runStateOf(t: ThreadShell): RunState {
  if (t.pendingRuntimeRequest != null) return "needs-input";
  if (t.activeRunId != null) return "running";
  if (t.lastError != null) return "failed";
  return "idle";
}

export interface TreeGroup {
  readonly project: ProjectShell;
  /** The project's folder is open in this window. */
  readonly open: boolean;
  readonly threads: readonly ThreadShell[];
}

const updated = (t: ThreadShell) => DateTime.toEpochMillis(t.updatedAt);

/**
 * Whether a thread gets its own row. Mirrors T3's isShownUnderParent (client-runtime threadShell.ts):
 * subagents, side chats and tasks delegated from a thread that is itself here live inside their parent.
 */
export function isListedThread(thread: ThreadShell, state: ShellState): boolean {
  if (!isListedThreadLineage(thread.lineage)) return false;
  const parent = thread.delegatedFrom?.threadId;
  return !(parent && state.threads.has(parent));
}

/** Projects for the tree: open workspace folders first, then by latest thread activity. Child threads are left out. */
export function groupForTree(state: ShellState, workspaceFolders: readonly string[]): TreeGroup[] {
  const byProject = new Map<string, ThreadShell[]>();
  for (const t of state.threads.values()) {
    if (isListedThread(t, state)) byProject.set(t.projectId, [...(byProject.get(t.projectId) ?? []), t]);
  }
  // Case-insensitive: macOS and Windows paths are, and T3 and the editor can disagree on case.
  const norm = (p: string) => p.replace(/[\\/]+$/, "").toLowerCase();
  const open = new Set(workspaceFolders.map(norm));
  return [...state.projects.values()]
    .map((project) => ({
      project,
      open: open.has(norm(project.workspaceRoot)),
      threads: (byProject.get(project.id) ?? []).sort((a, b) => updated(b) - updated(a)),
    }))
    .filter((g) => g.open || g.threads.length > 0)
    .sort((a, b) => Number(b.open) - Number(a.open) || (b.threads[0] ? updated(b.threads[0]) : 0) - (a.threads[0] ? updated(a.threads[0]) : 0));
}
