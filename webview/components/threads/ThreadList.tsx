// This project's threads: Active first, Snoozed and Settled folded. Status is an icon plus a word,
// never color alone; a needs-input row's icon says what it needs.
import { useState } from "react";
import type { ProjectView, ThreadRowView } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { useStore } from "../../store.ts";
import { relativeTime } from "../format.ts";
import { StatusIcon } from "../icons.tsx";
import { NewThreadComposer } from "../composer/NewThreadComposer.tsx";
import { PullRequestChip } from "../header/PullRequestChip.tsx";

/** Needs-input icon by `attention` kind; anything else gets the generic bell. */
const NEEDS_ICON: Record<string, string> = { approval: "shield", question: "question", "key needed": "key" };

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
      {rows.length > 0 ? (
        <div className="search">
          <i className="codicon codicon-search" aria-hidden />
          <input type="search" aria-label="Search threads" placeholder="Search threads" value={query} onChange={(e) => setQuery(e.target.value)} />
          {query ? (
            <button type="button" className="icon" aria-label="Clear search" title="Clear search" onClick={() => setQuery("")}>
              <i className="codicon codicon-close" />
            </button>
          ) : null}
        </div>
      ) : null}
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
        {visible.length === 0 ? (
          <li className="none">
            {q ? (
              <>
                No threads match "{query.trim()}".
                <button type="button" className="link" onClick={() => setQuery("")}>
                  Clear search
                </button>
              </>
            ) : (
              "No threads yet. Start one above."
            )}
          </li>
        ) : null}
      </ul>
    </div>
  );
}

function Row({ row }: { row: ThreadRowView }) {
  const word = row.state === "running" ? "running" : row.state === "needs-input" ? (row.attention ?? "needs you") : row.state === "failed" ? "failed" : relativeTime(row.updatedAt);
  const tone = row.state === "needs-input" ? "attention" : row.state;
  return (
    <li>
      <button type="button" className={`row ${tone}${row.unread ? " unread" : ""}`} onClick={() => send({ type: "openThread", threadId: row.id })}>
        <RowIcon row={row} />
        <span className="title">{row.title}</span>
        {row.unread ? (
          <>
            <span className="unread-dot" aria-hidden />
            <span className="sr-only">unread</span>
          </>
        ) : null}
        {row.liveAgents > 0 ? (
          <span className="agents" title={`${row.liveAgents} agents running`}>
            <i className="codicon codicon-hubot" aria-hidden />
            <span className="agents-n" aria-hidden>
              {row.liveAgents}
            </span>
            <span className="sr-only">{row.liveAgents} agents running</span>
          </span>
        ) : null}
        <PullRequestChip pullRequest={row.pullRequest} threadId={row.id} />
        <span className="meta">{word}</span>
      </button>
    </li>
  );
}

/** Decorative: the meta word next to it says the same thing. */
function RowIcon({ row }: { row: ThreadRowView }) {
  switch (row.state) {
    case "running":
      return <StatusIcon status="running" />;
    case "failed":
      return <StatusIcon status="failed" />;
    case "needs-input":
      return <i className={`codicon codicon-${NEEDS_ICON[row.attention ?? ""] ?? "bell-dot"} status-waiting`} aria-hidden />;
    case "idle":
      return <i className="codicon codicon-circle-outline" aria-hidden />;
  }
}
