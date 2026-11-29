// The thread sidebar in T3's folder mode. Ports T3 web's Sidebar (apps/web/src/components/Sidebar.tsx,
// boring sidebar): search and actions on top, pinned rows, project folders of active threads, then the
// Snoozed and Settled shelves at the bottom. Settled threads page in 10, then 25 at a time, like T3, so
// thousands of threads stay cheap. Width follows threadSidebarWidth.ts and drags like SidebarRail.
import { useCallback, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { ChevronDownIcon, PlusIcon } from "lucide-react";
import { t3Store, useT3 } from "../t3/client.ts";
import { cn } from "../lib/cn.ts";
import { AddProjectDialog } from "./AddProjectDialog.tsx";
import { listedAncestorId, newThreadProjectId, sidebarListing } from "./listing.ts";
import { foldSearch, resolveThreadActivityTimestamp } from "./logic.ts";
import { SidebarProjectFolderHeader } from "./SidebarProjectFolderHeader.tsx";
import { SidebarSectionHeader } from "./SidebarSectionHeader.tsx";
import { SidebarThreadHeader } from "./SidebarThreadHeader.tsx";
import { SidebarSearchResultRow, SidebarThreadRow } from "./SidebarThreadRow.tsx";
import { useNowMinute } from "./useNowMinute.ts";

const SETTLED_TAIL_INITIAL_COUNT = 10;
const SETTLED_TAIL_PAGE_COUNT = 25;
const SEARCH_RESULT_LIMIT = 100;
// threadSidebarWidth.ts
const WIDTH_KEY = "chat_thread_sidebar_width";
const DEFAULT_WIDTH = 16 * 16;
const MIN_WIDTH = 13 * 16;
const MAIN_CONTENT_MIN_WIDTH = 40 * 16;
const SETTLED_EXPANDED_KEY = "t3code:sidebar:settled-expanded";
const SNOOZED_EXPANDED_KEY = "t3code:sidebar:snoozed-expanded";
const COLLAPSED_FOLDERS_KEY = "t3dock:sidebar:collapsed-folders";

// Webview storage can be missing or throw; the sidebar works without it.
function readStored<T>(key: string, fallback: T, valid: (value: unknown) => value is T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const value: unknown = JSON.parse(raw);
    return valid(value) ? value : fallback;
  } catch {
    return fallback;
  }
}
function writeStored(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}
const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

function useStoredState<T>(key: string, fallback: T, valid: (value: unknown) => value is T) {
  const [value, setValue] = useState(() => readStored(key, fallback, valid));
  const update = useCallback(
    (next: T) => {
      setValue(next);
      writeStored(key, next);
    },
    [key],
  );
  return [value, update] as const;
}

const maxWidth = () => Math.max(MIN_WIDTH, window.innerWidth - MAIN_CONTENT_MIN_WIDTH);
const clampWidth = (width: number) => Math.min(maxWidth(), Math.max(MIN_WIDTH, width));

export function Sidebar() {
  const shell = useT3((s) => s.shell);
  const workspaceFolders = useT3((s) => s.workspaceFolders);
  const activeThreadId = useT3((s) => s.activeThreadId);
  const nowMs = useNowMinute();
  const listing = useMemo(() => sidebarListing(shell, workspaceFolders, nowMs), [shell, workspaceFolders, nowMs]);
  const activeRowId = useMemo(() => listedAncestorId(shell, activeThreadId), [shell, activeThreadId]);

  const [width, setWidth] = useStoredState(WIDTH_KEY, DEFAULT_WIDTH, isNumber);
  const [collapsedFolders, setCollapsedFolders] = useStoredState<string[]>(COLLAPSED_FOLDERS_KEY, [], isStringArray);
  const [settledExpanded, setSettledExpanded] = useStoredState(SETTLED_EXPANDED_KEY, false, isBoolean);
  const [snoozedExpanded, setSnoozedExpanded] = useStoredState(SNOOZED_EXPANDED_KEY, false, isBoolean);
  const [settledVisibleCount, setSettledVisibleCount] = useState(SETTLED_TAIL_INITIAL_COUNT);
  const [addingProject, setAddingProject] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeSearchResultIndex, setActiveSearchResultIndex] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selectThread = useCallback((threadId: string) => {
    t3Store.setState({ activeThreadId: threadId, sideThreadId: null, draft: null });
  }, []);
  const startThreadInProject = useCallback((projectId: string) => {
    t3Store.setState({ draft: { projectId }, activeThreadId: null, sideThreadId: null });
  }, []);
  const toggleFolder = useCallback(
    (projectId: string) => {
      setCollapsedFolders(collapsedFolders.includes(projectId) ? collapsedFolders.filter((id) => id !== projectId) : [...collapsedFolders, projectId]);
    },
    [collapsedFolders, setCollapsedFolders],
  );

  // Search: title matches across every listed thread, newest activity first.
  const folded = foldSearch(searchQuery);
  const isSearching = folded.length > 0;
  const searchResults = useMemo(() => {
    if (!isSearching) return [];
    return listing.listed
      .filter((thread) => foldSearch(thread.title).includes(folded))
      .map((thread) => ({ thread, at: Date.parse(resolveThreadActivityTimestamp(thread) ?? "") || 0 }))
      .sort((a, b) => b.at - a.at)
      .slice(0, SEARCH_RESULT_LIMIT)
      .map(({ thread }) => thread);
  }, [isSearching, folded, listing.listed]);
  const settledIds = useMemo(() => new Set(listing.settled.map((t) => t.id)), [listing.settled]);
  const clearSearch = () => {
    setSearchQuery("");
    setActiveSearchResultIndex(0);
  };
  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && isSearching) {
      event.preventDefault();
      clearSearch();
      return;
    }
    if (searchResults.length === 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : searchResults.length - 1;
      setActiveSearchResultIndex((i) => (i + step) % searchResults.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const result = searchResults[activeSearchResultIndex];
      if (result) {
        clearSearch();
        selectThread(result.id);
      }
    }
  };

  const onRailPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const rail = event.currentTarget;
    rail.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startWidth = clampWidth(width);
    const move = (e: globalThis.PointerEvent) => setWidth(clampWidth(startWidth + e.clientX - startX));
    const stop = () => {
      rail.removeEventListener("pointermove", move);
      rail.removeEventListener("pointerup", stop);
      rail.removeEventListener("lostpointercapture", stop);
    };
    rail.addEventListener("pointermove", move);
    rail.addEventListener("pointerup", stop);
    rail.addEventListener("lostpointercapture", stop);
  };

  const projectOf = (projectId: string) => listing.projectById.get(projectId) ?? null;
  const rows: ReactNode[] = [];
  for (const thread of listing.pinned) {
    rows.push(
      <SidebarThreadRow key={thread.id} thread={thread} variant="slim" shelf="active" project={projectOf(thread.projectId)} isActive={thread.id === activeRowId} onSelect={selectThread} />,
    );
  }
  const collapsedSet = new Set(collapsedFolders);
  for (const folder of listing.folders) {
    const collapsed = collapsedSet.has(folder.project.id);
    // A closed folder still shows the open thread, and hints at the rest.
    const shown = collapsed ? folder.threads.filter((t) => t.id === activeRowId) : folder.threads;
    rows.push(
      <SidebarProjectFolderHeader
        key={`project-folder:${folder.project.id}`}
        project={folder.project}
        collapsed={collapsed}
        hiddenThreads={collapsed ? folder.threads.filter((t) => t.id !== activeRowId) : []}
        onToggle={toggleFolder}
        onNewThread={startThreadInProject}
      />,
    );
    for (const thread of shown) {
      rows.push(
        <SidebarThreadRow key={thread.id} thread={thread} variant="folder" shelf="active" project={folder.project} isActive={thread.id === activeRowId} onSelect={selectThread} />,
      );
    }
  }
  if (listing.snoozed.length > 0) {
    rows.push(
      <SidebarSectionHeader
        key="snoozed-shelf-header"
        shelf="snoozed"
        label="Snoozed"
        count={listing.snoozed.length}
        className="mt-auto"
        expanded={snoozedExpanded}
        onToggle={() => setSnoozedExpanded(!snoozedExpanded)}
      />,
    );
    for (const thread of snoozedExpanded ? listing.snoozed : listing.snoozed.filter((t) => t.id === activeRowId)) {
      rows.push(
        <SidebarThreadRow key={thread.id} thread={thread} variant="slim" shelf="snoozed" project={projectOf(thread.projectId)} isActive={thread.id === activeRowId} onSelect={selectThread} />,
      );
    }
  }
  const visibleSettled = listing.settled.slice(0, settledVisibleCount);
  const activeSettled = listing.settled.find((t) => t.id === activeRowId);
  if (activeSettled && !visibleSettled.includes(activeSettled)) visibleSettled.push(activeSettled);
  const hiddenSettledCount = Math.max(0, listing.settled.length - visibleSettled.length);
  if (listing.settled.length > 0) {
    rows.push(
      <SidebarSectionHeader
        key="settled-shelf-header"
        shelf="settled"
        label="Settled"
        count={listing.settled.length}
        className={cn(listing.snoozed.length === 0 && "mt-auto")}
        expanded={settledExpanded}
        onToggle={() => setSettledExpanded(!settledExpanded)}
      />,
    );
    for (const thread of settledExpanded ? visibleSettled : activeSettled ? [activeSettled] : []) {
      rows.push(
        <SidebarThreadRow key={thread.id} thread={thread} variant="slim" shelf="settled" project={projectOf(thread.projectId)} isActive={thread.id === activeRowId} onSelect={selectThread} />,
      );
    }
  }

  const hasProjects = shell.projects.size > 0;
  return (
    <nav
      data-app-sidebar=""
      aria-label="Threads"
      className="relative flex h-full shrink-0 flex-col border-sidebar-border border-r bg-sidebar surface-grain text-sidebar-foreground"
      style={{ width: clampWidth(width) }}
    >
      {/* SidebarContent: a fixed header group, then the scrolling list. */}
      <div className="w-full shrink-0">
        <div data-sidebar="group" className="relative z-[1] flex w-full min-w-0 flex-col p-[var(--sidebar-content-inset)]">
          <SidebarThreadHeader
            hasProjects={hasProjects}
            onNewProject={() => setAddingProject(true)}
            onNewThread={() => {
              const projectId = newThreadProjectId(shell, activeThreadId, listing.folders);
              if (projectId !== null) startThreadInProject(projectId);
            }}
            newThreadDisabled={!hasProjects}
            searchInputRef={searchInputRef}
            searchQuery={searchQuery}
            onSearchQueryChange={(value) => {
              setSearchQuery(value);
              setActiveSearchResultIndex(0);
            }}
            onSearchKeyDown={onSearchKeyDown}
            isSearching={isSearching}
            searchResultCount={searchResults.length}
            activeSearchResultIndex={activeSearchResultIndex}
            onClearSearch={clearSearch}
          />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div data-sidebar="content" className="flex min-h-full w-full min-w-0 flex-col [overflow-anchor:none]">
          <div data-sidebar="group" role="presentation" className="relative flex w-full min-w-0 flex-1 flex-col p-[var(--sidebar-content-inset)] pt-0">
            {isSearching ? (
              searchResults.length > 0 ? (
                <ul id="sidebar-thread-search-results" role="listbox" aria-label="Thread search results" className="flex flex-col gap-px">
                  {searchResults.map((thread, index) => (
                    <SidebarSearchResultRow
                      key={thread.id}
                      thread={thread}
                      project={projectOf(thread.projectId)}
                      isSettled={settledIds.has(thread.id)}
                      isHighlighted={activeSearchResultIndex === index}
                      isRouteActive={activeRowId === thread.id}
                      resultId={`sidebar-thread-search-result-${index}`}
                      onHighlight={() => setActiveSearchResultIndex(index)}
                      onSelect={() => {
                        clearSearch();
                        selectThread(thread.id);
                      }}
                    />
                  ))}
                </ul>
              ) : (
                <p role="status" className="px-2 py-6 text-center text-xs text-sidebar-muted-foreground">
                  No threads found
                </p>
              )
            ) : rows.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-2 py-6 text-center text-xs text-muted-foreground/60">
                {hasProjects ? (
                  <span>No threads yet</span>
                ) : (
                  <>
                    <span>No projects yet</span>
                    <button
                      type="button"
                      onClick={() => setAddingProject(true)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-sidebar-border px-2.5 py-1 text-2xs font-medium text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
                    >
                      <PlusIcon className="-mx-0.5 size-3" />
                      Add project
                    </button>
                  </>
                )}
              </div>
            ) : (
              <ul role="presentation" className="relative flex flex-1 flex-col gap-px">
                {rows}
                {settledExpanded && hiddenSettledCount > 0 ? (
                  <li className="list-none">
                    <button
                      type="button"
                      data-sidebar-row="settled:more"
                      onClick={() => setSettledVisibleCount((count) => count + SETTLED_TAIL_PAGE_COUNT)}
                      className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left text-sm text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
                    >
                      {/* Plus means "add", so revealing more uses a chevron. */}
                      <ChevronDownIcon aria-hidden className="size-4 shrink-0" />
                      {`Show ${Math.min(hiddenSettledCount, SETTLED_TAIL_PAGE_COUNT)} more`}
                    </button>
                  </li>
                ) : null}
              </ul>
            )}
          </div>
        </div>
      </div>
      {/* SidebarRail: drag to resize, double-click to reset. */}
      <button
        type="button"
        tabIndex={-1}
        aria-label="Resize Sidebar"
        title="Drag to resize sidebar"
        onPointerDown={onRailPointerDown}
        onDoubleClick={() => setWidth(DEFAULT_WIDTH)}
        className="absolute inset-y-0 -right-2 z-20 flex w-4 cursor-col-resize touch-none after:absolute after:inset-y-0 after:left-1/2 after:w-[2px] hover:after:bg-sidebar-border"
      />
      {addingProject ? <AddProjectDialog onClose={() => setAddingProject(false)} /> : null}
    </nav>
  );
}
