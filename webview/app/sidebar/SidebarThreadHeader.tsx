// The sidebar's top bar: thread search, "Add project" and "New thread". Ports T3's
// SidebarThreadHeader (apps/web/src/components/sidebar/SidebarThreadHeader.tsx) without the
// project scope filter and shortcut hints.
import type { KeyboardEvent, ReactNode, RefObject } from "react";
import { FolderPlusIcon, SearchIcon, SquarePenIcon, XIcon } from "lucide-react";
import { cn } from "../lib/cn.ts";

export function SidebarThreadHeader(props: {
  hasProjects: boolean;
  onNewProject: () => void;
  onNewThread: () => void;
  newThreadDisabled: boolean;
  searchInputRef: RefObject<HTMLInputElement | null>;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  onSearchKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  isSearching: boolean;
  searchResultCount: number;
  activeSearchResultIndex: number;
  onClearSearch: () => void;
}) {
  const resultsVisible = props.isSearching && props.searchResultCount > 0;
  const activeResultExists = resultsVisible && props.activeSearchResultIndex < props.searchResultCount;
  return (
    <div className="flex items-center gap-1">
      <div className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-within:bg-sidebar-row-hover focus-within:text-sidebar-foreground focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring/70">
        <SearchIcon className="size-4 shrink-0 text-(--sidebar-icon-color)" />
        {/* ui/sidebar SidebarInput: an unstyled input in the sidebar's type. */}
        <input
          ref={props.searchInputRef}
          type="search"
          value={props.searchQuery}
          onChange={(event) => props.onSearchQueryChange(event.currentTarget.value)}
          onKeyDown={props.onSearchKeyDown}
          placeholder="Search"
          aria-label="Search threads"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={resultsVisible}
          aria-controls={resultsVisible ? "sidebar-thread-search-results" : undefined}
          aria-activedescendant={activeResultExists ? `sidebar-thread-search-result-${props.activeSearchResultIndex}` : undefined}
          className="h-auto min-w-0 flex-1 appearance-none bg-transparent p-0 text-sm leading-normal font-medium text-sidebar-foreground outline-none placeholder:text-sidebar-muted-foreground [&::-webkit-search-cancel-button]:hidden"
        />
        {props.isSearching ? (
          <button
            type="button"
            aria-label="Clear thread search"
            onClick={() => {
              props.onClearSearch();
              props.searchInputRef.current?.focus();
            }}
            // ui/button size "icon-micro" variant "ghost-muted".
            className="relative inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-transparent p-0 text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <XIcon className="size-3" />
          </button>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center">
        {props.hasProjects ? (
          <SidebarHeaderIconButton label="Add project" onClick={props.onNewProject}>
            <FolderPlusIcon />
          </SidebarHeaderIconButton>
        ) : null}
        <SidebarHeaderIconButton label="New thread" disabled={props.newThreadDisabled} onClick={props.onNewThread}>
          <SquarePenIcon />
        </SidebarHeaderIconButton>
      </div>
    </div>
  );
}

/** ui/sidebar SidebarMenuButton size "icon", as T3's header buttons use it. */
function SidebarHeaderIconButton(props: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.label}
      disabled={props.disabled}
      onClick={props.onClick}
      className={cn(
        "peer/menu-button relative flex size-7 shrink-0 cursor-pointer items-center justify-center gap-[var(--sidebar-control-gap)] overflow-hidden rounded-[var(--control-radius)] p-0 text-left font-medium text-sidebar-muted-foreground/80 outline-hidden ring-ring hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset active:bg-sidebar-row-active active:text-sidebar-foreground disabled:pointer-events-none disabled:opacity-64",
        "[&>svg:not([class*='size-'])]:size-4 [&>svg]:shrink-0 [&>svg]:text-[var(--sidebar-icon-color)] hover:[&>svg]:text-sidebar-foreground active:[&>svg]:text-sidebar-foreground",
      )}
    >
      {props.children}
    </button>
  );
}
