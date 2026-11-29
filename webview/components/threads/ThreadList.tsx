// This project's threads: Active first, Snoozed and Settled folded. Status is an icon plus a word,
// never color alone.
import { useState } from "react";
import type { ProjectView, ThreadRowView } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { useStore } from "../../store.ts";
import { relativeTime } from "../format.ts";
import { NewThreadComposer } from "../composer/NewThreadComposer.tsx";
import { PullRequestChip } from "../header/PullRequestChip.tsx";

const STATUS: Record<ThreadRowView["state"], { icon: string; tone: string }> = {
  running: { icon: "loading", tone: "running" },
  "needs-input": { icon: "bell-dot", tone: "attention" },
  failed: { icon: "error", tone: "failed" },
  idle: { icon: "circle-outline", tone: "idle" },
};

export function ThreadList({ project, others }: { project: ProjectView; others: readonly ProjectView[] }) {
  const rows = useStore((s) => s.threads);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Record<"snoozed" | "settled", boolean>>({ snoozed: false, settled: false });
  const q = query.trim().toLowerCase();
  const visible = q ? rows.filter((r) => r.title.toLowerCase().includes(q)) : rows;
  const shelf = (name: ThreadRowView["shelf"]) => visible.filter((r) => r.shelf === name);
  const active = shelf("active");

  return (
    <div className="threads">
      <header className="bar">
        <i className="codicon codicon-folder" aria-hidden />
        {others.length > 0 ? (
          <select aria-label="Project" value={project.id} onChange={(e) => send({ type: "switchProject", projectId: e.target.value })}>
            {[project, ...others].map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        ) : (
          <h1 title={project.root}>{project.title}</h1>
        )}
      </header>
      <NewThreadComposer project={project} />
      <input className="search" type="search" placeholder="Search threads" value={query} onChange={(e) => setQuery(e.target.value)} />
      <ul className="rows">
        {active.map((row) => (
          <Row key={row.id} row={row} />
        ))}
        {(["snoozed", "settled"] as const).map((name) => {
          const list = shelf(name);
          if (list.length === 0) return null;
          const expanded = open[name] || q.length > 0 || (name === "settled" && active.length === 0);
          return (
            <li key={name} className="shelf">
              <button type="button" aria-expanded={expanded} onClick={() => setOpen({ ...open, [name]: !open[name] })}>
                <i className={`codicon codicon-chevron-${expanded ? "down" : "right"}`} aria-hidden />
                <span>{name === "snoozed" ? "Snoozed" : "Settled"}</span>
                <span className="count">{list.length}</span>
              </button>
              {expanded ? (
                <ul className="rows">
                  {list.map((row) => (
                    <Row key={row.id} row={row} />
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
        {visible.length === 0 ? <li className="none">{q ? "No threads match." : "No threads in this project yet."}</li> : null}
      </ul>
    </div>
  );
}

function Row({ row }: { row: ThreadRowView }) {
  const status = STATUS[row.state];
  const word = row.state === "running" ? "running" : row.state === "needs-input" ? (row.attention ?? "needs you") : row.state === "failed" ? "failed" : relativeTime(row.updatedAt);
  return (
    <li>
      <button type="button" className={`row ${status.tone}`} onClick={() => send({ type: "openThread", threadId: row.id })}>
        <i className={`codicon codicon-${status.icon}`} aria-hidden />
        <span className="title">{row.title}</span>
        {row.liveAgents > 0 ? (
          <span className="agents" title={`${row.liveAgents} agents running`}>
            <i className="codicon codicon-hubot" aria-hidden />
            {row.liveAgents}
          </span>
        ) : null}
        <PullRequestChip pullRequest={row.pullRequest} threadId={row.id} />
        <span className="meta">{word}</span>
      </button>
    </li>
  );
}
