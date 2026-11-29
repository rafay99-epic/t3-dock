// Turn-level agent actions for a finished turn's summary row: fork the thread at this turn, or open a
// side chat from it. Dimmed at rest, full strength on hover or keyboard focus (agents.css).
import { send } from "../../bridge.ts";

export function TurnActions({ runId }: { runId: string }) {
  return (
    <span className="turn-actions">
      <button type="button" className="icon" aria-label="Fork from this turn" title="Fork from this turn" onClick={() => send({ type: "forkThread", runId, sideChat: false })}>
        <i className="codicon codicon-repo-forked" aria-hidden />
      </button>
      <button type="button" className="icon" aria-label="Side chat from this turn" title="Side chat from this turn" onClick={() => send({ type: "forkThread", runId, sideChat: true })}>
        <i className="codicon codicon-comment-discussion" aria-hidden />
      </button>
    </span>
  );
}
