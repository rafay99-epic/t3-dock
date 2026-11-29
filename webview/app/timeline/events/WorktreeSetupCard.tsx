// Ports T3 web components/chat/WorktreeSetupCard.tsx, read-only: the setup header, one row per
// stage with its detail and duration, the setup script's output tail, and Details. Cancel, Work
// locally and Open terminal act on the server, so they stay in T3 web. A running stage shows a
// static icon instead of T3's spinner and shimmer.
import { useEffect, useState } from "react";
import { worktreeSetupStageLabel, type WorktreeSetupSnapshot, type WorktreeSetupStage } from "@t3tools/contracts";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, CircleAlertIcon, CircleDashedIcon, CircleIcon, MinusIcon, XIcon } from "lucide-react";
import { cn } from "../../lib/cn.ts";
import { buttonClass } from "./ui.ts";
import { WorkLogRow } from "./WorkLogRow.tsx";

function elapsedMs(startedAt: string | null, endMs: number): number | null {
  if (!startedAt) return null;
  const start = Date.parse(startedAt);
  if (!Number.isFinite(start) || !Number.isFinite(endMs)) return null;
  return Math.max(0, endMs - start);
}

/** Mounted only while setup runs, so finished setups never tick. */
function LiveElapsed({ startedAt }: { startedAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const elapsed = elapsedMs(startedAt, now);
  return elapsed === null ? null : <>{formatDuration(elapsed)}</>;
}

function Elapsed({ startedAt, endedAt, live }: { startedAt: string | null; endedAt: string | null; live: boolean }) {
  if (!startedAt) return null;
  if (endedAt) {
    const elapsed = elapsedMs(startedAt, Date.parse(endedAt));
    return elapsed === null ? null : <>{formatDuration(elapsed)}</>;
  }
  return live ? <LiveElapsed startedAt={startedAt} /> : null;
}

function StageIcon({ status }: { status: WorktreeSetupStage["status"] }) {
  const className = "size-4 shrink-0 stroke-2";
  switch (status) {
    case "done":
      return <CheckIcon aria-hidden className={className} />;
    case "running":
      return <CircleDashedIcon aria-hidden className={className} />;
    case "failed":
      return <XIcon aria-hidden className={className} />;
    case "warning":
      return <CircleAlertIcon aria-hidden className={className} />;
    case "skipped":
      return <MinusIcon aria-hidden className={className} />;
    case "pending":
      return <CircleIcon aria-hidden className={className} />;
  }
}

function stageRowClassName(status: WorktreeSetupStage["status"]): string {
  switch (status) {
    case "failed":
      return "text-destructive-foreground";
    case "warning":
      return "text-warning-foreground";
    case "pending":
      return "text-secondary-label opacity-40";
    case "running":
    case "skipped":
    case "done":
      return "text-secondary-label";
  }
}

function headerLabel(snapshot: WorktreeSetupSnapshot): string {
  switch (snapshot.phase) {
    case "running":
      return "Setting up worktree…";
    case "done":
      return snapshot.stages.some((stage) => stage.status === "failed") ? "Worktree ready, setup script failed" : "Worktree ready";
    case "failed":
      return "Worktree setup failed";
    case "cancelled":
      return "Worktree setup cancelled";
  }
}

function SetupHeaderRow({ snapshot }: { snapshot: WorktreeSetupSnapshot }) {
  const finishedWithFailedStage = snapshot.phase === "done" && snapshot.stages.some((stage) => stage.status === "failed");
  const tone = snapshot.phase === "failed" ? "text-destructive-foreground" : finishedWithFailedStage ? "text-warning-foreground" : "text-muted-foreground";
  return (
    <div className="border-b border-border/60 pb-2 pt-1">
      <div className={cn("flex h-6 min-w-0 items-baseline gap-2 px-1 text-sm leading-relaxed tabular-nums", tone)}>
        <span className="relative min-w-0 shrink overflow-hidden whitespace-nowrap">
          <span className="block truncate">{headerLabel(snapshot)}</span>
        </span>
        <span className="ml-auto shrink-0 text-xs text-muted-foreground empty:hidden">
          <Elapsed startedAt={snapshot.startedAt} endedAt={snapshot.endedAt} live={snapshot.phase === "running"} />
        </span>
      </div>
    </div>
  );
}

function StageRow({ stage, setupRunning, setupEndedAt, scriptName }: { stage: WorktreeSetupStage; setupRunning: boolean; setupEndedAt: string | null; scriptName: string | null }) {
  const label = stage.id === "setup-script" && scriptName ? scriptName : worktreeSetupStageLabel(stage.id);
  const trailing =
    stage.status === "pending"
      ? null
      : stage.status === "skipped"
        ? (stage.detail ?? "skipped")
        : stage.id === "checkout" && stage.status === "running" && stage.percent !== null
          ? `${stage.percent}%`
          : stage.detail;
  return (
    <WorkLogRow
      data-worktree-setup-stage={stage.id}
      data-worktree-setup-status={stage.status}
      icon={
        <span className={cn("text-icon-muted", stage.status === "pending" && "opacity-40")}>
          <StageIcon status={stage.status} />
        </span>
      }
      label={<span className={cn("relative block truncate", stageRowClassName(stage.status))}>{label}</span>}
      trailing={
        <>
          {trailing ? <span className="max-w-1/2 min-w-0 truncate text-xs text-muted-foreground tabular-nums">{trailing}</span> : null}
          {stage.status !== "skipped" && stage.status !== "pending" ? (
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums empty:hidden">
              {/* A stage interrupted by the setup ending stops with it. */}
              <Elapsed startedAt={stage.startedAt} endedAt={stage.endedAt ?? setupEndedAt} live={setupRunning} />
            </span>
          ) : null}
        </>
      }
    />
  );
}

const OUTPUT_TAIL_LINES = 4;
const OUTPUT_TAIL_SLOTS = Array.from({ length: OUTPUT_TAIL_LINES }, (_, slot) => slot);

function OutputTail({ lines, failed }: { lines: ReadonlyArray<string>; failed: boolean }) {
  return (
    <pre
      className={cn(
        "mb-1 ml-8 overflow-hidden rounded-md border px-2.5 py-1.5 font-mono text-2xs leading-relaxed select-text",
        failed ? "border-destructive/20 bg-error-surface text-destructive-foreground" : "border-border bg-code text-muted-foreground",
      )}
    >
      {OUTPUT_TAIL_SLOTS.map((slot) => {
        const line = lines[lines.length - OUTPUT_TAIL_LINES + slot] ?? "";
        return (
          <div key={slot} className="truncate whitespace-pre">
            {line.length === 0 ? " " : line}
          </div>
        );
      })}
    </pre>
  );
}

function SetupDetails({ snapshot }: { snapshot: WorktreeSetupSnapshot }) {
  const rows: ReadonlyArray<readonly [string, string | null | undefined]> = [
    ["Branch", snapshot.branch],
    ["Base", snapshot.baseRef],
    ["Path", snapshot.worktreePath],
    ["Setup", snapshot.setupScript?.command],
  ];
  return (
    <dl className="mt-1 mb-1.5 ml-8 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
      {rows.map(([label, value]) =>
        value ? (
          <div key={label} className="contents">
            <dt className="text-foreground/80">{label}</dt>
            <dd className="min-w-0 truncate font-mono" title={value}>
              {value}
            </dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}

function CollapsedSummaryRow({ snapshot }: { snapshot: WorktreeSetupSnapshot }) {
  const status: WorktreeSetupStage["status"] =
    snapshot.phase === "failed" || snapshot.phase === "cancelled"
      ? "failed"
      : snapshot.stages.some((stage) => stage.id === "setup-script" && stage.status === "failed")
        ? "failed"
        : "done";
  return (
    <WorkLogRow
      data-worktree-setup-stage="summary"
      data-worktree-setup-status={status}
      icon={
        <span className="text-icon-muted">
          <StageIcon status={status} />
        </span>
      }
      label={<span className={stageRowClassName(status)}>{headerLabel(snapshot)}</span>}
      trailing={
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums empty:hidden">
          <Elapsed startedAt={snapshot.startedAt} endedAt={snapshot.endedAt} live={false} />
        </span>
      }
    />
  );
}

export function WorktreeSetupCard({ snapshot, embedded }: { snapshot: WorktreeSetupSnapshot; embedded: boolean }) {
  const running = snapshot.phase === "running";
  const [detailsOpen, setDetailsOpen] = useState(false);
  const setupStage = snapshot.stages.find((stage) => stage.id === "setup-script");
  const collapsed = embedded && !running;
  const showHeader = !embedded && !running && snapshot.phase !== "done";
  const showTail = setupStage !== undefined && (setupStage.status === "failed" || (setupStage.status === "running" && setupStage.tail.length > 0));
  return (
    <section aria-label="Worktree setup" data-worktree-setup-phase={snapshot.phase}>
      {showHeader ? <SetupHeaderRow snapshot={snapshot} /> : null}
      {collapsed ? (
        <CollapsedSummaryRow snapshot={snapshot} />
      ) : (
        <div className={showHeader ? "pt-1.5" : undefined}>
          {snapshot.stages.map((stage) => (
            <div key={stage.id}>
              <StageRow stage={stage} setupRunning={running} setupEndedAt={snapshot.endedAt} scriptName={snapshot.setupScript?.name ?? null} />
              {stage.id === "setup-script" && showTail ? <OutputTail lines={stage.tail} failed={stage.status === "failed"} /> : null}
            </div>
          ))}
        </div>
      )}
      {snapshot.phase === "failed" && snapshot.error ? <p className="mt-1 ml-8 text-xs text-muted-foreground">{snapshot.error}</p> : null}
      <div className="mt-0.5 ml-[calc(--spacing(6)+2px-(--spacing(2)-1px))] flex flex-wrap items-center gap-0.5">
        <button type="button" aria-expanded={detailsOpen} onClick={() => setDetailsOpen((open) => !open)} className={buttonClass("xs", "ghost-muted")}>
          {detailsOpen ? <ChevronDownIcon aria-hidden /> : <ChevronRightIcon aria-hidden />}
          Details
        </button>
      </div>
      {detailsOpen ? <SetupDetails snapshot={snapshot} /> : null}
    </section>
  );
}
