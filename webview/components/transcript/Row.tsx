// One transcript row, read from the store by id so a patch re-renders only the rows it touched.
// Each row renders inside an error boundary: one bad row never blanks the panel.
import { Component, memo, type ReactNode } from "react";
import type { TranscriptRow } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { useStore } from "../../store.ts";
import { AgentsRow } from "../agents/AgentsRow.tsx";
import { Markdown } from "../markdown/Markdown.tsx";
import { ApprovalCard, PlanCard, QuestionCard, SecretCard } from "./Cards.tsx";
import { DividerRow, NoticeRow, ReasoningRow, TurnRow } from "./Lines.tsx";
import { UserRow } from "./UserRow.tsx";
import { WorkRow } from "./WorkRow.tsx";

export const Row = memo(function Row({ id }: { id: string }) {
  const row = useStore((s) => s.rowsById.get(id));
  if (!row) return null;
  return (
    <RowBoundary id={id}>
      <RowContent row={row} />
    </RowBoundary>
  );
});

function RowContent({ row }: { row: TranscriptRow }) {
  switch (row.kind) {
    case "user":
      return <UserRow row={row} />;
    case "assistant":
      return (
        <>
          <Markdown text={row.markdown} className="msg assistant" />
          {row.streaming ? (
            <span className="streaming-cue">
              <i className="codicon codicon-loading codicon-modifier-spin status-running" aria-hidden />
              Writing
            </span>
          ) : null}
        </>
      );
    case "reasoning":
      return <ReasoningRow row={row} />;
    case "work":
      return <WorkRow row={row} />;
    case "agents":
      return <AgentsRow row={row} />;
    case "approval":
      return <ApprovalCard row={row} />;
    case "question":
      return <QuestionCard row={row} />;
    case "secret":
      return <SecretCard row={row} />;
    case "plan":
      return <PlanCard row={row} />;
    case "divider":
      return <DividerRow row={row} />;
    case "turn":
      return <TurnRow row={row} />;
    case "notice":
      return <NoticeRow row={row} />;
    case "unknown":
      return (
        <div className="msg unknown">
          <i className="codicon codicon-question" aria-hidden />
          <span>Unknown item from a newer server: {row.itemType}</span>
        </div>
      );
  }
}

class RowBoundary extends Component<{ id: string; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown): void {
    send({ type: "log", level: "error", message: `Row ${this.props.id} failed to render: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}` });
  }

  override render(): ReactNode {
    return this.state.failed ? <div className="msg notice error">Couldn't render this item.</div> : this.props.children;
  }
}
