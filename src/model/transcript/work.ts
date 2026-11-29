// Work items (commands, edits, reads, searches, tool calls, and the thinking between them) -> work entries,
// plus the one-line summary a work group shows ("Ran 4 commands, edited 2 files"). Our own wording.
import type { OrchestrationV2TurnItem } from "@t3tools/contracts";
import type { ItemStatus, WorkEntryView } from "../../panel/protocol.ts";
import { basename, firstLine, outputTail, plural, span } from "./text.ts";

export type Item = OrchestrationV2TurnItem;
export type ItemOf<T extends Item["type"]> = Extract<Item, { type: T }>;

/** Turn item types that fold into a work group. */
const WORK_TYPES: ReadonlySet<Item["type"]> = new Set(["command_execution", "file_change", "file_search", "web_search", "dynamic_tool", "reasoning"]);

/**
 * Tool calls another row already shows: the question card, the secret card, the agent card. A
 * delegate_task call is hidden only when its run shows the subagent (see `transcript.ts`).
 */
const SHOWN_ELSEWHERE: ReadonlySet<string> = new Set(["AskUserQuestion", "mcp__t3-code__request_secret", "ExitPlanMode", "TodoWrite"]);
export const DELEGATE_TOOL = "mcp__t3-code__delegate_task";
/** A tool that shows the user a message: rendered as assistant text, not as work. */
export const SEND_TO_USER_TOOL = "mcp__t3-code__send_to_user";

export const isWorkItem = (item: Item): boolean => WORK_TYPES.has(item.type);
export const isShownElsewhere = (item: Item): boolean => item.type === "dynamic_tool" && item.toolName !== null && SHOWN_ELSEWHERE.has(item.toolName);

/**
 * An item's status for display. `live` is false once its run has ended: an item still marked running
 * then (a lost completion event) shows as done, not as a spinner forever.
 */
export function itemStatus(item: Item, live: boolean): ItemStatus {
  switch (item.status) {
    case "failed":
      return "failed";
    case "pending":
    case "running":
    case "waiting":
      return live ? "running" : "done";
    default:
      return "done";
  }
}

const READ_TOOLS = new Set(["Read", "read", "read_file", "view", "NotebookRead"]);
const SEARCH_TOOLS = new Set(["Grep", "Glob", "LS", "grep", "glob", "search", "find", "list_files"]);
const WEB_TOOLS = new Set(["WebSearch", "WebFetch", "web_search", "web_fetch"]);

/** A string field of a tool's input object, if it has one. */
function inputField(input: unknown, ...keys: string[]): string | null {
  if (typeof input !== "object" || input === null) return null;
  for (const key of keys) {
    const value: unknown = Reflect.get(input, key);
    if (typeof value === "string" && value.trim()) return value;
  }
  return null;
}

/** "mcp__figma__use_figma" -> "figma: use_figma"; other names as they are. */
export function toolLabel(name: string | null): string {
  if (!name) return "Tool";
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
  return mcp ? `${mcp[1]}: ${mcp[2]}` : name;
}

/** Short one-line view of a tool's input, for tools T3 gave no title. */
function inputSummary(input: unknown): string | null {
  if (input === null || input === undefined) return null;
  if (typeof input === "string") return firstLine(input, 160) || null;
  const text = JSON.stringify(input);
  if (!text || text === "{}") return null;
  return text.length > 160 ? `${text.slice(0, 159)}…` : text;
}

/** Longest failure message a tool entry carries (the row clamps it to two lines). */
const TOOL_ERROR_CHARS = 300;

/** A failed tool's error text: its output as a string, or the output's error/message field. Null when T3 withheld it. */
function toolError(output: unknown): string | null {
  const text = typeof output === "string" ? output : inputField(output, "error", "message");
  const flat = text?.replace(/\s+/g, " ").trim();
  if (!flat) return null;
  return flat.length > TOOL_ERROR_CHARS ? `${flat.slice(0, TOOL_ERROR_CHARS - 1)}…` : flat;
}

/** The work entry for one work item. */
export function workEntry(item: Item, live: boolean): WorkEntryView | null {
  const status = itemStatus(item, live);
  switch (item.type) {
    case "command_execution": {
      const failed = status === "failed" || item.outputIndicatesFailure === true || (item.exitCode !== undefined && item.exitCode !== 0);
      const title = item.title && item.title !== item.input ? item.title : null;
      return {
        kind: "command",
        id: item.id,
        command: item.input,
        status: failed && status !== "running" ? "failed" : status,
        exitCode: item.exitCode ?? null,
        durationMs: span(item.startedAt, item.completedAt),
        outputTail: outputTail(item.output),
        ...(title ? { title } : {}),
        ...(item.outputOmitted ? { outputOmitted: true } : {}),
      };
    }
    case "file_change":
      return { kind: "edit", id: item.id, path: item.fileName, additions: item.additions ?? 0, deletions: item.deletions ?? 0, status };
    case "file_search":
      return { kind: "search", id: item.id, query: item.pattern ?? item.title ?? "files", web: false, status };
    case "web_search":
      return { kind: "search", id: item.id, query: item.patterns?.join(", ") || item.title || "the web", web: true, status };
    case "reasoning":
      return { kind: "thought", id: item.id, text: item.text, durationMs: span(item.startedAt, item.completedAt), status };
    case "dynamic_tool": {
      const name = item.toolName ?? "";
      if (item.viewedImagePath) return { kind: "read", id: item.id, paths: [item.viewedImagePath], status };
      if (READ_TOOLS.has(name)) {
        const path = inputField(item.input, "file_path", "path", "notebook_path");
        if (path) return { kind: "read", id: item.id, paths: [path], status };
      }
      if (SEARCH_TOOLS.has(name)) {
        const query = inputField(item.input, "pattern", "query", "path");
        return { kind: "search", id: item.id, query: query ?? name, web: false, status };
      }
      if (WEB_TOOLS.has(name)) {
        const query = inputField(item.input, "query", "url");
        return { kind: "search", id: item.id, query: query ?? name, web: true, status };
      }
      const title = item.title ?? toolLabel(item.toolName);
      const server = /^mcp__(.+?)__/.exec(name)?.[1];
      const named = item.title && server ? `${server}: ${item.title}` : title;
      const error = status === "failed" ? toolError(item.output) : null;
      return { kind: "tool", id: item.id, title: named, detail: item.title ? null : inputSummary(item.input), status, ...(error ? { error } : {}) };
    }
    default:
      return null;
  }
}

/** Status of a group: running while anything runs, failed if anything failed, else done. */
export function groupStatus(entries: readonly WorkEntryView[]): ItemStatus {
  if (entries.some((e) => e.status === "running")) return "running";
  return entries.some((e) => e.status === "failed" && e.kind !== "thought") ? "failed" : "done";
}

/** Longest command or tool title a running group's line names; longer ones are generalized (the entry shows them). */
const LIVE_LABEL_CHARS = 24;

/** What a running entry is doing right now, in plain words. `commands`: how many commands are running. */
function liveLabel(entry: WorkEntryView, commands: number): string {
  switch (entry.kind) {
    case "command": {
      const label = entry.title ?? firstLine(entry.command, 80);
      if (commands === 1 && label.length <= LIVE_LABEL_CHARS) return `Running ${label}`;
      return commands === 1 ? "Running a command" : `Running ${commands} commands`;
    }
    case "edit":
      return `Editing ${basename(entry.path)}`;
    case "read":
      return `Reading ${entry.paths.map(basename).join(", ")}`;
    case "search":
      return entry.web ? `Searching the web for ${entry.query}` : `Searching for ${firstLine(entry.query, 60)}`;
    case "tool":
      return entry.title.length <= LIVE_LABEL_CHARS ? `Running ${entry.title}` : "Running a tool";
    case "thought":
      return "Thinking";
  }
}

/**
 * The group's one line. Live: what the running entry does ("Running pnpm test", or "Running 2 commands"
 * so the line never repeats a long command). Finished: counts,
 * "Ran 4 commands, edited 2 files, read 3 files", with failures called out.
 */
export function workSummary(entries: readonly WorkEntryView[]): string {
  const running = entries.findLast((e) => e.status === "running" && e.kind !== "thought") ?? entries.findLast((e) => e.status === "running");
  if (running) return liveLabel(running, entries.filter((e) => e.kind === "command" && e.status === "running").length);
  let commands = 0;
  let searches = 0;
  let web = 0;
  let tools = 0;
  let failed = 0;
  const edited = new Set<string>();
  const read = new Set<string>();
  for (const entry of entries) {
    if (entry.status === "failed" && entry.kind !== "thought") failed++;
    switch (entry.kind) {
      case "command":
        commands++;
        break;
      case "edit":
        edited.add(entry.path);
        break;
      case "read":
        for (const path of entry.paths) read.add(path);
        break;
      case "search":
        if (entry.web) web++;
        else searches++;
        break;
      case "tool":
        tools++;
        break;
      case "thought":
        break;
    }
  }
  const parts: string[] = [];
  if (commands) parts.push(`ran ${plural(commands, "command")}`);
  if (edited.size) parts.push(`edited ${plural(edited.size, "file")}`);
  if (read.size) parts.push(`read ${plural(read.size, "file")}`);
  if (searches) parts.push(searches === 1 ? "searched the code" : `searched the code ${searches} times`);
  if (web) parts.push(web === 1 ? "searched the web" : `searched the web ${web} times`);
  if (tools) parts.push(`used ${plural(tools, "tool")}`);
  if (parts.length === 0) parts.push("thought it over");
  const line = parts.join(", ");
  const sentence = line.charAt(0).toUpperCase() + line.slice(1);
  return failed ? `${sentence} (${failed} failed)` : sentence;
}
