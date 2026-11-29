// A shelf header ("Snoozed", "Settled") with a muted count and a chevron. Ports T3's
// SidebarSectionHeader (components/sidebar/SidebarListMarkers.tsx) over CollapsibleSectionHeader
// (components/ui/collapsible-section-header.tsx), muted tone, without drag targets.
import { ChevronDownIcon } from "lucide-react";
import { cn } from "../lib/cn.ts";

export function SidebarSectionHeader(props: {
  shelf: "snoozed" | "settled";
  label: string;
  count: number;
  className?: string | undefined;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <li data-testid={`sidebar-${props.shelf}-header`} className={cn("relative mx-0.5 h-8 list-none", props.className)}>
      <button
        type="button"
        data-sidebar-row={`shelf:${props.shelf}`}
        data-testid={`sidebar-${props.shelf}-shelf-toggle`}
        aria-expanded={props.expanded}
        onClick={props.onToggle}
        className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left text-xs font-medium text-sidebar-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
      >
        <span className="min-w-0 truncate">{props.label}</span>
        {/* A header with a trailing count drops its rule so it doesn't read as a leader. */}
        <span aria-hidden className="invisible h-px min-w-2 flex-1 bg-sidebar-border/50" />
        <span className="font-normal tabular-nums">{props.count}</span>
        <ChevronDownIcon aria-hidden className={cn("size-3 shrink-0 transition-transform", !props.expanded && "-rotate-90")} />
      </button>
    </li>
  );
}
