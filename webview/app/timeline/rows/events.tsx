// Event and card rows. Ported from T3 web: TimelineV2EventRow.tsx, V2LifecycleRow.tsx, ProposedPlanCard.tsx.
import { RowStub } from "./stub.tsx";
import type { RowOf } from "./types.ts";

export function EventRow({ row }: { row: RowOf<"event"> }) {
  return <RowStub kind={`event:${row.projectedItem.item.type}`} text={row.subagents ? `${row.subagents.length} subagents` : ""} />;
}
export function ContextCompactionRow({ row }: { row: RowOf<"context-compaction"> }) {
  return <RowStub kind="context-compaction" text={row.label} />;
}
export function ProposedPlanRow({ row }: { row: RowOf<"proposed-plan"> }) {
  return <RowStub kind="proposed-plan" text={row.id} />;
}
export function ViewedImagesRow({ row }: { row: RowOf<"viewed-images"> }) {
  return <RowStub kind="viewed-images" text={row.paths.join(", ")} />;
}
export function WorktreeSetupRow({ row }: { row: RowOf<"worktree-setup"> }) {
  return <RowStub kind="worktree-setup" text={row.id} />;
}
export function HtmlRenderRow({ row }: { row: RowOf<"html-render"> }) {
  return <RowStub kind="html-render" text={row.id} />;
}
export function McpAppRow({ row }: { row: RowOf<"mcp-app"> }) {
  return <RowStub kind="mcp-app" text={row.id} />;
}
