// A work group: one summary line ("Ran 4 commands, edited 2 files") that opens to its entries. Commands
// expand to their output (tail inline, full output on demand, live output while running and open);
// edits open the native diff; reads open the file. Red marks only the status icon and the exit badge.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { ItemStatus, TranscriptRow, WorkEntryView } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { formatDuration } from "../format.ts";
import { StatusIcon } from "../icons.tsx";
import { FoldLine } from "./Lines.tsx";
import { useCommandOutput, useOpen } from "./uiState.ts";

type WorkRowView = Extract<TranscriptRow, { kind: "work" }>;
type Entry<K extends WorkEntryView["kind"]> = Extract<WorkEntryView, { kind: K }>;

const basename = (path: string) => path.split(/[\\/]/).pop() ?? path;
const dirname = (path: string) => {
  const parts = path.split(/[\\/]/);
  return parts.length > 1 ? parts.slice(-3, -1).join("/") : "";
};

/** The shared spinner or error icon while running or failed; the kind's own muted icon (`idle`) once done. */
function EntryIcon({ status, idle }: { status: ItemStatus; idle: string }) {
  if (status === "done") return <i className={`codicon codicon-${idle} idle`} aria-hidden />;
  return <StatusIcon status={status} label={status === "running" ? "Running" : "Failed"} />;
}

export function WorkRow({ row }: { row: WorkRowView }) {
  const [open, setOpen] = useOpen(row.id, row.defaultOpen ?? row.status !== "done");
  const time = row.status !== "running" && row.durationMs !== null && row.durationMs >= 1000 ? formatDuration(row.durationMs) : null;
  return (
    <div className={`work ${row.status}`}>
      <FoldLine open={open} onToggle={() => setOpen(!open)}>
        <EntryIcon status={row.status} idle="tools" />
        <span className="work-summary">{row.summary}</span>
        {time ? <span className="work-time">{time}</span> : null}
      </FoldLine>
      {open ? (
        <ul className="entries">
          {row.entries.map((entry) => (
            <li key={entry.id}>
              <EntryView entry={entry} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function EntryView({ entry }: { entry: WorkEntryView }) {
  switch (entry.kind) {
    case "command":
      return <CommandEntry entry={entry} />;
    case "edit":
      return <EditEntry entry={entry} />;
    case "read":
      return <ReadEntry entry={entry} />;
    case "search":
      return (
        <div className="entry" title={entry.query}>
          <EntryIcon status={entry.status} idle={entry.web ? "globe" : "search"} />
          <span className="entry-verb">{entry.web ? "Web" : "Search"}</span>
          <span className="entry-main mono">{entry.query}</span>
        </div>
      );
    case "tool":
      return <ToolEntry entry={entry} />;
    case "thought":
      return <ThoughtEntry entry={entry} />;
  }
}

/** A tool call. Failed: its error under it (one muted line, two at most), or "Failed" as the title when T3 sent none. */
function ToolEntry({ entry }: { entry: Entry<"tool"> }) {
  const failed = entry.status === "failed";
  return (
    <>
      <div className="entry" title={failed && !entry.error ? "Failed" : (entry.detail ?? entry.title)}>
        <EntryIcon status={entry.status} idle="symbol-method" />
        <span className="entry-main">{entry.title}</span>
        {entry.detail ? <span className="entry-dim mono">{entry.detail}</span> : null}
      </div>
      {failed && entry.error ? (
        <div className="entry-error" title={entry.error}>
          {entry.error}
        </div>
      ) : null}
    </>
  );
}

/** An edit: opens the native diff, real file on the right. */
function EditEntry({ entry }: { entry: Entry<"edit"> }) {
  return (
    <button type="button" className="entry clickable" title={`Open the diff of ${entry.path}`} onClick={() => send({ type: "openEditDiff", itemId: entry.id })}>
      <EntryIcon status={entry.status} idle="edit" />
      <span className="entry-main">{basename(entry.path)}</span>
      <span className="entry-dim">{dirname(entry.path)}</span>
      {entry.additions > 0 ? <span className="added">+{entry.additions}</span> : null}
      {entry.deletions > 0 ? <span className="removed">-{entry.deletions}</span> : null}
    </button>
  );
}

/** A read: opens the file when the path is absolute. */
function ReadEntry({ entry }: { entry: Entry<"read"> }) {
  const [first] = entry.paths;
  const openable = first?.startsWith("/") === true;
  return (
    <button type="button" className={`entry${openable ? " clickable" : ""}`} disabled={!openable} title={entry.paths.join("\n")} onClick={() => first && send({ type: "openFile", path: first })}>
      <EntryIcon status={entry.status} idle="file" />
      <span className="entry-verb">Read</span>
      <span className="entry-main">{entry.paths.map(basename).join(", ")}</span>
      <span className="entry-dim">{first ? dirname(first) : ""}</span>
    </button>
  );
}

function ThoughtEntry({ entry }: { entry: Entry<"thought"> }) {
  const [open, setOpen] = useOpen(entry.id, false);
  const label = entry.status === "running" ? "Thinking" : entry.durationMs !== null && entry.durationMs >= 1000 ? `Thought for ${formatDuration(entry.durationMs)}` : "Thought";
  return (
    <div className="thought">
      <button type="button" className="entry clickable" aria-expanded={open} disabled={!entry.text} onClick={() => setOpen(!open)}>
        <EntryIcon status={entry.status === "failed" ? "done" : entry.status} idle="lightbulb" />
        <span className="entry-verb">{label}</span>
      </button>
      {open && entry.text ? <div className="reasoning-text">{entry.text}</div> : null}
    </div>
  );
}

/** A command line; open shows its output. Running and open: live output from the host. */
function CommandEntry({ entry }: { entry: Entry<"command"> }) {
  const [open, setOpen] = useOpen(entry.id, entry.status === "running");
  const failedCode = entry.exitCode !== null && entry.exitCode !== 0 ? entry.exitCode : null;
  const time = entry.durationMs !== null && entry.durationMs >= 1000 ? formatDuration(entry.durationMs) : null;
  return (
    <div className="command">
      <button type="button" className="entry clickable" aria-expanded={open} title={entry.command} onClick={() => setOpen(!open)}>
        <EntryIcon status={entry.status} idle="terminal" />
        <span className="entry-main mono">{entry.title ?? entry.command.split("\n", 1)[0]}</span>
        {failedCode !== null ? <span className="exit">exit {failedCode}</span> : null}
        {time ? <span className="work-time">{time}</span> : null}
      </button>
      {open ? <CommandBody entry={entry} /> : null}
    </div>
  );
}

/**
 * True while `ref`'s box has more content below the fold, so the output can fade at its bottom edge
 * (and stop fading once scrolled to the end). Rechecked when `content` changes and on scroll.
 */
function useMoreBelow(ref: RefObject<HTMLElement | null>, content: unknown): readonly [boolean, () => void] {
  const [more, setMore] = useState(false);
  const check = useCallback(() => {
    const el = ref.current;
    setMore(el !== null && el.scrollHeight - el.scrollTop - el.clientHeight > 1);
  }, [ref]);
  useLayoutEffect(() => check(), [check, content]);
  return [more, check] as const;
}

/** An open command: the full command line, its output, and actions. Mounted only while open. */
function CommandBody({ entry }: { entry: Entry<"command"> }) {
  const running = entry.status === "running";
  const fetched = useCommandOutput(entry.id);
  const pre = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (!running) return;
    send({ type: "watchCommandOutput", itemId: entry.id, watch: true });
    return () => send({ type: "watchCommandOutput", itemId: entry.id, watch: false });
  }, [running, entry.id]);
  const output = fetched?.text ?? entry.outputTail;
  const canFetch = !running && fetched === undefined && (entry.outputOmitted === true || entry.outputTail !== null);
  const [moreBelow, onScroll] = useMoreBelow(pre, output);
  return (
    <div className="command-body">
      {entry.title ? <pre className="command-line">{entry.command}</pre> : null}
      {output ? (
        <pre ref={pre} className={`output${moreBelow ? " more-below" : ""}`} onScroll={onScroll}>
          {fetched?.truncated ? <span className="output-cut">Earlier output hidden{"\n"}</span> : null}
          {output}
        </pre>
      ) : running ? (
        <div className="output-empty">
          <StatusIcon status="running" />
          <span>Waiting for output...</span>
        </div>
      ) : null}
      <div className="command-actions">
        {canFetch ? (
          <button type="button" className="link" onClick={() => send({ type: "loadCommandOutput", itemId: entry.id })}>
            {entry.outputTail === null ? "Show output" : "Full output"}
          </button>
        ) : null}
        <button type="button" className="link" onClick={() => send({ type: "runInTerminal", command: entry.command })}>
          Run in terminal
        </button>
        <button type="button" className="link" onClick={() => send({ type: "copy", text: entry.command })}>
          Copy
        </button>
      </div>
    </div>
  );
}
