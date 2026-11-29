// One transcript row, read from the store by id so a patch re-renders only the rows it touched.
// Each row renders inside an error boundary: one bad row never blanks the panel.
import { Component, memo, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { TranscriptRow } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { useStore } from "../../store.ts";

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
      return <div className="msg user">{row.text}</div>;
    case "assistant":
      return (
        <div className="msg assistant markdown">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{row.markdown}</ReactMarkdown>
        </div>
      );
    default:
      return <div className="msg unknown">{row.kind === "unknown" ? row.itemType : row.kind}</div>;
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
