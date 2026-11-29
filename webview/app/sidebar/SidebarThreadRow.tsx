// Thread rows. Ports T3's SidebarThreadRow "folder" and "slim" variants and SidebarSearchResultRow
// (apps/web/src/components/sidebar/SidebarThreadRow.tsx). Left out: hover settle/snooze actions,
// rename, drag, the details tooltip, PR/terminal badges and jump hints.
import { memo, type KeyboardEvent, type ReactNode } from "react";
import {
  AlarmClockIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotDashedIcon,
  MessageCircleQuestionIcon,
  ShieldQuestionIcon,
  UserRoundIcon,
} from "lucide-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { textDirection } from "@t3tools/shared/textDirection";
import type { ProjectShell } from "../../../src/state/shell.ts";
import { cn } from "../lib/cn.ts";
import {
  compactTimeLabel,
  hasUnseenCompletion,
  isWokeUnseen,
  resolveSettledThreadTimestamp,
  resolveSidebarRowStatus,
  resolveThreadActivityTimestamp,
  shouldRecedeSidebarThread,
  snoozeWakeLabel,
} from "./logic.ts";
import { ProjectFavicon } from "./ProjectFavicon.tsx";
import { useNowMinute } from "./useNowMinute.ts";

const TOP_STATUS_ICONS = {
  working: CircleDashedIcon,
  waiting: CircleDotDashedIcon,
  input: MessageCircleQuestionIcon,
  request: UserRoundIcon,
  approval: ShieldQuestionIcon,
  failed: CircleAlertIcon,
  done: CircleCheckIcon,
  woke: AlarmClockIcon,
} as const;

interface TopStatus {
  readonly label: string;
  readonly icon: keyof typeof TOP_STATUS_ICONS;
  readonly className: string;
}

/** The status a row shows, most urgent first (SidebarThreadRow's topStatus). */
function resolveTopStatus(thread: EnvironmentThreadShell, isWoke: boolean, isUnread: boolean): TopStatus | null {
  switch (resolveSidebarRowStatus(thread)) {
    case "preparing":
      return { label: "Setting up", icon: "working", className: "text-info-foreground" };
    case "working":
      return { label: thread.goal?.status === "active" ? "Goal" : "Working", icon: "working", className: "text-info-foreground" };
    case "waiting":
      return { label: "Waiting", icon: "waiting", className: "text-muted-foreground" };
    case "approval":
      return { label: "Approval", icon: "approval", className: "text-warning-foreground" };
    case "input":
      return { label: "Input", icon: "input", className: "text-indigo-600 dark:text-indigo-300" };
    case "request":
      return { label: "Request", icon: "request", className: "text-guest-foreground" };
    case "limited":
      return { label: "Limited", icon: "failed", className: "text-warning-foreground" };
    case "failed":
      return { label: "Failed", icon: "failed", className: "text-error-foreground" };
    case "ready":
      if (isWoke) return { label: "Woke", icon: "woke", className: "text-warning-foreground" };
      return isUnread ? { label: "Done", icon: "done", className: "text-success-foreground" } : null;
  }
}

function TopStatusIcon(props: { icon: keyof typeof TOP_STATUS_ICONS; className: string }) {
  const Icon = TOP_STATUS_ICONS[props.icon];
  return <Icon aria-hidden className={cn("shrink-0", props.className)} />;
}

/** Each row subscribes to the minute tick itself, so only its label re-renders. */
function RelativeTimeLabel(props: { timestamp: string | null }) {
  const nowMs = useNowMinute();
  return props.timestamp === null ? null : compactTimeLabel(props.timestamp, nowMs);
}

/** What a row's action would do; it only picks the timestamp here, since the actions aren't ported. */
export type SidebarRowShelf = "active" | "snoozed" | "settled";

export const SidebarThreadRow = memo(function SidebarThreadRow(props: {
  thread: EnvironmentThreadShell;
  // "folder" sits in a project folder; "slim" is a shelf row with the project's icon.
  variant: "folder" | "slim";
  shelf: SidebarRowShelf;
  project: ProjectShell | null;
  isActive: boolean;
  onSelect: (threadId: string) => void;
}) {
  const { thread, variant, shelf, isActive } = props;
  const nowMs = useNowMinute();
  const inFolder = variant === "folder";
  const isUnread = hasUnseenCompletion(thread);
  const isWoke = isWokeUnseen(thread, nowMs);
  const status = resolveSidebarRowStatus(thread);
  const shouldRecede = shouldRecedeSidebarThread({ status, isUnread, isWoke, isActive });
  const topStatus = resolveTopStatus(thread, isWoke, isUnread);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    props.onSelect(thread.id);
  };

  const rowSurfaceClassName = cn(
    "group/sidebar-row relative w-full cursor-pointer overflow-hidden rounded-md text-left outline-none select-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
    shelf === "settled" && !isActive && "[&:not(:hover):not(:focus-within)_*:not(.live-activity-focus_*)]:text-secondary-label",
    isActive
      ? "bg-sidebar-row-active text-sidebar-foreground light:ring-1 light:ring-inset light:ring-sidebar-border/70"
      : shouldRecede
        ? "text-sidebar-muted-foreground/75 hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
        : "bg-transparent text-sidebar-foreground hover:bg-sidebar-row-hover",
    shouldRecede &&
      (status === "preparing" || status === "working") &&
      "opacity-70 transition-opacity hover:opacity-100 focus-within:opacity-100 motion-reduce:transition-none",
  );

  const title = (
    <span
      className={cn(
        "min-w-0 flex-1 text-start text-sm transition-opacity motion-reduce:transition-none",
        shouldRecede ? "font-normal" : "font-medium",
        inFolder
          ? cn(
              "truncate",
              shouldRecede
                ? "text-foreground/75 group-hover/sidebar-row:text-foreground group-focus-visible/sidebar-row:text-foreground"
                : status === "failed" && !isUnread && !isWoke
                  ? "text-foreground/95"
                  : "text-foreground",
            )
          : cn(
              "truncate group-focus-within/sidebar-row:text-foreground group-hover/sidebar-row:text-foreground",
              shouldRecede
                ? "text-secondary-label"
                : isActive || isWoke || status === "input" || status === "request"
                  ? "text-foreground"
                  : isUnread
                    ? "text-muted-foreground"
                    : "text-secondary-label/70",
            ),
      )}
      dir={textDirection(thread.title)}
    >
      {thread.title}
    </span>
  );

  let trailing: ReactNode;
  if (isWoke && (!inFolder || topStatus?.icon === "woke")) {
    trailing = (
      <span className="inline-flex items-center gap-1 rounded-sm text-xs font-medium text-warning-foreground">
        <AlarmClockIcon aria-hidden className="size-3" />
        <span role="status">Woke</span>
      </span>
    );
  } else if (inFolder && topStatus) {
    // Folder rows have no status line, so the status takes the time slot.
    trailing = (
      <span className={cn("inline-flex items-center gap-1 text-xs font-medium", topStatus.className)}>
        <TopStatusIcon icon={topStatus.icon} className="size-3" />
        {topStatus.label}
      </span>
    );
  } else if (shelf === "snoozed" && thread.snoozedUntil != null) {
    trailing = (
      <span className="inline-flex items-center gap-1 text-xs text-info-foreground tabular-nums">
        <AlarmClockIcon aria-hidden className="size-3" />
        {snoozeWakeLabel(thread.snoozedUntil, nowMs)}
      </span>
    );
  } else {
    trailing = (
      <span className="text-xs">
        <RelativeTimeLabel timestamp={shelf === "settled" ? resolveSettledThreadTimestamp(thread) : resolveThreadActivityTimestamp(thread)} />
      </span>
    );
  }

  return (
    <li data-thread-item={thread.id} className="list-none [content-visibility:auto] [contain-intrinsic-size:auto_--spacing(9)]">
      <div
        role="button"
        tabIndex={0}
        data-sidebar-row={thread.id}
        aria-label={[thread.title, topStatus?.label, props.project?.title].filter(Boolean).join(", ")}
        aria-current={isActive ? "page" : undefined}
        data-testid={inFolder ? "sidebar-row-folder" : "sidebar-row-slim"}
        className={cn(
          rowSurfaceClassName,
          "flex h-9 items-center gap-2.5 px-2.5",
          // Lines titles up with the folder name, past its chevron and icon.
          inFolder && "ps-9",
        )}
        onClick={() => props.onSelect(thread.id)}
        onKeyDown={onKeyDown}
      >
        {inFolder ? null : (
          <span
            className={cn(
              "flex shrink-0 items-center transition-opacity",
              (!isActive || shelf === "settled") &&
                "opacity-40 grayscale group-focus-within/sidebar-row:opacity-100 group-focus-within/sidebar-row:grayscale-0 group-hover/sidebar-row:opacity-100 group-hover/sidebar-row:grayscale-0",
            )}
          >
            {props.project ? <ProjectFavicon project={props.project} className="size-4" /> : null}
          </span>
        )}
        {title}
        <span className="relative ml-auto flex h-6 min-w-8 shrink-0 items-center justify-end">
          <span className="inline-flex justify-end tabular-nums text-secondary-label">{trailing}</span>
        </span>
      </div>
    </li>
  );
});

/** A search hit (SidebarSearchResultRow): project icon, title and age, highlighted by keyboard or pointer. */
export const SidebarSearchResultRow = memo(function SidebarSearchResultRow(props: {
  thread: EnvironmentThreadShell;
  project: ProjectShell | null;
  isSettled: boolean;
  isHighlighted: boolean;
  isRouteActive: boolean;
  resultId: string;
  onHighlight: () => void;
  onSelect: () => void;
}) {
  const { thread } = props;
  return (
    <li ref={props.isHighlighted ? (node) => node?.scrollIntoView({ block: "nearest" }) : undefined} role="presentation" className="list-none">
      <button
        id={props.resultId}
        type="button"
        role="option"
        tabIndex={-1}
        aria-selected={props.isHighlighted}
        aria-current={props.isRouteActive ? "page" : undefined}
        aria-label={[thread.title, props.project?.title].filter(Boolean).join(", ")}
        onMouseMove={props.onHighlight}
        // Focus stays in the search box, as for Enter.
        onPointerDown={(event) => event.preventDefault()}
        onClick={props.onSelect}
        className={cn(
          "group/sidebar-row group/v2-row flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1 text-left text-sm outline-none",
          props.isHighlighted || props.isRouteActive
            ? "bg-sidebar-row-active text-sidebar-foreground"
            : "text-sidebar-muted-foreground/75 hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
        )}
      >
        {props.project ? (
          <ProjectFavicon
            project={props.project}
            className={cn(
              "size-4 shrink-0 transition-opacity",
              props.isSettled &&
                !props.isRouteActive &&
                !props.isHighlighted &&
                "opacity-40 grayscale group-hover/sidebar-row:opacity-100 group-hover/sidebar-row:grayscale-0",
            )}
          />
        ) : null}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-2.5">
            <span
              className={cn(
                "min-w-0 flex-1 truncate",
                props.isSettled ? "font-normal" : "font-medium",
                props.isSettled && !props.isHighlighted && !props.isRouteActive ? "text-secondary-label/70 group-hover/sidebar-row:text-foreground" : "text-foreground",
              )}
            >
              {thread.title}
            </span>
            <span className="w-8 shrink-0 text-right text-xs text-muted-foreground/55 tabular-nums">
              <RelativeTimeLabel timestamp={resolveThreadActivityTimestamp(thread)} />
            </span>
          </span>
        </span>
      </button>
    </li>
  );
});
