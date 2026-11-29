// Ports T3 web components/chat/V2LifecycleRow.tsx: the subagent card (avatar with status dot, title,
// progress or result, status, elapsed time, chevron), run interrupt, fork, created thread and
// handoff rows. Live subagent values come from the parent thread's projection.subagents.
import type {
  OrchestrationV2ModelSwitch,
  OrchestrationV2Notification,
  OrchestrationV2RemoteTaskChild,
  OrchestrationV2Subagent,
  OrchestrationV2TurnItem,
  ProviderInstanceId,
  ServerProvider,
} from "@t3tools/contracts";
import { ProviderDriverKind } from "@t3tools/contracts";
import {
  type HandoffEndpoints,
  type HandoffTimelineRun,
  resolveHandoffEndpoints,
  resolveModelSwitchChange,
} from "@t3tools/client-runtime/handoff";
import { resolveModelShortName } from "@t3tools/client-runtime/provider-clients";
import { formatSubagentDisplayTitle, subagentCardDetail } from "@t3tools/client-runtime/state/subagent-display";
import { formatModelSlugName } from "@t3tools/shared/model";
import * as DateTime from "effect/DateTime";
import type { ReactNode } from "react";
import {
  ArrowRightIcon,
  ArrowRightLeftIcon,
  BotIcon,
  ChevronRightIcon,
  CircleStopIcon,
  EraserIcon,
  GitForkIcon,
  MessageSquareIcon,
} from "lucide-react";
import { useT3 } from "../../t3/client.ts";
import { cn } from "../../lib/cn.ts";
import { AgentElapsed, type AgentTiming, agentElapsedText } from "./AgentElapsed.tsx";
import { T3_WORDMARK_PATH } from "./brandPaths.ts";
import { ProviderInstanceIcon, providerTextColor } from "./ProviderInstanceIcon.tsx";
import { deriveProviderInstanceEntries, hasInstanceBadge, shouldShowInstanceBadge, useServerProviders } from "./providers.ts";
import { subagentTooltipText } from "./SubagentTooltipContent.ts";
import { TimelineSystemDivider } from "./TimelineSystemDivider.tsx";
import { buttonClass, INLINE_BUTTON_CLASS } from "./ui.ts";
import { WorkLogRow } from "./WorkLogRow.tsx";

type ItemStatus = OrchestrationV2TurnItem["status"];
type OpenThread = (threadId: string) => void;

const EMPTY_RUNS: ReadonlyArray<HandoffTimelineRun> = [];

export function V2LifecycleRow(props: {
  readonly item: OrchestrationV2TurnItem;
  readonly resourceSummary?: boolean | undefined;
  readonly onOpenThread: OpenThread;
}) {
  const { item } = props;
  if (item.type === "run_interrupt_result") {
    return <TimelineSystemDivider label="Run interrupted" detail={item.message} icon={CircleStopIcon} wrapDetail />;
  }
  if (item.type === "handoff") {
    return <HandoffItemRow item={item} />;
  }
  if (item.type === "fork") {
    const relatedThreadId = item.source.type === "run" ? item.source.threadId : item.targetThreadId;
    return (
      <TimelineSystemDivider
        label={item.source.type === "run" ? "Forked from conversation" : "Conversation fork"}
        icon={GitForkIcon}
        actionLabel={item.source.type === "run" ? "Open source conversation" : "Open fork"}
        onAction={() => props.onOpenThread(relatedThreadId)}
      />
    );
  }
  if (item.type === "thread_created") {
    const openLabel = item.title != null ? `Open ${item.title}` : "Open created thread";
    if (props.resourceSummary) {
      return (
        <div data-v2-item-type={item.type} className="flex min-w-0 items-center gap-3 rounded-lg border border-border/60 p-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted/60">
            <MessageSquareIcon className="size-4 text-secondary-label" aria-hidden />
          </span>
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{item.title ?? "Created thread"}</span>
          <button type="button" aria-label={openLabel} className={buttonClass("xs", "outline")} onClick={() => props.onOpenThread(item.targetThreadId)}>
            Open chat
          </button>
        </div>
      );
    }
    return (
      <WorkLogRow
        data-v2-item-type={item.type}
        icon={
          <svg viewBox="15.5309 37 94.3941 56.96" className="size-4 text-icon-muted" aria-hidden>
            <path d={T3_WORDMARK_PATH} fill="currentColor" />
          </svg>
        }
        label={item.title ? `Created thread · ${item.title}` : "Created thread"}
        trailing={
          <button type="button" aria-label={openLabel} className={INLINE_BUTTON_CLASS} onClick={() => props.onOpenThread(item.targetThreadId)}>
            Open chat
          </button>
        }
      />
    );
  }
  if (item.type === "subagent") {
    return (
      <SubagentTimelineLink
        parentThreadId={item.threadId}
        subagentId={item.subagentId}
        providerInstanceId={item.providerInstanceId}
        origin={item.origin}
        status={item.status}
        driver={item.driver}
        title={formatSubagentDisplayTitle(item.title ?? "Subagent")}
        result={item.result}
        progress={item.progress}
        startedAt={item.startedAt}
        completedAt={item.completedAt}
        threadId={item.childThreadId}
        remote={item.remoteChild}
        onOpenThread={props.onOpenThread}
      />
    );
  }
  return null;
}

const STATUS_VISUALS: Record<ItemStatus, { readonly dotClass: string; readonly label: string }> = {
  pending: { dotClass: "bg-info", label: "Queued" },
  running: { dotClass: "bg-info", label: "Running" },
  waiting: { dotClass: "bg-info", label: "Waiting" },
  idle: { dotClass: "bg-muted-foreground/50", label: "Idle · resumable" },
  completed: { dotClass: "bg-success", label: "Completed" },
  failed: { dotClass: "bg-destructive", label: "Failed" },
  cancelled: { dotClass: "bg-muted-foreground/60", label: "Stopped" },
  interrupted: { dotClass: "bg-muted-foreground/60", label: "Stopped" },
};

const SETTLED_SUBAGENT_STATUSES = new Set<ItemStatus>(["completed", "failed", "cancelled", "interrupted"]);

function isoOrNull(value: DateTime.Utc | null | undefined): string | null {
  return value ? DateTime.formatIso(value) : null;
}

export function SubagentElapsed({ agent }: { agent: AgentTiming }) {
  return <AgentElapsed agent={agent} />;
}

/** A subagent of a thread as its live projection holds it, or null. */
function useLiveSubagent(parentThreadId: string, match: (agent: OrchestrationV2Subagent) => boolean): OrchestrationV2Subagent | null {
  return useT3((s) => s.threads.get(parentThreadId)?.projection?.subagents.find(match) ?? null);
}

/** The live subagents of a thread, for grouped cards. */
export function useLiveSubagents(parentThreadId: string): ReadonlyArray<OrchestrationV2Subagent> | undefined {
  return useT3((s) => s.threads.get(parentThreadId)?.projection?.subagents);
}

function SubagentAvatar({
  driver,
  displayName,
  iconUrl,
  accentColor,
  showBadge,
  anyInstanceBadge,
  status,
}: {
  driver?: ProviderDriverKind | undefined;
  displayName?: string | undefined;
  iconUrl?: string | undefined;
  accentColor?: string | undefined;
  showBadge: boolean;
  anyInstanceBadge: boolean;
  status?: ItemStatus | undefined;
}) {
  return (
    <span
      aria-hidden
      className="relative inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-border/70 bg-muted ring-2 ring-background"
    >
      {driver ? (
        <ProviderInstanceIcon
          driverKind={driver}
          displayName={displayName ?? driver}
          accentColor={accentColor}
          iconUrl={iconUrl}
          showBadge={showBadge}
          size="compact"
          className="z-auto"
          iconClassName="size-3.5"
        />
      ) : (
        <BotIcon className="size-3.5 text-muted-foreground" />
      )}
      {status ? (
        <span
          className={cn(
            "absolute -right-px size-2 rounded-full ring-2 ring-background",
            anyInstanceBadge ? "-top-px" : "-bottom-px",
            STATUS_VISUALS[status].dotClass,
          )}
        />
      ) : null}
    </span>
  );
}

/** The avatar of a subagent, with its provider instance resolved from the server's providers. */
export function EnvironmentSubagentAvatar({
  providerInstanceId,
  driver,
  remote,
  status,
}: {
  providerInstanceId: ProviderInstanceId;
  driver?: ProviderDriverKind | undefined;
  /** A task in a linked environment runs a provider instance there; its driver here is only a label. */
  remote?: OrchestrationV2RemoteTaskChild | undefined;
  status?: ItemStatus | undefined;
}) {
  const providers = useServerProviders();
  const entries = deriveProviderInstanceEntries(providers);
  const entry = entries.find((candidate) => candidate.instanceId === providerInstanceId);
  return (
    <SubagentAvatar
      driver={entry?.driverKind ?? (remote === undefined ? driver : undefined)}
      displayName={entry?.displayName}
      iconUrl={entry?.iconUrl}
      accentColor={entry?.accentColor}
      showBadge={entry !== undefined && shouldShowInstanceBadge(entry, entries)}
      anyInstanceBadge={hasInstanceBadge(entries)}
      status={status}
    />
  );
}

const NOTIFICATION_OUTCOME_STATUS: Record<OrchestrationV2Notification["outcome"], ItemStatus | null> = {
  completed: "completed",
  failed: "failed",
  cancelled: "cancelled",
  updated: null,
  unknown: null,
};

const NOTIFICATION_OUTCOME_LABEL: Record<OrchestrationV2Notification["outcome"], string> = {
  completed: "Finished",
  failed: "Failed",
  cancelled: "Stopped",
  updated: "Updated",
  unknown: "Finished",
};

/** Ports V2LifecycleRow.logic subagentResumedSince: active agents supersede an earlier outcome. */
function subagentResumedSince(agent: Pick<OrchestrationV2Subagent, "status" | "startedAt">, notifiedAt: string): boolean {
  if (agent.status === "pending" || agent.status === "running" || agent.status === "waiting") return true;
  if (agent.startedAt === null) return false;
  const notifiedAtMillis = Date.parse(notifiedAt);
  return !Number.isNaN(notifiedAtMillis) && DateTime.toEpochMillis(agent.startedAt) > notifiedAtMillis;
}

/** T3's formatShortTimestamp with the locale format, e.g. "5:12 PM". */
function formatShortTimestamp(isoDate: string): string {
  const date = new Date(isoDate);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/**
 * A subagent task's result notice as a subagent card ("Finished 5:12 PM"). The work log renders
 * notification entries with it, falling back to `fallback` when the task is unknown here.
 */
export function SubagentNotificationLink(props: {
  readonly parentThreadId: string;
  readonly childThreadId: string;
  readonly taskIds?: ReadonlyArray<string> | undefined;
  readonly outcome: OrchestrationV2Notification["outcome"];
  readonly createdAt: string;
  readonly onOpenThread: OpenThread;
  readonly fallback: ReactNode;
}) {
  // Follow-up tasks share a child conversation; this notice reports a particular task result.
  const agent = useLiveSubagent(props.parentThreadId, (candidate) =>
    props.taskIds === undefined ? candidate.childThreadId === props.childThreadId : props.taskIds.includes(candidate.id),
  );
  if (agent === null) return props.fallback;
  const resumed = NOTIFICATION_OUTCOME_STATUS[props.outcome] !== null && subagentResumedSince(agent, props.createdAt);
  return (
    <SubagentTimelineLink
      parentThreadId={props.parentThreadId}
      subagentId={agent.id}
      providerInstanceId={agent.providerInstanceId}
      origin={agent.origin}
      status={agent.status}
      driver={agent.driver}
      title={formatSubagentDisplayTitle(agent.title ?? "Subagent")}
      result={agent.result}
      progress={agent.progress}
      startedAt={agent.startedAt}
      completedAt={agent.completedAt}
      threadId={props.childThreadId}
      onOpenThread={props.onOpenThread}
      {...(resumed
        ? {}
        : {
            event: {
              status: NOTIFICATION_OUTCOME_STATUS[props.outcome],
              label: NOTIFICATION_OUTCOME_LABEL[props.outcome],
              timestamp: formatShortTimestamp(props.createdAt),
            },
          })}
    />
  );
}

function SubagentTimelineLink(props: {
  readonly parentThreadId: string;
  readonly subagentId: string;
  readonly providerInstanceId: ProviderInstanceId;
  readonly origin: OrchestrationV2Subagent["origin"];
  readonly driver: ProviderDriverKind;
  readonly title: string;
  readonly result: string | null;
  readonly progress: string | undefined;
  readonly status: ItemStatus;
  readonly startedAt: DateTime.Utc | null;
  readonly completedAt: DateTime.Utc | null;
  readonly threadId: string | null;
  /** The thread in a linked environment that runs this task, when it runs there. */
  readonly remote?: OrchestrationV2RemoteTaskChild | undefined;
  readonly onOpenThread: OpenThread;
  readonly event?: { readonly status: ItemStatus | null; readonly label: string; readonly timestamp: string };
}) {
  const agent = useLiveSubagent(props.parentThreadId, (candidate) => candidate.id === props.subagentId);
  const providers = useServerProviders();
  const remote = props.remote ?? agent?.remoteChild;
  const threadId = props.threadId;
  // A task in a linked environment opens only in T3 web, which can reach that environment.
  const open = threadId !== null ? () => props.onOpenThread(threadId) : null;
  const liveStatus = agent?.status ?? props.status;
  const status = props.event ? props.event.status : liveStatus;
  const statusLabel = props.event?.label ?? STATUS_VISUALS[liveStatus].label;
  const result = (agent?.result ?? props.result)?.trim();
  const progress = (agent?.progress ?? props.progress)?.trim();
  const settled = SETTLED_SUBAGENT_STATUSES.has(status ?? liveStatus);
  const detail = subagentCardDetail(settled ? result || progress : progress || result);
  const failed = status === "failed";
  const timing: AgentTiming = {
    status: liveStatus,
    startedAt: isoOrNull(agent?.startedAt ?? props.startedAt),
    completedAt: isoOrNull(agent?.completedAt ?? props.completedAt),
  };
  const parentThread = useT3((s) => s.shell.threads.get(props.parentThreadId));
  const childThread = useT3((s) => (threadId === null ? undefined : s.shell.threads.get(threadId)));
  const parentProject = useT3((s) => (parentThread ? s.shell.projects.get(parentThread.projectId) : undefined));
  const childProject = useT3((s) => (childThread ? s.shell.projects.get(childThread.projectId) : undefined));
  const tooltip = subagentTooltipText({
    title: formatSubagentDisplayTitle(childThread?.title ?? props.title),
    model: agent?.model ?? null,
    providerInstanceId: props.providerInstanceId,
    origin: props.origin,
    modelSelection: agent?.modelSelection,
    providers,
    elapsed: agentElapsedText(timing, Date.now()),
    status: liveStatus,
    result: agent?.result ?? props.result,
    progress: agent?.progress ?? props.progress,
    parentThread,
    childThread,
    parentProject,
    childProject,
  });
  const content = (
    <>
      <EnvironmentSubagentAvatar providerInstanceId={props.providerInstanceId} driver={props.driver} remote={remote} status={status ?? undefined} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 truncate text-xs font-medium text-foreground">{props.title}</span>
          {remote !== undefined ? <span className="shrink-0 text-xs text-muted-foreground">on {remote.label}</span> : null}
        </span>
        <span className={cn("block text-2xs leading-relaxed", failed ? "text-destructive" : "text-muted-foreground")}>
          {detail === null ? statusLabel : <span className="block truncate">{detail}</span>}
        </span>
      </span>
      {detail !== null && (props.event !== undefined || status !== "completed") ? (
        <span className={cn("shrink-0 text-xs", failed ? "text-destructive" : "text-muted-foreground")}>{statusLabel}</span>
      ) : null}
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
        {props.event ? props.event.timestamp : <SubagentElapsed agent={timing} />}
      </span>
      {open !== null ? (
        <ChevronRightIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground/60 transition-colors group-hover/subagent:text-foreground" />
      ) : null}
    </>
  );
  const className = "group/subagent flex w-full min-w-0 items-center gap-2.5 rounded-md px-2 py-1.5 text-left";
  return open === null ? (
    <div data-v2-item-type="subagent" aria-description={statusLabel} title={tooltip} className={className}>
      {content}
    </div>
  ) : (
    <button
      type="button"
      data-v2-item-type="subagent"
      aria-label={`Open ${props.title}`}
      aria-description={statusLabel}
      title={tooltip}
      onClick={open}
      className={cn(
        className,
        "cursor-pointer transition-colors hover:bg-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
      )}
    >
      {content}
    </button>
  );
}

function HandoffItemRow({ item }: { item: Extract<OrchestrationV2TurnItem, { type: "handoff" }> }) {
  const runs = useT3((s) => s.threads.get(item.threadId)?.projection?.runs) ?? EMPTY_RUNS;
  const providers = useServerProviders();
  return <HandoffRow endpoints={resolveHandoffEndpoints(item, runs)} providers={providers} failed={item.status === "failed"} />;
}

/** Marks where `/clear` or an automation started a new provider session in this thread. */
export function FreshSessionRow() {
  return <TimelineSystemDivider label="New session" icon={EraserIcon} />;
}

/** The display name of a model, like T3's getTriggerDisplayModelName without its trait suffixes. */
function modelDisplayName(provider: ServerProvider | undefined, slug: string): string {
  const model = provider?.models.find((candidate) => candidate.slug === slug);
  return model ? (resolveModelShortName(model, provider?.driver) ?? model.name) : formatModelSlugName(slug);
}

/** A same-harness model or effort change. Shows only what changed. */
export function ModelSwitchRow(props: { readonly modelSwitch: OrchestrationV2ModelSwitch }) {
  const providers = useServerProviders();
  const change = resolveModelSwitchChange(props.modelSwitch, providers);
  if (change === null) return null;
  const describe = (selection: OrchestrationV2ModelSwitch["from"], effort: string | undefined) => {
    const provider = providers.find((candidate) => candidate.instanceId === selection.instanceId);
    return [change.modelChanged ? modelDisplayName(provider, selection.model) : null, effort].filter(Boolean).join(" ");
  };
  const { from, to } = props.modelSwitch;
  return <TimelineSystemDivider label={`${describe(from, change.effort?.from)} → ${describe(to, change.effort?.to)}`} />;
}

export function HandoffRow(props: {
  readonly endpoints: HandoffEndpoints;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly pending?: boolean;
  readonly failed?: boolean;
}) {
  const { from, to } = props.endpoints;
  return (
    <TimelineSystemDivider
      label={props.pending ? "Context handoff pending" : "Context handoff"}
      icon={ArrowRightLeftIcon}
      showDetailSeparator={false}
      tone={props.failed ? "danger" : "neutral"}
      detail={
        <span className="inline-flex min-w-0 flex-wrap items-center justify-center gap-1.5">
          {from.map((endpoint, index) => (
            <span key={`${endpoint.instanceId}:${endpoint.model ?? ""}`} className="inline-flex min-w-0 items-center">
              <HandoffEndpoint providers={props.providers} instanceId={endpoint.instanceId} model={endpoint.model} />
              {index < from.length - 1 ? (
                <span aria-hidden="true" className="ml-0.5">
                  ,
                </span>
              ) : null}
            </span>
          ))}
          {from.length > 0 ? <ArrowRightIcon aria-hidden="true" className="size-3 shrink-0" /> : null}
          <HandoffEndpoint providers={props.providers} instanceId={to.instanceId} model={to.model} />
        </span>
      }
    />
  );
}

function HandoffEndpoint(props: {
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly instanceId: ProviderInstanceId;
  readonly model?: string | undefined;
}) {
  const entries = deriveProviderInstanceEntries(props.providers);
  const entry = entries.find((candidate) => candidate.instanceId === props.instanceId);
  const showBadge = entry !== undefined && shouldShowInstanceBadge(entry, entries);
  const model = props.model?.trim();
  const label = model ? modelDisplayName(entry?.snapshot, model) : (entry?.displayName ?? props.instanceId);
  // Instance ids of default instances are their driver kind ("codex", "claudeAgent").
  const driverKind = entry?.driverKind ?? ProviderDriverKind.make(props.instanceId);
  const labelColor = providerTextColor(driverKind);
  return (
    <span title={`${entry?.displayName ?? props.instanceId} · ${label}`} className="inline-flex min-w-0 items-center gap-1.5 rounded-sm">
      <ProviderInstanceIcon
        driverKind={driverKind}
        displayName={entry?.displayName ?? props.instanceId}
        accentColor={entry?.accentColor}
        iconUrl={entry?.iconUrl}
        showBadge={showBadge}
        size="compact"
        iconClassName={cn(showBadge && "opacity-60")}
        indicatorBackground="var(--background)"
      />
      <span className={cn("truncate font-medium", labelColor.className)} style={labelColor.style}>
        {label}
      </span>
    </span>
  );
}
