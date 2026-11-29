// Root of the chat webview: folds HostMessages into state and picks the screen.

import { useEffect, useReducer } from "react";
import type { ThreadView } from "../src/protocol.ts";
import { Composer } from "./Composer.tsx";
import { ErrorNotice, OfflineBanner, Skeleton, TRANSCRIPT_SKELETON, Unpaired } from "./connection.tsx";
import { runtimeLabel } from "./format.ts";
import { PlainHeader, ThreadHeader } from "./Header.tsx";
import { LaunchForm, LaunchFormSkeleton } from "./LaunchForm.tsx";
import { initialState, isHostMessage, reduce } from "./state.ts";
import { Transcript } from "./Transcript.tsx";
import { post } from "./vscode.ts";

export function App() {
  const [state, dispatch] = useReducer(reduce, initialState);

  useEffect(() => {
    const onMessage = (event: MessageEvent<unknown>) => {
      if (isHostMessage(event.data)) dispatch(event.data);
    };
    window.addEventListener("message", onMessage);
    post({ type: "ready" });
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const { connection, thread, launchOptions, error } = state;
  if (connection.kind === "unpaired") return <Unpaired />;

  const online = connection.kind === "online";
  const loading = connection.kind === "connecting" || thread === undefined;

  return (
    <div className="app">
      {thread ? <ThreadHeader view={thread} /> : <PlainHeader title={thread === null ? "New thread" : "T3"} />}
      {connection.kind === "offline" && (
        <OfflineBanner key={state.connectionSeq} message={connection.message} retryInSec={connection.retryInSec} />
      )}
      {/* Each body renders a scroll area then a composer; CSS order puts the error notice between them. */}
      <div className="body">
        {loading ? (
          <LoadingBody thread={thread ?? null} online={online} />
        ) : thread === null ? (
          launchOptions === null ? (
            <LaunchFormSkeleton online={online} />
          ) : (
            <LaunchForm options={launchOptions} online={online} />
          )
        ) : (
          <ThreadBody key={thread.threadId} view={thread} online={online} />
        )}
        {error !== null && <ErrorNotice message={error} onDismiss={() => dispatch({ type: "dismissError" })} />}
      </div>
    </div>
  );
}

function ThreadBody({ view, online }: { readonly view: ThreadView; readonly online: boolean }) {
  const running = view.state === "running";
  return (
    <>
      <Transcript view={view} />
      <Composer
        draftKey={view.threadId}
        online={online}
        running={running}
        modelLabel={view.model}
        runtimeLabel={runtimeLabel(view.runtimeMode)}
        onSend={(text, mode) => post({ type: "send", text, mode })}
        onStop={() => post({ type: "stop" })}
      />
    </>
  );
}

function LoadingBody({ thread, online }: { readonly thread: ThreadView | null; readonly online: boolean }) {
  return (
    <>
      <div className="scroll">
        <Skeleton rows={TRANSCRIPT_SKELETON} />
      </div>
      <Composer
        draftKey={thread?.threadId ?? "new"}
        online={online}
        running={false}
        modelLabel={thread?.model ?? ""}
        runtimeLabel={thread ? runtimeLabel(thread.runtimeMode) : ""}
        ready={false}
        onSend={() => {}}
      />
    </>
  );
}
