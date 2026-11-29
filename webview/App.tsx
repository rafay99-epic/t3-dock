// The panel's screens: connect, folder states, this project's threads, or an open thread.
import { send } from "./bridge.ts";
import { dismissError, useStore } from "./store.ts";
import { ThreadList } from "./components/threads/ThreadList.tsx";
import { ThreadView } from "./components/ThreadView.tsx";

export function App() {
  const connection = useStore((s) => s.connection);
  const scope = useStore((s) => s.scope);
  const header = useStore((s) => s.header);
  const error = useStore((s) => s.error);

  return (
    <div className="app">
      {connection.kind === "offline" ? (
        <div className="banner warning" role="status">
          <i className="codicon codicon-debug-disconnect" aria-hidden />
          <span>
            {connection.message}. Retrying in {connection.retryInSec}s.
          </span>
          <button type="button" className="link" onClick={() => send({ type: "retry" })}>
            Retry now
          </button>
        </div>
      ) : null}
      {error ? (
        <div className="banner error" role="alert">
          <i className="codicon codicon-error" aria-hidden />
          <span>{error}</span>
          <button type="button" className="icon" aria-label="Dismiss" onClick={dismissError}>
            <i className="codicon codicon-close" />
          </button>
        </div>
      ) : null}
      {connection.kind === "unpaired" ? (
        <Empty icon="plug" text="Connect to your T3 server to see this project's threads.">
          <button type="button" className="primary" onClick={() => send({ type: "connect" })}>
            Connect
          </button>
        </Empty>
      ) : scope.kind === "loading" ? (
        <Empty icon="loading" text="Loading threads..." />
      ) : scope.kind === "noFolder" ? (
        <Empty icon="folder-opened" text="Open a folder to see its T3 threads." />
      ) : scope.kind === "notAProject" ? (
        <Empty icon="folder" text={`${scope.folderName} isn't a T3 project yet.`}>
          <button type="button" className="primary" onClick={() => send({ type: "addProject", path: scope.folderPath })}>
            Add to T3
          </button>
        </Empty>
      ) : header ? (
        <ThreadView header={header} />
      ) : (
        <ThreadList project={scope.project} others={scope.others} />
      )}
    </div>
  );
}

function Empty({ icon, text, children }: { icon: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="empty">
      <i className={`codicon codicon-${icon}`} aria-hidden />
      <p>{text}</p>
      {children}
    </div>
  );
}
