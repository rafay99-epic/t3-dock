// An open thread: header (back, breadcrumb for child threads, title, run spinner (a bell while the run
// waits on the user) and timer, PR chip, agents), the transcript, and the composer (which carries the
// model chip).
import type { ThreadHeaderView } from "../../src/panel/protocol.ts";
import { send } from "../bridge.ts";
import { Transcript } from "./transcript/Transcript.tsx";
import { Composer } from "./composer/Composer.tsx";
import { AgentsButton } from "./header/AgentsButton.tsx";
import { PullRequestChip } from "./header/PullRequestChip.tsx";
import { StatusIcon } from "./icons.tsx";
import { formatDuration } from "./format.ts";
import { useNow } from "./useNow.ts";

export function ThreadView({ header }: { header: ThreadHeaderView }) {
  const parent = header.breadcrumb.at(-1);
  // Loose `!= null`: an older host may omit `attention`, and missing must read as "not waiting".
  const waiting = header.attention != null;
  return (
    <div className="thread">
      <header className="bar">
        <button
          type="button"
          className="icon"
          aria-label={parent ? `Back to ${parent.title}` : "Back to threads"}
          title={parent ? parent.title : "Threads"}
          onClick={() => send(parent ? { type: "openThread", threadId: parent.id } : { type: "closeThread" })}
        >
          <i className="codicon codicon-arrow-left" />
        </button>
        <div className="crumbs">
          {header.breadcrumb.length > 0 ? <span className="parent">{parent?.title}</span> : null}
          <h1 title={header.title}>{header.title}</h1>
        </div>
        {header.running || waiting ? <RunStatus startedAt={header.runStartedAt} waiting={waiting} /> : null}
        <PullRequestChip pullRequest={header.pullRequest} threadId={header.id} />
        <AgentsButton header={header} />
      </header>
      <Transcript hasEarlier={header.hasEarlier} />
      <Composer header={header} />
    </div>
  );
}

/**
 * Spinner (or the waiting bell) plus elapsed time ("4m 12s") for the active run; its own component so the
 * tick re-renders only this. Not a live region: a screen reader would announce every second.
 */
function RunStatus({ startedAt, waiting }: { startedAt: number | null; waiting: boolean }) {
  const now = useNow(startedAt !== null);
  return (
    <span className="run-status">
      {waiting ? <StatusIcon status="waiting" label="Waiting for you" /> : <StatusIcon status="running" label="Running" />}
      {startedAt !== null ? <span className="run-time">{formatDuration(now - startedAt)}</span> : null}
    </span>
  );
}
