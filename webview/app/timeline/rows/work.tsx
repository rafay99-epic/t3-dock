// Work log rows. Ported from T3 web: WorkLog.tsx, TimelineWorkGroupRows.tsx, TimelineWorkEntryRow.tsx.
import type { ReactNode } from "react";
import type { WorkLogEntry } from "~/session-logic";
import { RowStub } from "./stub.tsx";
import type { RowOf } from "./types.ts";

export function WorkLogBlock({ children }: { continues: boolean | undefined; layout: "standalone" | "group-header" | "group-content"; children: ReactNode }) {
  return <div>{children}</div>;
}
export function WorkGroupSection({ groupedEntries }: { groupedEntries: WorkLogEntry[]; isExpandedToolGroup: boolean; displayLabel: string | undefined }) {
  return <RowStub kind="work" text={`${groupedEntries.length} entries`} />;
}
export function LiveWorkEntryRow({ row }: { row: RowOf<"work-live"> }) {
  return <RowStub kind="work-live" text={row.entry.label} />;
}
export function WorkGroupToggleRow({ row }: { row: RowOf<"work-toggle"> }) {
  return <RowStub kind="work-toggle" text={row.summary} />;
}
export function ThinkingRow({ row }: { row: RowOf<"thinking"> }) {
  return <RowStub kind="thinking" text={row.label ?? "Thinking"} />;
}
export function WorkingRow({ row }: { row: RowOf<"working"> }) {
  return <RowStub kind="working" text={row.createdAt ?? ""} />;
}
export function TurnFoldRow({ row }: { row: RowOf<"turn-fold"> }) {
  return <RowStub kind="turn-fold" text={row.label} />;
}
export function AttemptFoldRow({ row }: { row: RowOf<"attempt-fold"> }) {
  return <RowStub kind="attempt-fold" text={row.label} />;
}
