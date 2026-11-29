// The T3 tab, scoped to the project open in the editor: its threads (home), a thread, or the
// new-thread draft. A child thread (subagent, delegated task) opens in a side pane, like T3.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowLeftIcon, FolderPlusIcon } from "lucide-react";
import { onHost, toHost } from "./host.ts";
import { workspaceProjects } from "./project/scope.ts";
import { ProjectHome } from "./project/ProjectHome.tsx";
import { AddProjectDialog } from "./sidebar/AddProjectDialog.tsx";
import { t3, t3Store, useT3 } from "./t3/client.ts";
import { ThreadPane } from "./ThreadPane.tsx";
import { DraftComposer } from "./composer/index.ts";

const goHome = () => t3Store.setState({ activeThreadId: null, sideThreadId: null, draft: null });

export function App() {
  const connection = useT3((s) => s.connection);
  const activeThreadId = useT3((s) => s.activeThreadId);
  const sideThreadId = useT3((s) => s.sideThreadId);
  const draft = useT3((s) => s.draft);
  const shell = useT3((s) => s.shell);
  const workspaceFolders = useT3((s) => s.workspaceFolders);
  const chosenProjectId = useT3((s) => s.projectId);
  const projects = useMemo(() => workspaceProjects(shell, workspaceFolders), [shell, workspaceFolders]);
  const project = projects.find((p) => p.id === chosenProjectId) ?? projects[0];
  const [addingProject, setAddingProject] = useState(false);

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
          const { shell: current, workspaceFolders: folders, projectId } = t3Store.getState();
          const scoped = workspaceProjects(current, folders);
          const target = scoped.find((p) => p.id === projectId) ?? scoped[0];
          if (target) t3Store.setState({ draft: { projectId: target.id }, activeThreadId: null, sideThreadId: null });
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
  useEffect(() => toHost({ type: "project", title: project?.title ?? null }), [project?.title]);

  if (connection.kind === "unpaired") {
    return (
      <Centered>
        <p className="text-muted-foreground">Connect to your T3 server to see this project's threads.</p>
        <button type="button" onClick={() => toHost({ type: "connect" })} className="rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground">
          Connect
        </button>
      </Centered>
    );
  }

  const main = draft ? (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <BackBar onBack={goHome} />
      <DraftComposer projectId={draft.projectId} />
    </div>
  ) : activeThreadId ? (
    <ThreadPane key={activeThreadId} threadId={activeThreadId} onBack={goHome} />
  ) : project ? (
    <ProjectHome project={project} projects={projects} />
  ) : shell.sequence < 0 ? (
    <Centered>
      <p className="text-muted-foreground">{connection.kind === "offline" ? connection.message : "Loading threads..."}</p>
    </Centered>
  ) : (
    <Centered>
      <p className="text-muted-foreground">{workspaceFolders.length ? "This folder isn't a T3 project yet." : "Open a folder to see its T3 threads."}</p>
      {workspaceFolders.length ? (
        <button type="button" onClick={() => setAddingProject(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground">
          <FolderPlusIcon className="size-4" />
          Add to T3
        </button>
      ) : null}
    </Centered>
  );

  return (
    <div className="flex h-full min-h-0">
      {main}
      {sideThreadId ? (
        <div className="flex w-[44%] min-w-[360px] border-border border-l">
          <ThreadPane key={sideThreadId} threadId={sideThreadId} onClose={() => t3Store.setState({ sideThreadId: null })} />
        </div>
      ) : null}
      {addingProject ? <AddProjectDialog onClose={() => setAddingProject(false)} /> : null}
    </div>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm">{children}</div>;
}

/** The back row above the draft: returns to the project's threads. */
function BackBar({ onBack }: { onBack: () => void }) {
  return (
    <div className="flex h-11 shrink-0 items-center px-3 sm:px-5">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-muted-foreground text-sm hover:bg-accent hover:text-foreground">
        <ArrowLeftIcon className="size-4" />
        Threads
      </button>
    </div>
  );
}
