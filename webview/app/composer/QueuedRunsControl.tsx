// Ports T3 web's chat/QueuedRunsControl.tsx (dashed queued-message bubbles with Send now and
// Remove) and the queue derivation from client-runtime state/threadWorkflows.ts. T3's in-composer
// editing of a queued message and the provider-capability checks on Send now are left out.
import { useState } from "react";
import { CommandId, ThreadId, type OrchestrationV2ThreadProjection, type RunId } from "@t3tools/contracts";
import { isAttachmentOnlyBootstrapPrompt } from "@t3tools/shared/composerContextReferences";
import { ArrowUpIcon, ChevronDownIcon, XIcon } from "lucide-react";
import { cn } from "../lib/cn.ts";
import { t3 } from "../t3/client.ts";
import { Button } from "./ui.tsx";

const QUEUE_VISIBLE_ROWS = 3;
const ACTIVE_RUN_STATUSES = new Set(["preparing", "starting", "running", "waiting"]);

function deriveQueue(projection: OrchestrationV2ThreadProjection) {
  const activeRun = projection.runs.findLast((run) => ACTIVE_RUN_STATUSES.has(run.status)) ?? null;
  const automatic = new Set(projection.messages.filter((m) => m.delegatedCompletion !== undefined || m.notification !== undefined).map((m) => m.id));
  const queued = projection.runs
    .filter((run) => run.status === "queued" && !automatic.has(run.userMessageId))
    .toSorted((a, b) => (a.queuePosition ?? a.ordinal) - (b.queuePosition ?? b.ordinal) || a.ordinal - b.ordinal)
    .map((run) => {
      const message = projection.messages.find((m) => m.id === run.userMessageId);
      return { run, text: message?.context?.guest?.text ?? message?.text ?? "Queued message" };
    });
  return {
    activeRun,
    queued,
    canSendNow: activeRun === null,
    canPromote: activeRun !== null && activeRun.status !== "waiting",
  };
}

export function QueuedRunsControl({ threadId, projection }: { threadId: string; projection: OrchestrationV2ThreadProjection }) {
  const [showAll, setShowAll] = useState(false);
  const [busyRunId, setBusyRunId] = useState<RunId | null>(null);
  const { activeRun, queued, canSendNow, canPromote } = deriveQueue(projection);
  if (queued.length === 0) return null;

  const dispatch = async (runId: RunId, command: "send" | "remove") => {
    setBusyRunId(runId);
    const base = { commandId: CommandId.make(crypto.randomUUID()), threadId: ThreadId.make(threadId) };
    try {
      await t3.call((rpc) =>
        rpc["orchestration.dispatchCommand"](
          command === "remove"
            ? { ...base, type: "queued-run.cancel", runId }
            : canSendNow || activeRun === null
              ? { ...base, type: "queued-run.start", runId }
              : { ...base, type: "queued-message.promote-to-steer", queuedRunId: runId, targetRunId: activeRun.id },
        ),
      );
    } finally {
      setBusyRunId(null);
    }
  };

  const collapsible = queued.length > QUEUE_VISIBLE_ROWS;
  const visible = collapsible && !showAll ? queued.slice(0, QUEUE_VISIBLE_ROWS - 1) : queued;

  return (
    <section
      aria-label={`${queued.length} queued ${queued.length === 1 ? "message" : "messages"}`}
      data-thread-queue="true"
      className="relative mx-auto flex w-full max-w-(--chat-content-max-width) flex-col gap-2 pb-4"
    >
      <ol className="flex flex-col items-end gap-3">
        {visible.map(({ run, text }, position) => {
          const preview = isAttachmentOnlyBootstrapPrompt(text) ? "" : text.trim();
          return (
            <li key={run.id} aria-label={`Queued message ${position + 1} of ${queued.length}, not sent`} className="group/queued flex w-full flex-col items-end gap-1">
              {/* Dashed and unfilled: a turn that has not been sent yet. */}
              <div className="flex min-w-0 max-w-[80%] flex-col rounded-2xl border border-muted-foreground/40 border-dashed px-3 py-2 text-muted-foreground text-sm">
                {preview ? <p className="whitespace-pre-wrap wrap-anywhere">{preview}</p> : null}
              </div>
              <div className="flex items-center gap-0.5 pe-1 text-muted-foreground text-xs">
                {canSendNow || canPromote ? (
                  <Button
                    size="xs"
                    variant="ghost-muted"
                    disabled={busyRunId !== null}
                    title={canSendNow ? "Start a turn with this message" : "Send into the current turn"}
                    onClick={() => void dispatch(run.id, "send")}
                  >
                    <ArrowUpIcon />
                    Send now
                  </Button>
                ) : null}
                <Button size="icon-xs" variant="ghost-muted" aria-label="Remove queued message" title="Remove from queue" disabled={busyRunId !== null} onClick={() => void dispatch(run.id, "remove")}>
                  <XIcon />
                </Button>
              </div>
            </li>
          );
        })}
      </ol>
      {collapsible ? (
        <div className="self-end pe-1 text-xs">
          <button
            type="button"
            aria-expanded={showAll}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => setShowAll((value) => !value)}
            className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          >
            {showAll ? "Show fewer" : `Show all ${queued.length} queued`}
            <ChevronDownIcon aria-hidden className={cn("size-3.5", showAll && "rotate-180")} />
          </button>
        </div>
      ) : null}
    </section>
  );
}
