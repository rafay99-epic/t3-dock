// Ports T3 web components/chat/TimelineSystemDivider.tsx: a centered label between two rules, used
// for run interrupts, forks, handoffs, new sessions and model switches. The tooltip is a title.
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/cn.ts";

export function TimelineSystemDivider(props: {
  readonly label: string;
  readonly detail?: ReactNode | null;
  readonly tone?: "neutral" | "danger";
  readonly icon?: LucideIcon;
  readonly showDetailSeparator?: boolean;
  readonly wrapDetail?: boolean;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
}) {
  const Icon = props.icon;
  const content = (
    <>
      <span className={cn("inline-flex items-baseline gap-1.5 align-baseline font-medium", props.wrapDetail && "shrink-0 whitespace-nowrap")}>
        {Icon ? <Icon className="size-3 shrink-0 self-center" /> : null}
        {props.label}
      </span>
      {props.detail ? (
        <span
          className={cn(
            "min-w-0 opacity-70",
            props.wrapDetail ? "ml-1.5 wrap-anywhere" : "inline-flex items-center",
            typeof props.detail === "string" && (props.wrapDetail ? "whitespace-pre-wrap" : "max-w-80 truncate"),
          )}
        >
          {props.showDetailSeparator === false ? null : "· "}
          {props.detail}
        </span>
      ) : null}
    </>
  );

  return (
    <div className={cn("flex min-w-0 items-center gap-2 py-2 text-2xs text-muted-foreground", props.tone === "danger" && "text-destructive")}>
      <span aria-hidden="true" className="h-px flex-1 bg-border/70" />
      {props.onAction ? (
        <button
          type="button"
          aria-label={props.actionLabel}
          title={props.actionLabel}
          onClick={props.onAction}
          className={cn(
            "min-w-0 cursor-pointer rounded-full border border-border/70 bg-background px-2.5 py-1 transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
            props.wrapDetail ? "text-center" : "flex items-center gap-1.5",
          )}
        >
          {content}
        </button>
      ) : (
        <span className={cn("min-w-0 rounded-full px-2 py-1", props.wrapDetail ? "text-center" : "flex flex-wrap items-center justify-center gap-1.5")}>
          {content}
        </span>
      )}
      <span aria-hidden="true" className="h-px flex-1 bg-border/70" />
    </div>
  );
}
