// The tab's home: this project's threads, like a Claude Code session list, drawn with T3's thread
// rows (status, time, unread) and T3's Snoozed / Settled shelves. Child threads (subagents,
// delegated tasks) stay inside their parent, as in T3.
import { useMemo, useState } from "react";
import { PlusIcon, SearchIcon } from "lucide-react";
import type { ProjectShell } from "../../../src/state/shell.ts";
import { t3Store, useT3 } from "../t3/client.ts";
import { sidebarListing } from "../sidebar/listing.ts";
import { foldSearch } from "../sidebar/logic.ts";
import { ProjectFavicon } from "../sidebar/ProjectFavicon.tsx";
import { SidebarSectionHeader } from "../sidebar/SidebarSectionHeader.tsx";
import { SidebarThreadRow } from "../sidebar/SidebarThreadRow.tsx";
import { useNowMinute } from "../sidebar/useNowMinute.ts";

const SETTLED_PAGE = 25;

const openThread = (threadId: string) => t3Store.setState({ activeThreadId: threadId, sideThreadId: null, draft: null });

export function ProjectHome({ project, projects }: { project: ProjectShell; projects: readonly ProjectShell[] }) {
  const shell = useT3((s) => s.shell);
  const nowMs = useNowMinute();
  const [query, setQuery] = useState("");
  const [snoozedOpen, setSnoozedOpen] = useState(false);
  // null: open the Settled shelf only when the project has no active threads.
  const [settledToggle, setSettledOpen] = useState<boolean | null>(null);
  const [settledShown, setSettledShown] = useState(SETTLED_PAGE);

  const listing = useMemo(() => sidebarListing(shell, [project.workspaceRoot], nowMs), [shell, project.workspaceRoot, nowMs]);
  const mine = <T extends { readonly projectId: string }>(threads: readonly T[]) => threads.filter((t) => t.projectId === project.id);
  const folded = foldSearch(query);
  const matches = <T extends { readonly title: string }>(threads: readonly T[]) => (folded ? threads.filter((t) => foldSearch(t.title).includes(folded)) : threads);
  const active = matches([...mine(listing.pinned), ...(listing.folders.find((f) => f.project.id === project.id)?.threads ?? [])]);
  const snoozed = matches(mine(listing.snoozed));
  const settled = matches(mine(listing.settled));
  const settledOpen = settledToggle ?? active.length === 0;

  const row = (thread: (typeof active)[number], shelf: "active" | "snoozed" | "settled") => (
    <SidebarThreadRow key={thread.id} thread={thread} variant="folder" shelf={shelf} project={project} isActive={false} onSelect={openThread} />
  );

  return (
    <div data-app-sidebar="" className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-background px-3 sm:px-12">
      <div className="chat-content-lane w-full pt-4 pb-8">
        <header className="flex h-12 items-center gap-3">
          <ProjectFavicon project={project} className="size-5" />
          {projects.length > 1 ? (
            <select
              aria-label="Project"
              value={project.id}
              onChange={(e) => t3Store.setState({ projectId: e.target.value })}
              className="min-w-0 truncate bg-transparent font-semibold text-base text-foreground outline-none"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          ) : (
            <h1 className="min-w-0 truncate font-semibold text-base text-foreground">{project.title}</h1>
          )}
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => t3Store.setState({ draft: { projectId: project.id }, activeThreadId: null, sideThreadId: null })}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 font-medium text-primary-foreground text-sm hover:bg-primary/90"
          >
            <PlusIcon className="size-4" />
            New thread
          </button>
        </header>
        <label className="mt-2 mb-3 flex h-8 items-center gap-2 rounded-lg bg-input/40 px-2.5 text-muted-foreground text-sm focus-within:ring-1 focus-within:ring-ring">
          <SearchIcon className="size-3.5 shrink-0" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search threads" className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground" />
        </label>
        <ul className="flex flex-col gap-px text-sidebar-foreground">
          {active.length === 0 && snoozed.length === 0 && settled.length === 0 ? (
            <li className="px-2 py-6 text-center text-muted-foreground text-sm">{folded ? "No threads match." : "No threads in this project yet."}</li>
          ) : null}
          {active.map((t) => row(t, "active"))}
          {snoozed.length > 0 ? (
            <SidebarSectionHeader shelf="snoozed" label="Snoozed" count={snoozed.length} className="mt-3" expanded={snoozedOpen || Boolean(folded)} onToggle={() => setSnoozedOpen(!snoozedOpen)} />
          ) : null}
          {snoozedOpen || folded ? snoozed.map((t) => row(t, "snoozed")) : null}
          {settled.length > 0 ? (
            <SidebarSectionHeader shelf="settled" label="Settled" count={settled.length} className="mt-3" expanded={settledOpen || Boolean(folded)} onToggle={() => setSettledOpen(!settledOpen)} />
          ) : null}
          {settledOpen || folded ? settled.slice(0, settledShown).map((t) => row(t, "settled")) : null}
          {(settledOpen || folded) && settled.length > settledShown ? (
            <li className="list-none">
              <button type="button" onClick={() => setSettledShown(settledShown + SETTLED_PAGE)} className="h-8 w-full rounded-md px-2 text-left text-muted-foreground text-xs hover:bg-accent">
                Show {Math.min(SETTLED_PAGE, settled.length - settledShown)} more
              </button>
            </li>
          ) : null}
        </ul>
      </div>
    </div>
  );
}
