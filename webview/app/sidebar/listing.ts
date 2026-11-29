// Which threads get a row, and in which project folder. Mirrors T3's isShownUnderParent
// (client-runtime state/threadShell.ts): subagents, side chats and tasks delegated from a thread
// that is itself listed live inside their parent, never in the list.
import { isListedThreadLineage } from "@t3tools/contracts";
import { groupForTree, type ShellState, type ThreadShell, type TreeGroup } from "../../../src/state/shell.ts";

export function isListedThread(thread: ThreadShell, shell: ShellState): boolean {
  if (!isListedThreadLineage(thread.lineage)) return false;
  const parent = thread.delegatedFrom?.threadId;
  return !(parent && shell.threads.has(parent));
}

/** Project folders for the sidebar: open folders first, then by latest activity; child threads dropped. */
export function sidebarFolders(shell: ShellState, workspaceFolders: readonly string[]): TreeGroup[] {
  return groupForTree(shell, workspaceFolders)
    .map((group) => ({ ...group, threads: group.threads.filter((t) => isListedThread(t, shell)) }))
    .filter((group) => group.open || group.threads.length > 0);
}

/** Child threads (subagents, delegated) whose parent is `threadId`, for the parent's agent count. */
export function childThreads(shell: ShellState, threadId: string): ThreadShell[] {
  return [...shell.threads.values()].filter(
    (t) => t.id !== threadId && (t.lineage.parentThreadId === threadId || t.delegatedFrom?.threadId === threadId),
  );
}
