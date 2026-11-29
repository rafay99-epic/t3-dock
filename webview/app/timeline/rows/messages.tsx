// Message rows. Ported from T3 web: TimelineUserMessageRow.tsx, TimelineAssistantRows.tsx; the ports
// live in ../messages.
import { AssistantMessage, AssistantMeta, SentMessage } from "../messages/AssistantMessage.tsx";
import { UserMessageRow as UserMessage } from "../messages/UserMessage.tsx";
import type { RowOf } from "./types.ts";

export function UserMessageRow({ row }: { row: RowOf<"message"> }) {
  return <UserMessage row={row} />;
}
export function AssistantMessageRow({ row }: { row: RowOf<"message"> }) {
  return <AssistantMessage row={row} />;
}
export function AssistantMetaRow({ row }: { row: RowOf<"assistant-meta"> }) {
  return <AssistantMeta row={row} />;
}
export function SentMessageRow({ row }: { row: RowOf<"sent-message"> }) {
  return <SentMessage row={row} />;
}
