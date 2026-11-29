// The T3 tab: project sidebar, the thread, and a side pane for a child thread, like T3 web.
import { useEffect } from "react";
import { onHost, toHost } from "./host.ts";
import { Sidebar } from "./sidebar/Sidebar.tsx";
import { t3, t3Store, useT3 } from "./t3/client.ts";
import { ThreadPane } from "./ThreadPane.tsx";

export function App() {
  const connection = useT3((s) => s.connection);
  const activeThreadId = useT3((s) => s.activeThreadId);
  const sideThreadId = useT3((s) => s.sideThreadId);

  useEffect(() => {
    const off = onHost((m) => {
      switch (m.type) {
        case "init":
          t3.init(m.baseUrl, m.token, m.workspaceFolders);
          t3Store.setState({ activeThreadId: m.threadId });
          return;
        case "openThread":
          t3Store.setState({ activeThreadId: m.threadId, sideThreadId: null });
          return;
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
      {activeThreadId ? (
        <ThreadPane threadId={activeThreadId} />
      ) : (
        <div className="flex flex-1 items-center justify-center text-muted-foreground text-sm">
          {connection.kind === "offline" ? connection.message : "Pick a thread"}
        </div>
      )}
      {sideThreadId ? (
        <div className="flex w-[44%] min-w-[360px] border-border border-l">
          <ThreadPane threadId={sideThreadId} onClose={() => t3Store.setState({ sideThreadId: null })} />
        </div>
      ) : null}
    </div>
  );
}
