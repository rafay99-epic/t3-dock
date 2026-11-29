// Ports T3 web components/chat/LinkRequestCard.tsx, read-only: an answered request is a work log
// line; a pending one shows T3's card, answered in T3 web (it opens a pairing dialog there).
import type { AuthMcpClientAccess, OrchestrationV2ProjectedTurnItem, OrchestrationV2TurnItem } from "@t3tools/contracts";
import { CheckIcon, LinkIcon, MinusIcon, XIcon } from "lucide-react";
import { WorkLogRow } from "./WorkLogRow.tsx";

type LinkRequestItem = Extract<OrchestrationV2TurnItem, { type: "link_request" }>;

// T3's accessConfig labels (auth/ConnectAgentSurface.tsx, chat/runtimeModeConfig.ts).
const ACCESS_LABELS: Record<AuthMcpClientAccess, string> = {
  "read-only": "Read only",
  "approval-required": "Supervised",
  "auto-accept-edits": "Auto-accept edits",
  auto: "Auto",
  "full-access": "Full access",
};

function linkDestination(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

function answeredDisplay(item: LinkRequestItem, visibility: OrchestrationV2ProjectedTurnItem["visibility"]) {
  switch (item.linkStatus) {
    case "pending":
      return visibility === "local" ? null : { icon: LinkIcon, label: "Waiting for an answer in the original thread" };
    case "linked": {
      const target = item.linkedLabel ?? (item.url === undefined ? undefined : linkDestination(item.url));
      const access = item.linkedAccess === undefined ? undefined : ACCESS_LABELS[item.linkedAccess];
      const what = target === undefined ? "Linked a machine" : `Linked ${target}`;
      return { icon: CheckIcon, label: access === undefined ? what : `${what} · ${access}` };
    }
    case "declined":
      return { icon: MinusIcon, label: "Declined" };
    case "failed":
      return {
        icon: XIcon,
        label: item.failure === undefined ? "Could not link: the other environment refused" : `Could not link: ${item.failure}`,
      };
    case "cancelled":
      return { icon: MinusIcon, label: "Request ended" };
  }
}

export function LinkRequestCard({ item, visibility }: { item: LinkRequestItem; visibility: OrchestrationV2ProjectedTurnItem["visibility"] }) {
  const display = answeredDisplay(item, visibility);
  if (display !== null) {
    const Icon = display.icon;
    return <WorkLogRow data-v2-item-type={item.type} icon={<Icon className="size-3.5 text-icon-muted" aria-hidden />} label={display.label} />;
  }
  const target = item.label ?? (item.url === undefined ? undefined : linkDestination(item.url));
  return (
    <div data-v2-item-type={item.type} className="flex min-w-0 flex-col gap-3 rounded-xl border border-border/60 bg-card p-4">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-sm font-medium text-foreground">
          {item.url === undefined || target === undefined ? "Link a machine to this environment" : `Link ${target} to this environment`}
        </p>
        {item.reason.trim() ? <p className="text-sm text-muted-foreground">{item.reason}</p> : null}
      </div>
      <p className="text-xs text-muted-foreground">Answer in T3 web</p>
    </div>
  );
}
