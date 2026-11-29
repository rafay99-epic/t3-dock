// One-line rows: reasoning ("Thought for 12s"), the turn summary ("Worked for 4m"), dividers and notices.
import type { TranscriptRow } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { TurnActions } from "../agents/TurnActions.tsx";
import { formatDuration } from "../format.ts";
import { useOpen } from "./uiState.ts";

type Row<K extends TranscriptRow["kind"]> = Extract<TranscriptRow, { kind: K }>;

/** A muted toggle line with a chevron. */
export function FoldLine({ open, onToggle, children, className }: { open: boolean; onToggle: () => void; children: React.ReactNode; className?: string }) {
  return (
    <button type="button" className={`fold-line ${className ?? ""}`} aria-expanded={open} onClick={onToggle}>
      <i className={`codicon codicon-chevron-${open ? "down" : "right"} chevron`} aria-hidden />
      {children}
    </button>
  );
}

/** Thinking: open while it streams, then folded to "Thought for 12s". */
export function ReasoningRow({ row }: { row: Row<"reasoning"> }) {
  const [open, setOpen] = useOpen(row.id, row.streaming);
  const label = row.streaming ? "Thinking" : row.durationMs !== null && row.durationMs >= 1000 ? `Thought for ${formatDuration(row.durationMs)}` : "Thought";
  return (
    <div className="reasoning">
      <FoldLine open={open} onToggle={() => setOpen(!open)}>
        {row.streaming ? <i className="codicon codicon-loading codicon-modifier-spin" aria-hidden /> : null}
        <span>{label}</span>
      </FoldLine>
      {open && row.text ? <div className="reasoning-text">{row.text}</div> : null}
    </div>
  );
}

/** Opens by default only when the turn failed, so its steps stay visible. */
export const turnOpenByDefault = (row: Row<"turn">) => row.failed === true;

/** "Worked for 4m 12s", "Stopped after 30s", "Failed". */
export function turnLabel(row: Pick<Row<"turn">, "durationMs" | "failed" | "interrupted">): string {
  const ended = row.failed === true || row.interrupted;
  const verb = row.failed ? "Failed" : row.interrupted ? "Stopped" : "Worked";
  return row.durationMs === null ? verb : `${verb} ${ended ? "after" : "for"} ${formatDuration(row.durationMs)}`;
}

const filesLabel = (n: number) => (n > 0 ? `${n} ${n === 1 ? "file" : "files"} changed` : null);

/** "Worked for 4m 12s · 3 files changed", folding the turn's steps, with Open diff and turn actions. */
export function TurnRow({ row }: { row: Row<"turn"> }) {
  const [open, setOpen] = useOpen(row.id, turnOpenByDefault(row));
  const label = turnLabel(row);
  const folds = (row.foldedIds?.length ?? 0) > 0;
  const files = filesLabel(row.filesChanged);
  return (
    <div className={`turn${row.failed ? " failed" : ""}`}>
      {folds ? (
        <FoldLine open={open} onToggle={() => setOpen(!open)}>
          <span>{label}</span>
        </FoldLine>
      ) : (
        <span className="fold-line static">{label}</span>
      )}
      {files ? <span className="turn-files">{files}</span> : null}
      {row.diffable ? (
        <button type="button" className="link turn-diff" onClick={() => send({ type: "openTurnDiff", runId: row.runId })}>
          Open diff
        </button>
      ) : null}
      <span className="turn-spacer" />
      <TurnActions runId={row.runId} />
    </div>
  );
}

const DIVIDER_ICON: Record<Row<"divider">["icon"], string> = {
  compaction: "fold",
  model: "symbol-event",
  handoff: "arrow-swap",
  fork: "repo-forked",
  interrupt: "debug-stop",
  info: "info",
};

export function DividerRow({ row }: { row: Row<"divider"> }) {
  return (
    <div className="divider" role="separator">
      <i className={`codicon codicon-${DIVIDER_ICON[row.icon]}`} aria-hidden />
      <span>{row.text}</span>
    </div>
  );
}

const NOTICE_ICON: Record<Row<"notice">["tone"], string> = { info: "info", warning: "warning", error: "error" };

export function NoticeRow({ row }: { row: Row<"notice"> }) {
  return (
    <div className={`notice-row ${row.tone}`} role={row.tone === "error" ? "alert" : undefined}>
      <i className={`codicon codicon-${NOTICE_ICON[row.tone]}`} aria-hidden />
      <span>{row.text}</span>
    </div>
  );
}
