// Event and card rows, the per-kind components T3 web's TimelineRowContent calls: V2EventTimelineRow,
// ContextCompactionTimelineRow and WorktreeSetupTimelineRow (MessagesTimeline.tsx),
// ProposedPlanTimelineRow, HtmlRenderTimelineRow and McpAppTimelineRow (TimelineAssistantRows.tsx),
// ViewedImagesTimelineRow (TimelineWorkEntryRow.tsx). The cards themselves are in ../events.
import { useEffect, useState } from "react";
import { ThreadId, type AssetResource } from "@t3tools/contracts";
import { resolveViewedImageAsset } from "@t3tools/client-runtime/work-log/presentation";
import { ArrowRightIcon, CircleAlertIcon, Minimize2Icon } from "lucide-react";
import { cn } from "../../lib/cn.ts";
import { t3, useT3 } from "../../t3/client.ts";
import { useTimeline } from "../context.tsx";
import { ProposedPlanCard } from "../events/ProposedPlanCard.tsx";
import { V2EventTimelineRow } from "../events/TimelineV2EventRow.tsx";
import { WorktreeSetupCard } from "../events/WorktreeSetupCard.tsx";
import type { RowOf } from "./types.ts";

export function EventRow({ row }: { row: RowOf<"event"> }) {
  return <V2EventTimelineRow row={row} />;
}

// T3 overlays a shimmer on an active compaction; this tab keeps the label static.
export function ContextCompactionRow({ row }: { row: RowOf<"context-compaction"> }) {
  const label =
    row.title && row.compacted
      ? row.tokenCounts
        ? `${row.title} ${row.tokenCounts.before} → ${row.tokenCounts.after} tokens`
        : row.title
      : row.label;
  return (
    <div
      role="separator"
      aria-label={row.failure ? `${label}: ${row.failure}` : label}
      className={cn(
        "mx-auto flex w-full max-w-(--chat-content-max-width) items-center gap-3 py-1 text-xs",
        row.failed ? "text-destructive" : "text-muted-foreground",
      )}
    >
      <span className={cn("h-px flex-1", row.failed ? "bg-destructive/30" : "bg-border/70")} />
      <span className="relative min-w-0 overflow-hidden">
        <span className="flex min-w-0 items-center gap-1.5">
          {row.failed ? <CircleAlertIcon aria-hidden="true" className="size-3 shrink-0" /> : <Minimize2Icon aria-hidden="true" className="size-3" />}
          {row.tokenCounts ? (
            <>
              {row.title ?? "Context compacted"} {row.tokenCounts.before}
              <ArrowRightIcon aria-hidden="true" className="size-3" />
              {row.tokenCounts.after} tokens
            </>
          ) : (
            label
          )}
          {row.failure ? <span className="min-w-0 truncate opacity-80">&middot; {row.failure}</span> : null}
        </span>
      </span>
      <span className={cn("h-px flex-1", row.failed ? "bg-destructive/30" : "bg-border/70")} />
    </div>
  );
}

export function ProposedPlanRow({ row }: { row: RowOf<"proposed-plan"> }) {
  return (
    <div className="min-w-0 px-1 py-0.5">
      <ProposedPlanCard planMarkdown={row.proposedPlan.planMarkdown} />
    </div>
  );
}

/** A signed URL for a viewed image (assets.createUrl, read-only), or null until it resolves or if it fails. */
function useViewedImageUrl(path: string, threadId: string, workspaceRoot: string | undefined): string | null {
  const baseUrl = useT3((s) => s.baseUrl);
  const key = `${threadId}\n${workspaceRoot ?? ""}\n${path}`;
  const [resolved, setResolved] = useState<{ readonly key: string; readonly url: string } | null>(null);
  useEffect(() => {
    const resource: AssetResource | undefined = resolveViewedImageAsset(path, { threadId: ThreadId.make(threadId), workspaceRoot })?.resource;
    if (resource === undefined) return;
    let live = true;
    t3.call((rpc) => rpc["assets.createUrl"]({ resource })).then(
      (result) => {
        if (live) setResolved({ key, url: new URL(result.relativeUrl, baseUrl).href });
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [key, path, threadId, workspaceRoot, baseUrl]);
  return resolved !== null && resolved.key === key ? resolved.url : null;
}

function ViewedImage({ path, threadId, workspaceRoot }: { path: string; threadId: string; workspaceRoot: string | undefined }) {
  const { onImageExpand } = useTimeline();
  const image = resolveViewedImageAsset(path, { threadId: ThreadId.make(threadId), workspaceRoot });
  const src = useViewedImageUrl(path, threadId, workspaceRoot);
  if (image === null) return null;
  // ChatMarkdownAssetImage at maxHeightRem={10}: a placeholder while the URL is minted.
  return src === null ? (
    <span role="status" aria-label="Loading image" className="inline-block!" />
  ) : (
    <button type="button" aria-label={`View ${image.alt}`} className="cursor-zoom-in" onClick={() => onImageExpand([{ src: src + image.srcFragment, name: image.alt }], 0)}>
      <img
        src={src + image.srcFragment}
        alt={image.alt}
        decoding="async"
        loading="lazy"
        draggable={false}
        className="h-auto w-auto max-h-[30rem] max-w-[min(100%,30rem)] object-contain"
        style={{ maxHeight: "10rem" }}
      />
    </button>
  );
}

export function ViewedImagesRow({ row }: { row: RowOf<"viewed-images"> }) {
  const { threadId, workspaceRoot } = useTimeline();
  return (
    <div className="flex flex-wrap items-start gap-2 px-0.5" data-image-gallery>
      {row.paths.map((path) => (
        <ViewedImage key={path} path={path} threadId={threadId} workspaceRoot={workspaceRoot} />
      ))}
    </div>
  );
}

export function WorktreeSetupRow({ row }: { row: RowOf<"worktree-setup"> }) {
  return <WorktreeSetupCard snapshot={row.snapshot} embedded={row.embedded} />;
}

// T3 hosts HTML renders and MCP apps in sandboxed iframes on its own origin; this tab shows
// McpAppFrame's closed-app chrome with the title instead.
function ExternalFrameCard({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-muted-foreground text-xs">
      <span className="min-w-0 truncate">{label}</span>
      <span className="shrink-0">Open in T3 web</span>
    </div>
  );
}

export function HtmlRenderRow({ row }: { row: RowOf<"html-render"> }) {
  return (
    <div className="min-w-0 px-1">
      <ExternalFrameCard label={row.htmlRender.title} />
    </div>
  );
}

export function McpAppRow({ row }: { row: RowOf<"mcp-app"> }) {
  return (
    <div className="min-w-0 px-1">
      <ExternalFrameCard label={`${row.mcpApp.server} app`} />
    </div>
  );
}
