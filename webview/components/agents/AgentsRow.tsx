// The `agents` transcript row: provider subagents and delegated threads as cards. One agent is a card;
// several in one turn fold under "3 subagents · 2 running", open while any runs. A card with a child
// thread opens it (drill-down); a running subagent has Stop.
import { useState } from "react";
import type { AgentCardView, TranscriptRow } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { useStore } from "../../store.ts";
import { STATUS_ICON, describeModel, elapsed, isLive, providerOf, useNow } from "./agentFormat.ts";

type AgentsRowView = Extract<TranscriptRow, { kind: "agents" }>;

const REVIEWER = /\b(review|reviewer|council|audit)\b/i;

/** "3 subagents", "4 reviewers", "2 delegated threads", "3 agents". */
function noun(cards: readonly AgentCardView[]): string {
  const n = cards.length;
  if (cards.every((c) => c.kind === "subagent")) return n === 1 ? "1 subagent" : `${n} subagents`;
  if (cards.every((c) => c.kind === "delegated")) {
    if (cards.every((c) => REVIEWER.test(c.title))) return n === 1 ? "1 reviewer" : `${n} reviewers`;
    return n === 1 ? "1 delegated thread" : `${n} delegated threads`;
  }
  return `${n} agents`;
}

/** "2 running", "1 needs input", "1 failed", "9 findings" or "done". */
function summary(cards: readonly AgentCardView[]): string {
  const count = (status: AgentCardView["status"]) => cards.filter((c) => c.status === status).length;
  const running = count("running") + count("queued");
  const parts: string[] = [];
  if (running > 0) parts.push(`${running} running`);
  if (count("waiting") > 0) parts.push(`${count("waiting")} needs input`);
  if (count("failed") > 0) parts.push(`${count("failed")} failed`);
  if (running === 0 && count("waiting") === 0) {
    const counted = cards.filter((c) => c.findings !== undefined);
    if (counted.length > 0) {
      const total = counted.reduce((sum, c) => sum + (c.findings ?? 0), 0);
      parts.push(total === 1 ? "1 finding" : `${total} findings`);
    } else if (parts.length === 0) parts.push(count("stopped") === cards.length ? "stopped" : "done");
  }
  return parts.join(" · ");
}

export function AgentsRow({ row }: { row: AgentsRowView }) {
  const live = row.cards.some((c) => isLive(c.status));
  const now = useNow(live);
  const [open, setOpen] = useState<boolean | null>(null);
  const [only] = row.cards;
  if (row.cards.length === 1 && only) return <AgentCard card={only} now={now} />;
  const expanded = open ?? live;
  const providers = [...new Set(row.cards.map((c) => c.model?.provider ?? ""))].slice(0, 3);
  return (
    <div className="agents-group">
      <button type="button" className="agents-head" aria-expanded={expanded} onClick={() => setOpen(!expanded)}>
        <i className={`codicon codicon-chevron-${expanded ? "down" : "right"}`} aria-hidden />
        <span className="agent-monos" aria-hidden>
          {providers.map((p) => (
            <span key={p} className="agent-mono">
              {providerOf(p).mono}
            </span>
          ))}
        </span>
        <span className="agents-noun">{noun(row.cards)}</span>
        <span className={`agents-summary${live ? " live" : ""}`}>{summary(row.cards)}</span>
      </button>
      {expanded ? (
        <div className="agents-cards">
          {row.cards.map((card) => (
            <AgentCard key={card.id} card={card} now={now} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** One agent: monogram, title, elapsed, type and model, then the progress line or result. */
export function AgentCard({ card, now }: { card: AgentCardView; now: number }) {
  const catalog = useStore((s) => s.models);
  const model = describeModel(card.model, catalog);
  const status = STATUS_ICON[card.status];
  const time = elapsed(card.status, card.startedAt, card.completedAt, now);
  const type = card.agentType ?? (card.kind === "delegated" ? (model?.provider.label ?? "Delegated") : "Subagent");
  const body = (
    <>
      <span className="agent-mono" title={model?.provider.label}>
        {model?.provider.mono ?? "AI"}
      </span>
      <span className="agent-main">
        <span className="agent-top">
          <span className="agent-title">{card.title}</span>
          {time ? <span className="agent-time">{time}</span> : null}
        </span>
        <span className="agent-meta">
          <i className={`codicon codicon-${status.icon}`} aria-label={status.label} title={status.label} />
          <span>{[type, model?.name].filter(Boolean).join(" · ")}</span>
          {card.findings !== undefined ? <span className="agent-findings">{card.findings === 1 ? "1 finding" : `${card.findings} findings`}</span> : null}
        </span>
        {card.line ? <span className="agent-line">{card.line}</span> : null}
      </span>
    </>
  );
  return (
    <div className="agent-card" data-status={card.status}>
      {card.childThreadId ? (
        <button type="button" className="agent-open" title={`Open ${card.title}`} onClick={() => card.childThreadId && send({ type: "openThread", threadId: card.childThreadId })}>
          {body}
          <i className="codicon codicon-chevron-right agent-go" aria-hidden />
        </button>
      ) : (
        <div className="agent-open">{body}</div>
      )}
      {card.canStop ? (
        <button type="button" className="icon agent-stop" aria-label={`Stop ${card.title}`} title="Stop this subagent" onClick={() => send({ type: "stopSubagent", subagentId: card.id })}>
          <i className="codicon codicon-debug-stop" />
        </button>
      ) : null}
    </div>
  );
}
