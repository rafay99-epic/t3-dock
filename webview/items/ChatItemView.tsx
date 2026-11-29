// Picks the component for one transcript item.

import type { ChatItem } from "../../src/protocol.ts";
import { AssistantItem, FilesItem, PlanItem, TodoItem, UserItem } from "./blocks.tsx";
import { ApprovalItem, InputItem } from "./requests.tsx";
import { CheckpointItem, CommandItem, NoticeItem, ReasoningItem, SearchItem, SubagentItem, ToolItem } from "./rows.tsx";

export function ChatItemView({ item }: { readonly item: ChatItem }) {
  switch (item.kind) {
    case "user":
      return <UserItem item={item} />;
    case "assistant":
      return <AssistantItem item={item} />;
    case "reasoning":
      return <ReasoningItem item={item} />;
    case "command":
      return <CommandItem item={item} />;
    case "files":
      return <FilesItem item={item} />;
    case "tool":
      return <ToolItem item={item} />;
    case "search":
      return <SearchItem item={item} />;
    case "todo":
      return <TodoItem item={item} />;
    case "plan":
      return <PlanItem item={item} />;
    case "approval":
      return <ApprovalItem item={item} />;
    case "input":
      return <InputItem item={item} />;
    case "subagent":
      return <SubagentItem item={item} />;
    case "notice":
      return <NoticeItem item={item} />;
    case "checkpoint":
      return <CheckpointItem item={item} />;
    default: {
      const unreachable: never = item;
      return unreachable;
    }
  }
}
