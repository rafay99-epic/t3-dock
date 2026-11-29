// Message rows. Ported from T3 web: TimelineUserMessageRow.tsx, TimelineAssistantRows.tsx.
import { RowStub } from "./stub.tsx";
import type { RowOf } from "./types.ts";

export function UserMessageRow({ row }: { row: RowOf<"message"> }) {
  return <RowStub kind="user" text={row.message.text.slice(0, 120)} />;
}
export function AssistantMessageRow({ row }: { row: RowOf<"message"> }) {
  return <RowStub kind="assistant" text={row.message.text.slice(0, 120)} />;
}
export function AssistantMetaRow({ row }: { row: RowOf<"assistant-meta"> }) {
  return <RowStub kind="assistant-meta" text={row.id} />;
}
export function SentMessageRow({ row }: { row: RowOf<"sent-message"> }) {
  return <RowStub kind="sent-message" text={row.text} />;
}
