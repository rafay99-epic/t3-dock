// One open thread: applies orchestration.subscribeThread items with T3's own reducer
// (vendor/client/threadStream.ts) and builds the webview's ThreadView from the result.
import * as DateTime from "effect/DateTime";
import type { OrchestrationV2ThreadStreamItem } from "../../vendor/contracts/orchestrationV2.ts";
import { applyThreadStreamItem, initialThreadStreamState, type ThreadStreamState } from "../../vendor/client/threadStream.ts";
import type { ThreadView } from "../protocol.ts";
import { toChatItems, type TurnItem } from "./chatModel.ts";
import { runStateOf, type ProjectShell, type ThreadShell } from "./shell.ts";

export type ThreadItem = OrchestrationV2ThreadStreamItem;

const RUNTIME_MODE_LABELS: Readonly<Record<string, string>> = {
  "full-access": "Full access",
  auto: "Auto",
  "auto-accept-edits": "Accept edits",
  "approval-required": "Ask first",
};

export class ThreadState {
  private stream: ThreadStreamState = initialThreadStreamState;
  readonly threadId: string;

  constructor(threadId: string) {
    this.threadId = threadId;
  }

  apply(item: ThreadItem): void {
    this.stream = applyThreadStreamItem(this.stream, item);
  }

  /** Where "Load earlier turns" continues, or null once the whole thread is loaded. */
  get historyCursor(): string | null {
    return this.stream.historyCursor;
  }

  /** Applies another vendored reducer step (e.g. applyThreadHistoryPage). */
  mutate(f: (s: ThreadStreamState) => ThreadStreamState): void {
    this.stream = f(this.stream);
  }

  get loaded(): boolean {
    return this.stream.projection !== null;
  }

  get projection() {
    return this.stream.projection;
  }

  /** The timeline as rendered: visible items in order, minus forward-compatible unknown types. */
  turnItems(): TurnItem[] {
    return (this.stream.projection?.visibleTurnItems ?? []).map((p) => p.item).filter((i): i is TurnItem => "type" in i);
  }

  findItem(itemId: string): TurnItem | undefined {
    return this.turnItems().find((i) => i.id === itemId);
  }

  view(shell: ThreadShell, project: ProjectShell | undefined): ThreadView {
    const projection = this.stream.projection;
    return {
      threadId: this.threadId,
      title: shell.title,
      project: project?.title ?? "",
      branch: shell.branch,
      state: runStateOf(shell),
      runStartedAt: shell.activeRunId && shell.activityRunStartedAt ? DateTime.toEpochMillis(shell.activityRunStartedAt) : null,
      model: shell.modelSelection.model,
      runtimeMode: RUNTIME_MODE_LABELS[shell.runtimeMode] ?? shell.runtimeMode,
      items: toChatItems(this.turnItems(), projection?.runtimeRequests ?? []),
      hasMoreHistory: this.stream.historyCursor !== null,
    };
  }
}
