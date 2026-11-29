// Expanded detail of one work entry. Ported from T3 web: components/chat/V2ItemInspector.tsx, with
// CommandOutputPanel.tsx and ShellCommandBlock.tsx. Differences: no Shiki highlighting (plain text),
// ANSI styles are stripped rather than colored, and the file path opens the file in the editor
// (T3's "Open diff" needs its diff panel).
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type {
  OrchestrationV2CommandOutputFrame,
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts";
import {
  isJsonToolText,
  toolCallLines,
  turnItemDetailRevision,
  turnItemNeedsDetailFetch,
  turnItemOutputText,
} from "@t3tools/client-runtime/work-log/item-detail";
import { withVisibleControlCharacters } from "@t3tools/client-runtime/work-log/command-label";
import { formatWorkspaceRelativePath } from "~/filePathDisplay";
import { ExternalLinkIcon } from "lucide-react";
import { cn } from "../../lib/cn.ts";
import { t3 } from "../../t3/client.ts";
import { useTimeline } from "../context.tsx";

const monoClassName =
  "font-mono text-(length:--font-size-code,var(--text-2xs)) leading-relaxed whitespace-pre-wrap break-words select-text";

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

function StructuredValue({ value }: { readonly value: unknown }) {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  if (!text) return null;
  return <pre className={cn("max-h-80 overflow-auto text-muted-foreground", monoClassName)}>{text}</pre>;
}

type TurnItemDetail =
  | { readonly status: "pending" }
  | { readonly status: "done"; readonly item: OrchestrationV2TurnItem | null }
  | { readonly status: "error"; readonly error: string };

// Fetched items by thread, item and revision, like T3's turnItem query cache.
const turnItemCache = new Map<string, Promise<OrchestrationV2TurnItem | null>>();

/** orchestration.getTurnItem for output the wire withheld; `null` target skips the fetch. */
function useTurnItemDetail(projectedItem: OrchestrationV2ProjectedTurnItem, enabled: boolean): TurnItemDetail | null {
  const threadId = projectedItem.sourceThreadId;
  const itemId = projectedItem.sourceItemId;
  const revision = turnItemDetailRevision(projectedItem.item);
  const key = `${threadId}\n${itemId}\n${revision}`;
  const [detail, setDetail] = useState<{ key: string; value: TurnItemDetail } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let request = turnItemCache.get(key);
    if (!request) {
      request = t3.call((rpc) => rpc["orchestration.getTurnItem"]({ threadId, itemId, revision })).then((result) => result.item);
      request.catch(() => turnItemCache.delete(key));
      turnItemCache.set(key, request);
    }
    request.then(
      (item) => !cancelled && setDetail({ key, value: { status: "done", item } }),
      (error: unknown) => !cancelled && setDetail({ key, value: { status: "error", error: errorMessage(error) } }),
    );
    return () => {
      cancelled = true;
    };
  }, [enabled, key, threadId, itemId, revision]);
  if (!enabled) return null;
  return detail?.key === key ? detail.value : { status: "pending" };
}

interface ToolOutputState {
  readonly output: string | null;
  readonly pending: boolean;
  readonly error: string | null;
  readonly empty: boolean;
}

function useFetchedTurnItem(projectedItem: OrchestrationV2ProjectedTurnItem, skip = false) {
  const wireItem = projectedItem.item;
  const fetches = !skip && turnItemNeedsDetailFetch(wireItem);
  const detail = useTurnItemDetail(projectedItem, fetches);
  const fetchedItem = detail?.status === "done" ? detail.item : null;
  const item = fetchedItem?.type === wireItem.type ? fetchedItem : wireItem;
  const output: ToolOutputState = {
    output: turnItemOutputText(item),
    pending: item === wireItem && detail?.status === "pending",
    error:
      item !== wireItem
        ? null
        : detail?.status === "done" && detail.item === null
          ? "Output is no longer available."
          : detail?.status === "error"
            ? detail.error
            : null,
    empty: fetches && item !== wireItem,
  };
  return { item, output };
}

function ToolOutput(props: ToolOutputState) {
  return props.output ? (
    <StructuredValue value={props.output} />
  ) : props.pending ? (
    <div className="text-muted-foreground italic">Loading output…</div>
  ) : props.error ? (
    <div className="text-destructive">Couldn&apos;t load output: {props.error}</div>
  ) : props.empty ? (
    <div className="text-muted-foreground italic">No output.</div>
  ) : null;
}

/** Output of a read or skill entry, fetched when the wire withheld it. */
export function FetchedToolOutput({ projectedItem }: { readonly projectedItem: OrchestrationV2ProjectedTurnItem }) {
  const { output } = useFetchedTurnItem(projectedItem);
  return (
    <div className={cn("mt-1.5 space-y-1.5", monoClassName)}>
      <ToolOutput {...output} />
    </div>
  );
}

// ShellCommandBlock.tsx without the grammar: PlainWords is T3's pre-highlight fallback.
const WORD_CLASS_NAME = "[overflow-wrap:anywhere]";

function ShellCommandBlock({ command }: { command: string }) {
  const code = withVisibleControlCharacters(command.trim());
  if (!code) return null;
  return (
    <div className="text-foreground/85">
      {code.split(/(\s+)/u).map((part, index) =>
        index % 2 === 1 || part === "" ? (
          part
        ) : (
          // Words of a fixed string: the offset plus the word is a stable identity.
          <span key={`${index}:${part}`} className={WORD_CLASS_NAME}>
            {part}
          </span>
        ),
      )}
    </div>
  );
}

function ToolCallBody(
  props: ToolOutputState & {
    readonly command?: string;
    readonly args?: unknown;
    readonly exitCode?: number | undefined;
    /** Replaces fetched output. */
    readonly outputSlot?: ReactNode;
  },
) {
  const call = toolCallLines({ command: props.command, args: props.args });
  return (
    <div className={cn("space-y-1.5", monoClassName)}>
      {call.command ? <ShellCommandBlock command={call.command} /> : null}
      {call.args ? (
        <div className="text-foreground/85">
          {call.args.map(([key, value]) => (
            <div key={key}>
              <span className="text-muted-foreground">{key} </span>
              {key === "html" || key === "code" || isJsonToolText(value) ? <StructuredValue value={value} /> : value}
            </div>
          ))}
        </div>
      ) : null}
      {call.argsText ? <StructuredValue value={call.argsText} /> : null}
      {props.outputSlot ?? <ToolOutput {...props} />}
      {props.exitCode !== undefined && props.exitCode !== 0 ? <div className="text-destructive">exit {props.exitCode}</div> : null}
    </div>
  );
}

// Terminal text without cursor and style escapes: CSI, OSC and two-byte ESC sequences.
const ANSI_PATTERN = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g;

function plainTerminalText(text: string): string {
  return text
    .replace(ANSI_PATTERN, "")
    .split("\n")
    .map((line) => {
      const trimmed = line.endsWith("\r") ? line.slice(0, -1) : line;
      return trimmed.slice(trimmed.lastIndexOf("\r") + 1);
    })
    .join("\n");
}

interface CommandOutputView {
  readonly text: string;
  readonly truncated: boolean;
  readonly running: boolean;
}

const FOLLOW_SLACK_PX = 8;

/**
 * Output of one expanded command row: streams while the command runs, then shows its final output
 * (orchestration.subscribeCommandOutput). It subscribes only while mounted. If the server refuses
 * the stream, it falls back to the item's fetched output.
 */
function CommandOutputPanel(props: { readonly projectedItem: OrchestrationV2ProjectedTurnItem }) {
  const threadId = props.projectedItem.sourceThreadId;
  const itemId = props.projectedItem.sourceItemId;
  const [data, setData] = useState<CommandOutputView | null>(null);
  const [streamFailed, setStreamFailed] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);

  useEffect(() => {
    setData(null);
    setStreamFailed(false);
    return t3.subscribe(
      (rpc) => rpc["orchestration.subscribeCommandOutput"]({ threadId, itemId }),
      (frame: OrchestrationV2CommandOutputFrame) =>
        setData((previous) => ({
          text: frame.kind === "replace" || previous === null ? frame.text : previous.text + frame.text,
          truncated: frame.truncated,
          running: frame.running,
        })),
      () => setStreamFailed(true),
    );
  }, [threadId, itemId]);

  // Pins the output scroller to the bottom after each commit while the reader follows.
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (element && followRef.current) element.scrollTop = element.scrollHeight;
  });

  if (streamFailed && data === null) return <FallbackCommandOutput projectedItem={props.projectedItem} />;
  const text = data ? plainTerminalText(data.text) : "";
  if (text.length === 0) {
    if (data === null) return <div className="text-muted-foreground italic">Loading output…</div>;
    return data.running ? null : <div className="text-muted-foreground italic">No output.</div>;
  }
  return (
    <div
      ref={scrollRef}
      onScroll={(event) => {
        const element = event.currentTarget;
        followRef.current = element.scrollHeight - element.scrollTop - element.clientHeight <= FOLLOW_SLACK_PX;
      }}
      className="max-h-80 overflow-auto text-muted-foreground"
    >
      {data?.truncated ? <div className="italic">Earlier output not shown</div> : null}
      {text}
    </div>
  );
}

function FallbackCommandOutput({ projectedItem }: { readonly projectedItem: OrchestrationV2ProjectedTurnItem }) {
  const { output } = useFetchedTurnItem(projectedItem);
  return <ToolOutput {...output} />;
}

export function V2ItemInspector({
  projectedItem,
  workspaceRoot,
}: {
  readonly projectedItem: OrchestrationV2ProjectedTurnItem;
  readonly workspaceRoot: string | undefined;
}) {
  const { onOpenFile } = useTimeline();
  // Command rows stream their output, including the final output, from the server.
  const streamsOutput = projectedItem.item.type === "command_execution";
  const { item, output: outputState } = useFetchedTurnItem(projectedItem, streamsOutput);
  return (
    <div className="space-y-2 text-xs" data-v2-item-inspector={item.type}>
      {item.type === "reasoning" && item.text ? (
        <div className="rounded-md border border-border/45 bg-muted/15 p-2 italic text-muted-foreground">
          <div className="whitespace-pre-wrap break-words">{item.text}</div>
        </div>
      ) : null}

      {item.type === "command_execution" ? (
        <ToolCallBody
          command={item.input}
          exitCode={item.exitCode}
          {...outputState}
          outputSlot={<CommandOutputPanel projectedItem={projectedItem} />}
        />
      ) : null}

      {item.type === "file_change" ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="cursor-pointer rounded-sm font-mono text-muted-foreground hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
              onClick={() => onOpenFile(item.fileName)}
            >
              {formatWorkspaceRelativePath(item.fileName, workspaceRoot)}
            </button>
            {item.additions !== undefined || item.deletions !== undefined ? (
              <span>
                <span className="text-diff-addition">+{diffCountFormat.format(item.additions ?? 0)}</span>{" "}
                <span className="text-diff-deletion">-{diffCountFormat.format(item.deletions ?? 0)}</span>
              </span>
            ) : null}
          </div>
          {item.status === "failed" && item.diffStr?.trim() ? <StructuredValue value={item.diffStr} /> : null}
          {item.changes !== undefined && item.changes.length > 0 ? (
            <ul className="space-y-1 font-mono text-muted-foreground">
              {item.changes.map((change) => (
                <li key={JSON.stringify([change.operation, change.oldPath, change.path])}>
                  {change.operation} {change.oldPath ? `${change.oldPath} → ` : ""}
                  {formatWorkspaceRelativePath(change.path, workspaceRoot)}
                  {change.fileType || change.mimeType ? ` (${[change.fileType, change.mimeType].filter(Boolean).join(", ")})` : ""}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {item.type === "file_search" && item.pattern?.trim() ? <div className={cn("text-foreground/85", monoClassName)}>{item.pattern}</div> : null}

      {item.type === "web_search" && item.patterns?.length ? (
        <div className={cn("text-foreground/85", monoClassName)}>{item.patterns.join("\n")}</div>
      ) : null}

      {item.type === "file_search" && item.results?.length ? (
        <ul className="space-y-1">
          {item.results.map((result) => (
            <li key={JSON.stringify(result)}>
              <span className="font-mono text-foreground/80">
                {formatWorkspaceRelativePath(result.fileName, workspaceRoot)}
                {result.line === undefined ? "" : `:${result.line}`}
                {result.column === undefined ? "" : `:${result.column}`}
              </span>
              {result.preview ? <p className="mt-0.5 whitespace-pre-wrap text-muted-foreground">{result.preview}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}

      {item.type === "web_search" && item.results?.length ? (
        <ul className="space-y-1.5">
          {item.results.map((result) => {
            const safeHref = externalWebHref(result.url);
            return (
              <li key={JSON.stringify(result)}>
                {safeHref ? (
                  <a
                    href={safeHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-foreground hover:underline"
                  >
                    {result.title ?? result.url}
                    <ExternalLinkIcon className="size-3" />
                  </a>
                ) : (
                  <p className="font-medium text-foreground">{result.title ?? result.url ?? "Search result"}</p>
                )}
                {result.snippet ? <p className="text-muted-foreground">{result.snippet}</p> : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {item.type === "dynamic_tool" ? <ToolCallBody args={item.input} {...outputState} /> : null}

      {item.type === "approval_request" ? <StructuredValue value={item.prompt} /> : null}
      {item.type === "user_input_request" ? (
        <StructuredValue
          value={item.questions
            .map((question) => [question.question, ...question.options.map((option) => `• ${option.label}`)].join("\n"))
            .join("\n\n")}
        />
      ) : null}
      {item.type === "notification" ? <StructuredValue value={item.detail} /> : null}
      {item.type === "system_notice" ? <StructuredValue value={item.message} /> : null}
      {item.type === "error" ? <StructuredValue value={item.failure.message} /> : null}
      {item.type === "todo_list" ? (
        <StructuredValue
          value={item.steps
            .map((step) => `${step.status === "completed" ? "✓" : step.status === "running" ? "◉" : "○"} ${step.text}`)
            .join("\n")}
        />
      ) : null}
    </div>
  );
}

const diffCountFormat = new Intl.NumberFormat();

// externalLinkContextMenu.ts resolveExternalWebLinkHref: http(s) links only.
function externalWebHref(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}
