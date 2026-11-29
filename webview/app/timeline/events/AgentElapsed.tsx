// Ports T3 web components/chat/AgentElapsed.tsx (and lib/tickTextContent): elapsed time of an agent,
// rewritten once a second as text while it runs, without re-rendering React.
import { isOrchestrationV2WorkActive, type OrchestrationV2Subagent } from "@t3tools/contracts";
import { deriveSubagentElapsedMs } from "@t3tools/shared/orchestrationTiming";

export interface AgentTiming {
  readonly status: OrchestrationV2Subagent["status"];
  readonly startedAt: string | null;
  readonly completedAt: string | null;
}

export function formatElapsedSeconds(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  if (minutes === 0) return `${seconds}s`;
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
  return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
}

function formatCompactElapsedSeconds(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  if (minutes >= 600) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / 6) / 10}h`;
}

/** Text of an agent's elapsed time at `nowMs`, or "" when it has none. */
export function agentElapsedText(agent: AgentTiming, nowMs: number, compact = false): string {
  const elapsedMs = deriveSubagentElapsedMs(agent, nowMs);
  if (elapsedMs === null) return "";
  return (compact ? formatCompactElapsedSeconds : formatElapsedSeconds)(elapsedMs / 1000);
}

export function AgentElapsed({ agent, compact = false }: { agent: AgentTiming; compact?: boolean }) {
  const { status, startedAt, completedAt } = agent;
  if (deriveSubagentElapsedMs(agent, 0) === null) return null;
  const live = isOrchestrationV2WorkActive(status);
  const text = () => agentElapsedText({ status, startedAt, completedAt }, Date.now(), compact);
  return (
    <span
      ref={(node) => {
        if (!node) return;
        node.textContent = text();
        if (!live) return;
        const timer = window.setInterval(() => {
          node.textContent = text();
        }, 1000);
        return () => window.clearInterval(timer);
      }}
      className="tabular-nums"
    />
  );
}
