import type { MessagesTimelineRow } from "~/components/chat/MessagesTimeline.logic";

/** The row variant of one kind, e.g. RowOf<"work-toggle">. */
export type RowOf<K extends MessagesTimelineRow["kind"]> = Extract<MessagesTimelineRow, { kind: K }>;
