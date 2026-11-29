// Compact one-line items: reasoning, command, tool, search, subagent, notice, checkpoint.

import type { ChatItem, ItemStatus } from "../../src/protocol.ts";
import { formatDuration, plural } from "../format.ts";
import { Icon, type IconName } from "../icons.tsx";
import { post, useExpanded } from "../vscode.ts";
import { Row } from "./Row.tsx";

/** The ChatItem variant for one kind. */
export type ItemOf<K extends ChatItem["kind"]> = Extract<ChatItem, { kind: K }>;

/** Status words for items that only carry a status and a duration. */
function StatusMeta({ status, durationMs }: { readonly status: ItemStatus; readonly durationMs?: number | null }) {
  switch (status) {
    case "running":
      return <span className="info">running</span>;
    case "failed":
      return <span className="error">failed</span>;
    case "done":
      return durationMs == null ? <span>done</span> : <span>{formatDuration(durationMs)}</span>;
    default: {
      const unreachable: never = status;
      return unreachable;
    }
  }
}

/** Collapsed "Thought for 8s"; expands to the reasoning text. */
export function ReasoningItem({ item }: { readonly item: ItemOf<"reasoning"> }) {
  const [open, toggle] = useExpanded(item.id);
  const label = item.streaming ? "Thinking" : item.seconds == null ? "Thought" : `Thought for ${item.seconds}s`;
  return (
    <div>
      <Row icon={<Icon name="brain" />} expanded={open} onClick={toggle} className="muted">
        {label}
      </Row>
      {open && item.text !== "" && <p className="reasoning-text">{item.text}</p>}
    </div>
  );
}

function CommandMeta({ item }: { readonly item: ItemOf<"command"> }) {
  const duration = item.durationMs == null ? null : formatDuration(item.durationMs);
  switch (item.status) {
    case "running":
      return <span className="info">running</span>;
    case "failed":
      return <span className="error">{item.exitCode == null ? "failed" : `exit ${item.exitCode}`}</span>;
    case "done":
      return <span>{[item.exitCode == null ? null : `exit ${item.exitCode}`, duration].filter(Boolean).join("  ") || "done"}</span>;
    default: {
      const unreachable: never = item.status;
      return unreachable;
    }
  }
}

/** Shell command; failed commands open their output by default. */
export function CommandItem({ item }: { readonly item: ItemOf<"command"> }) {
  const failed = item.status === "failed";
  const [open, toggle] = useExpanded(item.id, failed);
  const hasOutput = item.output != null && item.output !== "";
  return (
    <div>
      <Row
        icon={failed ? <Icon name="warning-circle" className="error" /> : <Icon name="terminal" />}
        meta={<CommandMeta item={item} />}
        {...(hasOutput ? { expanded: open, onClick: toggle } : {})}
      >
        <span className="mono">{item.command}</span>
      </Row>
      {hasOutput && open && <pre className="output">{item.output}</pre>}
    </div>
  );
}

export function ToolItem({ item }: { readonly item: ItemOf<"tool"> }) {
  return (
    <Row icon={<Icon name="wrench" />} meta={<StatusMeta status={item.status} durationMs={item.durationMs} />}>
      <span className="mono">{item.name}</span>
    </Row>
  );
}

export function SearchItem({ item }: { readonly item: ItemOf<"search"> }) {
  return (
    <Row
      icon={<Icon name={item.web ? "globe" : "magnifying-glass"} />}
      {...(item.results == null ? {} : { meta: plural(item.results, "result") })}
    >
      Searched <span className="muted">{item.query}</span>
    </Row>
  );
}

/** Child agent run; opens the child thread when the host knows it. */
export function SubagentItem({ item }: { readonly item: ItemOf<"subagent"> }) {
  const { childThreadId } = item;
  return (
    <Row
      icon={<Icon name="robot" />}
      meta={<StatusMeta status={item.status} />}
      {...(childThreadId == null ? {} : { onClick: () => post({ type: "openThread", threadId: childThreadId }) })}
    >
      {item.title}
    </Row>
  );
}

const NOTICE_ICONS: Record<ItemOf<"notice">["level"], IconName> = {
  info: "info",
  warning: "warning-circle",
  error: "warning-circle",
};

export function NoticeItem({ item }: { readonly item: ItemOf<"notice"> }) {
  return (
    <div className={`notice ${item.level}`}>
      <Icon name={NOTICE_ICONS[item.level]} />
      <span>{item.text}</span>
    </div>
  );
}

/** Divider marking a restorable checkpoint. */
export function CheckpointItem({ item }: { readonly item: ItemOf<"checkpoint"> }) {
  return (
    <div className="checkpoint">
      <span className="rule" />
      <span className="muted">Checkpoint {item.ordinal}</span>
      <span className="muted">{plural(item.files, "file")}</span>
      <button type="button" className="link" onClick={() => post({ type: "restore", checkpointItemId: item.id })}>
        Restore
      </button>
      <span className="rule" />
    </div>
  );
}
