import { useState } from "react";
import type { AgentCardView, TranscriptRow } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { useStore } from "../../store.ts";
import { ProviderIcon, StatusIcon } from "../icons.tsx";
import { STATUS_LABEL, describeModel, elapsed, isLive, metaText, useNow } from "./agentFormat.ts";

type AgentsRowView = Extract<TranscriptRow, { kind: "agents" }>;
type Status = AgentCardView["status"];

const REVIEWER = /\b(review|reviewer|council|audit)\b/i;
const FINDINGS_PREFIX = /^\d+\s+findings?\s*:\s*/i;

function noun(cards: readonly AgentCardView[]): string {
  const n = cards.length;
  if (cards.every((c) => c.kind === "subagent")) return n === 1 ? "1 subagent" : `${n} subagents`;
  if (cards.every((c) => c.kind === "delegated")) {
    if (cards.every((c) => REVIEWER.test(c.title))) return n === 1 ? "1 reviewer" : `${n} reviewers`;
    return n === 1 ? "1 delegated thread" : `${n} delegated threads`;
  }
  return `${n} agents`;
}

function summary(cards: readonly AgentCardView[]): { text: string; status?: Status }[] {
  const count = (status: Status) => cards.filter((c) => c.status === status).length;
  const running = count("running") + count("queued");
  const parts: { text: string; status?: Status }[] = [];
  if (running > 0) parts.push({ text: `${running} running` });
  if (count("waiting") > 0) parts.push({ text: `${count("waiting")} needs input`, status: "waiting" });
  if (count("failed") > 0) parts.push({ text: `${count("failed")} failed`, status: "failed" });
  if (running === 0 && count("waiting") === 0) {
    const counted = cards.filter((c) => c.findings !== undefined);
    if (counted.length > 0) {
      const total = counted.reduce((sum, c) => sum + (c.findings ?? 0), 0);
      parts.push({ text: total === 1 ? "1 finding" : `${total} findings` });
    } else if (parts.length === 0) parts.push({ text: count("stopped") === cards.length ? "stopped" : "done" });
  }
  return parts;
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
        <span className="agent-providers" aria-hidden>
          {providers.map((p) => (
            <ProviderIcon key={p} provider={p} />
          ))}
        </span>
        <span className="agents-noun">{noun(row.cards)}</span>
        <span className="agents-summary">
          {summary(row.cards).map((part, i) => (
            <span key={part.text}>
              {i > 0 ? " · " : null}
              <span className="agent-status" data-status={part.status}>
                {part.text}
              </span>
            </span>
          ))}
        </span>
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

export function AgentCard({ card, now }: { card: AgentCardView; now: number }) {
  const catalog = useStore((s) => s.models);
  const model = describeModel(card.model, catalog);
  const time = elapsed(card.status, card.startedAt, card.completedAt, now);
  const type = card.agentType ?? (card.kind === "delegated" ? (model?.providerLabel ?? "Delegated") : "Subagent");
  const label = STATUS_LABEL[card.status];
  const lineIsStatus = card.line?.toLowerCase().startsWith(label.toLowerCase()) ?? false;
  const meta = metaText(card.title, type, model?.name);
  const line = lineIsStatus ? null : card.findings !== undefined ? card.line?.replace(FINDINGS_PREFIX, "") : (card.line ?? (card.status === "stopped" ? "Stopped by you" : null));
  const child = card.childThreadId;
  const open = child ? () => send({ type: "openThread", threadId: child }) : undefined;
  const review = open !== undefined && card.status === "waiting";
  const body = (
    <>
      <span className="agent-provider" title={model?.providerLabel}>
        <ProviderIcon provider={model?.driver ?? ""} />
      </span>
      <span className="agent-main">
        <span className="agent-title">{card.title}</span>
        <span className="agent-meta">
          <StatusIcon status={card.status} />
          <span>
            <span className="agent-status" data-status={card.status}>
              {lineIsStatus ? card.line : label}
            </span>
            {meta ? ` · ${meta}` : null}
          </span>
        </span>
        {line ? (
          <span className="agent-line" title={card.line ?? undefined}>
            {line}
          </span>
        ) : null}
      </span>
    </>
  );
  return (
    <div className="agent-card" data-status={card.status}>
      {open ? (
        <button type="button" className="agent-open" title={`Open ${card.title}`} onClick={open}>
          {body}
        </button>
      ) : (
        <div className="agent-open">{body}</div>
      )}
      {time || review || card.canStop || card.findings !== undefined ? (
        <span className="agent-side">
          {time ? <span className="agent-time">{time}</span> : null}
          {card.findings !== undefined ? <span className="agent-findings">{card.findings === 1 ? "1 finding" : `${card.findings} findings`}</span> : null}
          {review ? (
            <button type="button" className="secondary agent-action" aria-label={`Review ${card.title}`} title="Open the thread to respond" onClick={open}>
              Review
            </button>
          ) : card.canStop ? (
            <button type="button" className="secondary agent-action" aria-label={`Stop ${card.title}`} title="Stop this subagent" onClick={() => send({ type: "stopSubagent", subagentId: card.id })}>
              Stop
            </button>
          ) : null}
        </span>
      ) : null}
      <i className={`codicon codicon-${open && !review ? "chevron-right" : "blank"} agent-go`} aria-hidden />
    </div>
  );
}
