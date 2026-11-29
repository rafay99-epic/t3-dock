// An open thread: header (back, breadcrumb for child threads, title, model, run timer), the transcript,
// and the composer.
import type { ThreadHeaderView } from "../../src/panel/protocol.ts";
import { send } from "../bridge.ts";
import { Transcript } from "./transcript/Transcript.tsx";
import { Composer } from "./composer/Composer.tsx";
import { AgentsButton } from "./header/AgentsButton.tsx";
import { ModelChip } from "./header/ModelChip.tsx";
import { PullRequestChip } from "./header/PullRequestChip.tsx";

export function ThreadView({ header }: { header: ThreadHeaderView }) {
  const parent = header.breadcrumb.at(-1);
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
        {header.running ? <i className="codicon codicon-loading running" aria-label="Running" /> : null}
        <PullRequestChip pullRequest={header.pullRequest} threadId={header.id} />
        <AgentsButton header={header} />
      </header>
      <div className="subbar">
        <ModelChip header={header} />
      </div>
      <Transcript hasEarlier={header.hasEarlier} />
      <Composer header={header} />
    </div>
  );
}
