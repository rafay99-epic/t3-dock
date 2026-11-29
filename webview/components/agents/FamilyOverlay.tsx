// The Agents overlay: the open thread's whole family (orchestrator, delegated threads, subagents, forks
// and side chats) with status, click to open; plus the thread's agent actions: hand off to another
// model, fork, side chat, and merge back (the primary action in a side chat). Escape closes it and
// focus goes back to the header's Agents button.
import { useEffect, useRef, useState } from "react";
import type { FamilyMemberView, ThreadHeaderView } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { useStore } from "../../store.ts";
import { StatusIcon } from "../icons.tsx";
import { STATUS_LABEL, byProvider, describeModel, elapsed, isLive, metaText, modelKey, useNow } from "./agentFormat.ts";

const ROLE: Record<FamilyMemberView["role"], string> = {
  orchestrator: "Orchestrator",
  delegated: "Delegated",
  subagent: "Subagent",
  fork: "Fork",
  sideChat: "Side chat",
};

export function FamilyOverlay({ header, members, onClose, onRefresh }: { header: ThreadHeaderView; members: readonly FamilyMemberView[] | null; onClose: () => void; onRefresh: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  const [handOff, setHandOff] = useState(false);
  const now = useNow(members?.some((m) => isLive(m.status)) ?? false);
  const sideChat = members?.find((m) => m.current)?.role === "sideChat";

  // Focus Close on open; on close, back to the Agents button (AgentsButton.tsx) that opened the overlay.
  useEffect(() => {
    close.current?.focus();
    return () => document.querySelector<HTMLButtonElement>("button.agents-button")?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const act = (intent: Parameters<typeof send>[0]) => {
    send(intent);
    onClose();
  };

  return (
    <div className="family-overlay" role="dialog" aria-modal="true" aria-label={`Agents · ${header.title}`}>
      <header className="bar">
        <h1 title={header.title}>Agents · {header.title}</h1>
        <button type="button" className="icon" aria-label="Refresh" title="Refresh" onClick={onRefresh}>
          <i className="codicon codicon-refresh" aria-hidden />
        </button>
        <button ref={close} type="button" className="icon" aria-label="Close" title="Close" onClick={onClose}>
          <i className="codicon codicon-close" aria-hidden />
        </button>
      </header>
      {members === null ? (
        <p className="family-note">Loading the family...</p>
      ) : (
        <ul className="family-list">
          {members.map((member) => (
            <FamilyRow key={member.id} member={member} now={now} onOpen={() => act({ type: "openThread", threadId: member.id })} />
          ))}
        </ul>
      )}
      {header.readOnly ? null : (
        <div className="family-actions">
          {handOff ? (
            <HandOffForm header={header} onDone={onClose} onCancel={() => setHandOff(false)} />
          ) : (
            <>
              {sideChat ? (
                <button type="button" className="primary family-action" title="Bring this side chat into the thread it came from" onClick={() => act({ type: "mergeBack" })}>
                  <i className="codicon codicon-git-merge" aria-hidden /> Merge back
                </button>
              ) : null}
              <button type="button" className="secondary family-action" aria-label="Hand off to another model" title="Hand off to another model" onClick={() => setHandOff(true)}>
                <i className="codicon codicon-send" aria-hidden /> Hand off
              </button>
              <button type="button" className="secondary family-action" aria-label="Fork from here" title="Fork from here: a new thread from this point; the original stays as it is" onClick={() => act({ type: "forkThread", sideChat: false })}>
                <i className="codicon codicon-repo-forked" aria-hidden /> Fork
              </button>
              <button type="button" className="secondary family-action" title="Ask a side question, then merge back what's useful" onClick={() => act({ type: "forkThread", sideChat: true })}>
                <i className="codicon codicon-comment-discussion" aria-hidden /> Side chat
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function FamilyRow({ member, now, onOpen }: { member: FamilyMemberView; now: number; onOpen: () => void }) {
  const catalog = useStore((s) => s.models);
  const model = describeModel(member.model, catalog);
  const time = elapsed(member.status, member.startedAt, member.completedAt, now);
  return (
    <li>
      <button
        type="button"
        className={`family-row${member.current ? " current" : ""}`}
        data-status={member.status}
        style={{ paddingLeft: 8 + member.depth * 14 }}
        aria-current={member.current ? "true" : undefined}
        disabled={member.current}
        onClick={onOpen}
      >
        <StatusIcon status={member.status} />
        <span className="family-main">
          <span className="family-title">{member.title}</span>
          <span className="family-meta">
            <span className="agent-status" data-status={member.status}>
              {STATUS_LABEL[member.status]}
            </span>
            {` · ${metaText(member.title, ROLE[member.role], model?.name)}`}
          </span>
        </span>
        {time ? <span className="family-time">{time}</span> : null}
      </button>
    </li>
  );
}

/** "Hand off to another model": a task and a model; the host sends delegated_task.request on the open thread's run. */
function HandOffForm({ header, onDone, onCancel }: { header: ThreadHeaderView; onDone: () => void; onCancel: () => void }) {
  const catalog = useStore((s) => s.models);
  const others = catalog.filter((m) => !(m.instanceId === header.model?.instanceId && m.model === header.model.model));
  const [task, setTask] = useState("");
  const [choice, setChoice] = useState(() => {
    const first = others[0] ?? catalog[0];
    return first ? modelKey(first) : "";
  });
  const [instanceId = "", model = ""] = choice.split("\u0000");
  const ready = task.trim().length > 0 && instanceId !== "" && model !== "";
  const submit = () => {
    if (!ready) return;
    send({ type: "delegateTask", task: task.trim(), model: { instanceId, model } });
    onDone();
  };
  return (
    <form
      className="handoff"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label className="handoff-field">
        <span>Task</span>
        <textarea
          className="handoff-task"
          placeholder="What should the other model do?"
          rows={3}
          value={task}
          onChange={(e) => setTask(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
          }}
        />
      </label>
      {catalog.length === 0 ? (
        <p className="family-note">No models from the server yet.</p>
      ) : (
        <label className="handoff-field">
          <span>Model</span>
          <span className="handoff-select">
            <select className="handoff-model" value={choice} onChange={(e) => setChoice(e.target.value)}>
              {[...byProvider(catalog)].map(([provider, options]) => (
                <optgroup key={provider} label={provider}>
                  {options.map((m) => (
                    <option key={modelKey(m)} value={modelKey(m)}>
                      {m.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <i className="codicon codicon-chevron-down" aria-hidden />
          </span>
        </label>
      )}
      <div className="handoff-buttons">
        <button type="submit" className="primary" disabled={!ready}>
          Hand off
        </button>
        <button type="button" className="secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
