// A one-line work log row (icon, label, trailing), from T3 web components/chat/WorkLog.tsx
// (WorkLogRow + WorkLogLine, outside a grouped list). Event rows use it for created threads,
// answered requests and worktree setup stages.
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/cn.ts";

export function WorkLogRow({
  icon,
  label,
  trailing,
  wrapLabel = false,
  ...rowProps
}: {
  readonly icon?: ReactNode;
  readonly label: ReactNode;
  readonly trailing?: ReactNode;
  readonly wrapLabel?: boolean;
} & Omit<ComponentProps<"div">, "className" | "style" | "children">) {
  return (
    <div {...rowProps} className="group/timeline-row relative w-full min-w-0 rounded-md px-0.5 py-0.5 text-left transition-colors">
      <div className={cn("flex min-h-6 min-w-0 gap-1.5 text-sm leading-relaxed select-none [&_*]:select-none", wrapLabel ? "items-start" : "items-center")}>
        <div className="flex min-w-0 flex-1 items-baseline gap-1.5">
          {icon ? (
            <span className="relative w-6 shrink-0 leading-0">
              <span className="inline-block size-6 overflow-hidden align-[calc(0.5cap_-_0.75rem)]">
                <span className="flex size-full items-center justify-center">{icon}</span>
              </span>
            </span>
          ) : null}
          <div className={cn("min-w-0 flex-1 text-secondary-label", !wrapLabel && "truncate [&_*]:whitespace-nowrap")}>{label}</div>
        </div>
        {trailing}
      </div>
    </div>
  );
}
