// One-line rows: reasoning ("Thought for 12s"), the turn summary ("Worked for 4m"), dividers and notices.
import type { TranscriptRow } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { TurnActions } from "../agents/TurnActions.tsx";
import { formatDuration } from "../format.ts";
import { StatusIcon } from "../icons.tsx";
import { useOpen } from "./uiState.ts";

type Row<K extends TranscriptRow["kind"]> = Extract<TranscriptRow, { kind: K }>;

/** A muted toggle line with a chevron; `busy` puts a spinner in the chevron's place (live reasoning). */
export function FoldLine({ open, onToggle, children, className, busy = false }: { open: boolean; onToggle: () => void; children: React.ReactNode; className?: string; busy?: boolean }) {
  return (
    <button type="button" className={`fold-line ${className ?? ""}`} aria-expanded={open} onClick={onToggle}>
      <i className={`codicon ${busy ? "codicon-loading codicon-modifier-spin" : `codicon-chevron-${open ? "down" : "right"}`} chevron`} aria-hidden />
      {children}
    </button>
  );
}

/** Thinking: open while it streams (a spinner in the chevron slot), then folded to "Thought for 12s". */
export function ReasoningRow({ row }: { row: Row<"reasoning"> }) {
  const [open, setOpen] = useOpen(row.id, row.streaming);
  const label = row.streaming ? "Thinking" : row.durationMs !== null && row.durationMs >= 1000 ? `Thought for ${formatDuration(row.durationMs)}` : "Thought";
  return (
    <div className="reasoning">
      <FoldLine open={open} onToggle={() => setOpen(!open)} busy={row.streaming}>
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

/**
 * "Worked for 4m 12s · 3 files changed", folding the turn's steps, with Open diff and turn actions.
 * The text stays muted; only the icon carries a failure (red error). A line with nothing to fold
 * leads with its status icon (check, or circle-slash when stopped) where the chevron would be.
 */
export function TurnRow({ row }: { row: Row<"turn"> }) {
  const [open, setOpen] = useOpen(row.id, turnOpenByDefault(row));
  const label = turnLabel(row);
  const folds = (row.foldedIds?.length ?? 0) > 0;
  const files = filesLabel(row.filesChanged);
  return (
    <div className="turn">
      <span className="turn-sum">
        {folds ? (
          <FoldLine open={open} onToggle={() => setOpen(!open)}>
            {row.failed ? <StatusIcon status="failed" /> : null}
            <span>{label}</span>
          </FoldLine>
        ) : (
          <span className="fold-line static">
            <StatusIcon status={row.failed ? "failed" : row.interrupted ? "stopped" : "done"} />
            <span>{label}</span>
          </span>
        )}
        {files ? (
          <>
            <span aria-hidden>·</span>
            <span className="turn-files">{files}</span>
          </>
        ) : null}
      </span>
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
  model: "arrow-swap",
  handoff: "arrow-right",
  fork: "repo-forked",
  interrupt: "circle-slash",
  info: "info",
};

export function DividerRow({ row }: { row: Row<"divider"> }) {
  return (
    <div className="divider">
      <i className={`codicon codicon-${DIVIDER_ICON[row.icon]}`} aria-hidden />
      {/* Paths may break after each "/" so a worktree path never leaves one orphan word. */}
      <span>{row.text.split("/").flatMap((part, i) => (i === 0 ? [part] : ["/", <wbr key={i} />, part]))}</span>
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
