// The T3 tab: project sidebar, the thread, and a side pane for a child thread, like T3 web.
import { useEffect } from "react";
import { onHost, toHost } from "./host.ts";
import { Sidebar } from "./sidebar/Sidebar.tsx";
import { t3, t3Store, useT3 } from "./t3/client.ts";
import { ThreadPane } from "./ThreadPane.tsx";
import { DraftComposer } from "./composer/index.ts";

/** The project a new thread starts in: the active thread's, else the first folder open in the editor. */
function defaultDraftProject(): string | null {
  const { shell, activeThreadId, workspaceFolders } = t3Store.getState();
  const active = activeThreadId ? shell.threads.get(activeThreadId) : undefined;
  if (active) return active.projectId;
  const open = new Set(workspaceFolders.map((f) => f.replace(/[\\/]+$/, "")));
  const projects = [...shell.projects.values()];
  return (projects.find((p) => open.has(p.workspaceRoot.replace(/[\\/]+$/, ""))) ?? projects[0])?.id ?? null;
}

export function App() {
  const connection = useT3((s) => s.connection);
  const activeThreadId = useT3((s) => s.activeThreadId);
  const sideThreadId = useT3((s) => s.sideThreadId);
  const draft = useT3((s) => s.draft);

  useEffect(() => {
    const off = onHost((m) => {
      switch (m.type) {
        case "init":
          t3.init(m.baseUrl, m.token, m.workspaceFolders);
          t3Store.setState({ activeThreadId: m.threadId });
          return;
        case "openThread":
          t3Store.setState({ activeThreadId: m.threadId, sideThreadId: null, draft: null });
          return;
        case "newThread": {
          const projectId = defaultDraftProject();
          if (projectId) t3Store.setState({ draft: { projectId }, activeThreadId: null, sideThreadId: null });
          return;
        }
        case "unpaired":
          t3Store.setState({ connection: { kind: "unpaired" } });
          return;
      }
    });
    toHost({ type: "ready" });
    return off;
  }, []);

  useEffect(() => toHost({ type: "focusThread", threadId: activeThreadId }), [activeThreadId]);

  if (connection.kind === "unpaired") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-sm">
        <p className="text-muted-foreground">Connect to your T3 server to see your threads.</p>
        <button type="button" onClick={() => toHost({ type: "connect" })} className="rounded-md bg-primary px-3 py-1.5 font-medium text-primary-foreground">
          Connect
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0">
      <Sidebar />
      {draft ? (
        <DraftComposer projectId={draft.projectId} />
      ) : activeThreadId ? (
        <ThreadPane key={activeThreadId} threadId={activeThreadId} />
      ) : (
        <div className="flex flex-1 items-center justify-center text-muted-foreground text-sm">
          {connection.kind === "offline" ? connection.message : "Pick a thread"}
        </div>
      )}
      {sideThreadId ? (
        <div className="flex w-[44%] min-w-[360px] border-border border-l">
          <ThreadPane key={sideThreadId} threadId={sideThreadId} onClose={() => t3Store.setState({ sideThreadId: null })} />
        </div>
      ) : null}
    </div>
  );
}
