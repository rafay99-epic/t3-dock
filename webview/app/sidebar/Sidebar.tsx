// The thread list, by project. Placeholder layout; T3's SidebarProjectFolderHeader/SidebarThreadRow port replaces it.
import { t3Store, useT3 } from "../t3/client.ts";
import { sidebarFolders } from "./listing.ts";

export function Sidebar() {
  const shell = useT3((s) => s.shell);
  const folders = useT3((s) => s.workspaceFolders);
  const active = useT3((s) => s.activeThreadId);
  const groups = sidebarFolders(shell, folders);
  return (
    <nav data-app-sidebar className="flex w-64 shrink-0 flex-col overflow-y-auto border-border border-r bg-background px-2 py-2 text-sm">
      {groups.map((g) => (
        <section key={g.project.id} className="mb-2">
          <div className="flex h-8 items-center px-2.5 font-medium text-foreground/90">{g.project.title}</div>
          {g.threads.slice(0, 30).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => t3Store.setState({ activeThreadId: t.id, sideThreadId: null })}
              className={`flex h-9 w-full items-center rounded-md pr-2.5 pl-9 text-left ${t.id === active ? "bg-accent" : "hover:bg-accent"}`}
            >
              <span className="min-w-0 flex-1 truncate">{t.title || "Untitled thread"}</span>
            </button>
          ))}
        </section>
      ))}
    </nav>
  );
}
