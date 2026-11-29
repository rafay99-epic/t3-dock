// Ports T3 web components/chat/TimelineV2EventRow.tsx (+ .logic.ts): an event row is a subagent
// card, a group of subagents started together (stacked avatars, "N subagents", a status summary,
// expanding to the cards), a secret or link request, or a lifecycle row.
import { memo, useState } from "react";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts";
import { subagentGroupSummary, summarizeSubagentStatuses } from "@t3tools/client-runtime/state/subagent-display";
import * as DateTime from "effect/DateTime";
import { ChevronDownIcon } from "lucide-react";
import { cn } from "../../lib/cn.ts";
import { useTimeline } from "../context.tsx";
import { WorkLogBlock } from "../rows/work.tsx";
import type { RowOf } from "../rows/types.ts";
import { LinkRequestCard } from "./LinkRequestCard.tsx";
import { SecretRequestCard } from "./SecretRequestCard.tsx";
import { EnvironmentSubagentAvatar, SubagentElapsed, useLiveSubagents, V2LifecycleRow } from "./V2LifecycleRow.tsx";

export function V2EventTimelineRow({ row }: { row: RowOf<"event"> }) {
  const { onOpenThread } = useTimeline();
  const { item, visibility } = row.projectedItem;
  if (item.type === "subagent" && (row.subagents?.length ?? 1) > 1) {
    return <V2SubagentGroup key={row.id} row={row} />;
  }
  if (item.type === "secret_request") return <SecretRequestCard item={item} visibility={visibility} />;
  if (item.type === "link_request") return <LinkRequestCard item={item} visibility={visibility} />;
  return <V2LifecycleRow item={item} resourceSummary={row.resourceSummary} onOpenThread={onOpenThread} />;
}

/** The group's span: earliest start to latest end, live while any member is. */
function subagentGroupTiming(
  agents: ReadonlyArray<{ status: OrchestrationV2TurnItem["status"]; startedAt: DateTime.Utc | null; completedAt: DateTime.Utc | null }>,
) {
  let startMs: number | null = null;
  let endMs: number | null = null;
  let endUnknown = false;
  for (const agent of agents) {
    if (agent.startedAt) {
      const ms = DateTime.toEpochMillis(agent.startedAt);
      startMs = startMs === null ? ms : Math.min(startMs, ms);
    }
    if (agent.completedAt) {
      const ms = DateTime.toEpochMillis(agent.completedAt);
      endMs = endMs === null ? ms : Math.max(endMs, ms);
    } else {
      endUnknown = true;
    }
  }
  const live = agents.some(({ status }) => status === "pending" || status === "running" || status === "waiting");
  return {
    status: live ? ("running" as const) : ("completed" as const),
    startedAt: startMs === null ? null : new Date(startMs).toISOString(),
    completedAt: live || endUnknown || endMs === null ? null : new Date(endMs).toISOString(),
  };
}

// Expanded groups survive row remounts (virtualization, thread switches), like T3's
// workGroupViewState.expandedEntries.
const expandedGroups = new Set<string>();

const V2SubagentGroup = memo(function V2SubagentGroup({ row }: { row: RowOf<"event"> }) {
  const { onOpenThread } = useTimeline();
  const groupId = `subagent-group:${row.id}`;
  const [expanded, setExpanded] = useState(() => expandedGroups.has(groupId));
  const members = (row.subagents ?? [row.projectedItem]).flatMap(({ item }) => (item.type === "subagent" ? [item] : []));
  const liveAgents = useLiveSubagents(row.projectedItem.item.threadId);
  const agents = members.map((item) => {
    const live = liveAgents?.find((agent) => agent.id === item.subagentId);
    return {
      item,
      status: live?.status ?? item.status,
      startedAt: live?.startedAt ?? item.startedAt,
      completedAt: live?.completedAt ?? item.completedAt,
    };
  });
  const summary = subagentGroupSummary(agents);
  const label = members.length === 1 ? "1 subagent" : `${members.length} subagents`;
  const statusSummary = summarizeSubagentStatuses(agents.map(({ status }) => status));
  const toggle = () => {
    const open = !expanded;
    if (open) expandedGroups.add(groupId);
    else expandedGroups.delete(groupId);
    setExpanded(open);
  };
  return (
    <WorkLogBlock continues={row.continuesWorkLog} layout="standalone">
      <div data-subagent-group>
        {/* pr-3.25 matches the panel border, padding, and row inset so the times line up. */}
        <button
          type="button"
          aria-label={label}
          aria-description={statusSummary}
          aria-expanded={expanded}
          onClick={toggle}
          className={cn(
            "flex w-full min-w-0 cursor-pointer items-center gap-2.5 py-2 pr-3.25 text-left transition-opacity hover:opacity-100",
            expanded || summary.active ? "text-foreground opacity-100" : "text-muted-foreground opacity-55",
          )}
        >
          <span className="flex shrink-0 items-center -space-x-1.5" aria-hidden>
            {agents.slice(0, 3).map(({ item, status }) => (
              <EnvironmentSubagentAvatar
                key={item.id}
                providerInstanceId={item.providerInstanceId}
                driver={item.driver}
                remote={item.remoteChild}
                status={agents.length === 1 ? status : undefined}
              />
            ))}
            {agents.length > 3 ? (
              <span className="relative inline-flex size-6 items-center justify-center rounded-full bg-muted text-3xs font-medium text-muted-foreground ring-2 ring-background">
                +{agents.length - 3}
              </span>
            ) : null}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-semibold">{label}</span>
            <span className={cn("block truncate text-3xs text-muted-foreground", summary.active ? "text-info" : summary.failed && "text-destructive")}>
              {statusSummary}
            </span>
          </span>
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            <SubagentElapsed agent={subagentGroupTiming(agents)} />
          </span>
          <ChevronDownIcon aria-hidden className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", expanded && "rotate-180")} />
        </button>
        {expanded ? (
          <div className="mt-1 mb-1 rounded-lg border border-border/60 bg-card/30 p-1">
            {members.map((item) => (
              <V2LifecycleRow key={item.id} item={item} onOpenThread={onOpenThread} />
            ))}
          </div>
        ) : null}
      </div>
    </WorkLogBlock>
  );
});
