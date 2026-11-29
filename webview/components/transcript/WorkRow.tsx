// A work group: one summary line ("Ran 4 commands, edited 2 files") that opens to its entries. Commands
// expand to their output (tail inline, full output on demand, live output while running and open);
// edits open the native diff; reads open the file.
import { useEffect } from "react";
import type { TranscriptRow, WorkEntryView } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { formatDuration } from "../format.ts";
import { FoldLine } from "./Lines.tsx";
import { useCommandOutput, useOpen } from "./uiState.ts";

type WorkRowView = Extract<TranscriptRow, { kind: "work" }>;
type Entry<K extends WorkEntryView["kind"]> = Extract<WorkEntryView, { kind: K }>;

const basename = (path: string) => path.split(/[\\/]/).pop() ?? path;
const dirname = (path: string) => {
  const parts = path.split(/[\\/]/);
  return parts.length > 1 ? parts.slice(-3, -1).join("/") : "";
};

function StatusIcon({ status, idle }: { status: WorkEntryView["status"]; idle: string }) {
  if (status === "running") return <i className="codicon codicon-loading codicon-modifier-spin status running" aria-label="Running" />;
  if (status === "failed") return <i className="codicon codicon-error status failed" aria-label="Failed" />;
  return <i className={`codicon codicon-${idle} status`} aria-hidden />;
}

export function WorkRow({ row }: { row: WorkRowView }) {
  const [open, setOpen] = useOpen(row.id, row.defaultOpen ?? row.status !== "done");
  const time = row.status !== "running" && row.durationMs !== null && row.durationMs >= 1000 ? formatDuration(row.durationMs) : null;
  return (
    <div className={`work ${row.status}`}>
      <FoldLine open={open} onToggle={() => setOpen(!open)}>
        <StatusIcon status={row.status} idle="tools" />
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
          <StatusIcon status={entry.status} idle={entry.web ? "globe" : "search"} />
          <span className="entry-verb">{entry.web ? "Web" : "Search"}</span>
          <span className="entry-main mono">{entry.query}</span>
        </div>
      );
    case "tool":
      return (
        <div className="entry" title={entry.detail ?? entry.title}>
          <StatusIcon status={entry.status} idle="symbol-method" />
          <span className="entry-main">{entry.title}</span>
          {entry.detail ? <span className="entry-dim mono">{entry.detail}</span> : null}
        </div>
      );
    case "thought":
      return <ThoughtEntry entry={entry} />;
  }
}

/** An edit: opens the native diff, real file on the right. */
function EditEntry({ entry }: { entry: Entry<"edit"> }) {
  return (
    <button type="button" className="entry clickable" title={`Open the diff of ${entry.path}`} onClick={() => send({ type: "openEditDiff", itemId: entry.id })}>
      <StatusIcon status={entry.status} idle="edit" />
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
      <StatusIcon status={entry.status} idle="eye" />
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
        <StatusIcon status={entry.status === "failed" ? "done" : entry.status} idle="lightbulb" />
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
        <StatusIcon status={entry.status} idle="terminal" />
        <span className="entry-main mono">{entry.title ?? entry.command.split("\n", 1)[0]}</span>
        {failedCode !== null ? <span className="exit">exit {failedCode}</span> : null}
        {time ? <span className="entry-dim">{time}</span> : null}
      </button>
      {open ? <CommandBody entry={entry} /> : null}
    </div>
  );
}

/** An open command: the full command line, its output, and actions. Mounted only while open. */
function CommandBody({ entry }: { entry: Entry<"command"> }) {
  const running = entry.status === "running";
  const fetched = useCommandOutput(entry.id);
  useEffect(() => {
    if (!running) return;
    send({ type: "watchCommandOutput", itemId: entry.id, watch: true });
    return () => send({ type: "watchCommandOutput", itemId: entry.id, watch: false });
  }, [running, entry.id]);
  const output = fetched?.text ?? entry.outputTail;
  const canFetch = !running && fetched === undefined && (entry.outputOmitted === true || entry.outputTail !== null);
  return (
    <div className="command-body">
      {entry.title ? <pre className="command-line">{entry.command}</pre> : null}
      {output ? (
        <pre className="output">
          {fetched?.truncated ? "[earlier output cut]\n" : null}
          {output}
        </pre>
      ) : running ? (
        <div className="entry-dim output-empty">Waiting for output</div>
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
