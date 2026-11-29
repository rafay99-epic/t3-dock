// "Add project": the editor's open folders that aren't T3 projects yet, plus a path field. T3 web
// does this in its command palette (components/CommandPalette.tsx handleAddProjectForEnvironment,
// styled by ui/command.tsx and ui/dialog-styles.ts); this keeps its look and its create call:
// projects.mutate with project.create (client-runtime operations/projects.ts buildProjectCreateCommand),
// then the new thread draft in that project. Adding a folder that already is a project opens it.
import { useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { FolderIcon, FolderPlusIcon } from "lucide-react";
import { CommandId, ProjectId } from "@t3tools/contracts";
import { cn } from "../lib/cn.ts";
import { t3, t3Store, useT3 } from "../t3/client.ts";

const normalizePath = (path: string) => path.trim().replace(/(?<=.)[\\/]+$/, "");
const comparablePath = (path: string) => normalizePath(path).replace(/\\/g, "/");
const isAbsolutePath = (path: string) => /^(?:\/|~(?:[\\/]|$)|[A-Za-z]:[\\/]|\\\\)/.test(path);
/** client-runtime state/projects.ts inferProjectTitleFromPath: the last path segment. */
const titleFromPath = (path: string) => normalizePath(path).split(/[\\/]/).findLast(Boolean) ?? path;

export function AddProjectDialog(props: { onClose: () => void }) {
  const projects = useT3((s) => s.shell.projects);
  const workspaceFolders = useT3((s) => s.workspaceFolders);
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const projectByPath = new Map([...projects.values()].map((p) => [comparablePath(p.workspaceRoot), p] as const));
  const candidates = workspaceFolders.filter((folder) => !projectByPath.has(comparablePath(folder)));
  const typed = normalizePath(query);
  const filtered = typed.length === 0 ? candidates : candidates.filter((folder) => folder.toLowerCase().includes(typed.toLowerCase()));
  // A typed path that no open folder matches becomes its own item.
  const items = typed.length > 0 && !filtered.some((f) => comparablePath(f) === comparablePath(typed)) ? [typed, ...filtered] : filtered;

  const addProject = async (rawPath: string) => {
    const path = normalizePath(rawPath);
    if (path.length === 0) return setError("Enter a project path.");
    if (!isAbsolutePath(path)) return setError("Relative paths require an active project.");
    const existing = projectByPath.get(comparablePath(path));
    if (existing) {
      t3Store.setState({ draft: { projectId: existing.id }, activeThreadId: null, sideThreadId: null });
      return props.onClose();
    }
    setPending(true);
    setError(null);
    try {
      const projectId = ProjectId.make(crypto.randomUUID());
      await t3.call((rpc) =>
        rpc["projects.mutate"]({
          type: "project.create",
          commandId: CommandId.make(crypto.randomUUID()),
          projectId,
          title: titleFromPath(path),
          workspaceRoot: path,
          createWorkspaceRootIfMissing: true,
          defaultModelSelection: null,
        }),
      );
      t3Store.setState({ draft: { projectId }, activeThreadId: null, sideThreadId: null });
      props.onClose();
    } catch (cause) {
      setError(`Failed to add project: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      setPending(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      props.onClose();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (items.length > 0) setHighlighted((i) => (i + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = items[Math.min(highlighted, items.length - 1)];
      if (!pending && (item ?? typed)) void addProject(item ?? typed);
    }
  };

  // Portaled out of the sidebar so it takes the app's palette, not [data-app-sidebar]'s.
  return createPortal(
    <div className="fixed inset-0 z-50">
      <div className="dialog-backdrop fixed inset-0 z-50" onPointerDown={props.onClose} />
      <div className="pointer-events-none fixed inset-0 z-50 flex flex-col items-center px-4 pt-[max(--spacing(4),4vh)] pb-[max(--spacing(4),4vh)] sm:pt-[10vh] sm:pb-[10vh]">
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Add project"
          className="dialog-glass pointer-events-auto relative flex max-h-105 min-h-0 w-full max-w-xl min-w-0 flex-col rounded-2xl border text-foreground outline-none"
        >
          <div className="px-[var(--command-shell-inset)] py-1.5">
            <div className="relative flex items-center">
              <FolderPlusIcon className="pointer-events-none absolute left-3 size-4 text-icon-muted" />
              <input
                autoFocus
                value={query}
                onChange={(event) => {
                  setQuery(event.currentTarget.value);
                  setHighlighted(0);
                  setError(null);
                }}
                onKeyDown={onKeyDown}
                placeholder="Add project"
                aria-label="Project path"
                className="h-10 w-full rounded-lg bg-transparent ps-9 pe-3 text-base outline-none placeholder:text-placeholder sm:h-9 sm:text-sm"
              />
            </div>
          </div>
          <div className="min-h-0 overflow-y-auto border-t border-foreground/[0.07] p-2">
            {items.length > 0 ? (
              <>
                {candidates.length > 0 ? <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">Open folders</div> : null}
                <ul role="listbox" aria-label="Folders">
                  {items.map((path, index) => (
                    <li key={path} role="option" aria-selected={index === highlighted}>
                      <button
                        type="button"
                        disabled={pending}
                        onMouseMove={() => setHighlighted(index)}
                        onClick={() => void addProject(path)}
                        className={cn(
                          "flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-left text-base outline-none select-none disabled:pointer-events-none disabled:opacity-64 sm:min-h-7 sm:text-sm",
                          index === highlighted && "bg-foreground/[0.09] text-foreground",
                        )}
                      >
                        <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-sm text-foreground">{titleFromPath(path)}</span>
                          <span className="truncate text-xs text-muted-foreground/85">{path}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="px-2 py-6 text-center text-xs text-muted-foreground">
                Every open folder is already a project. Enter a path to add another.
              </p>
            )}
          </div>
          {error ? (
            <div role="alert" className="border-t border-foreground/[0.07] px-4 py-2.5 text-sm text-destructive-foreground">
              {error}
            </div>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
