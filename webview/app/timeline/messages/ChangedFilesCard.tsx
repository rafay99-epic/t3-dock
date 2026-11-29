// T3 web's changed-files card under an assistant response: ChangedFilesTree.tsx (ChangedFilesCard,
// ChangedFilesGroupSection, ChangedFilesTree) fed the way TimelineAssistantRows.tsx's
// AssistantChangedFilesSection feeds it. Clicking a file opens it in the editor (T3 opens the turn
// diff there); "Open diff" and the right-click file menu are not ported yet.
import { ChevronRightIcon, ChevronsDownUpIcon, ChevronsUpDownIcon, FileDiffIcon, FolderClosedIcon, FolderGit2Icon, FolderIcon } from "lucide-react";
import { useState } from "react";
import type { OrchestrationV2CheckpointFileTotals, RunId } from "@t3tools/contracts";
import { checkpointFileTotals } from "@t3tools/client-runtime/state/thread-checkpoints";
import { changedFileTotals, turnChanges, turnHasChanges } from "@t3tools/client-runtime/state/thread-repositories";
import { resolvePathLinkTarget } from "@t3tools/shared/fileLinks";
import type { TurnDiffFileChange, TurnDiffSummary } from "~/types";
import { cn } from "../../lib/cn.ts";
import { useT3 } from "../../t3/client.ts";
import { useTimeline } from "../context.tsx";
import { EntryIcon } from "../../markdown/ContextChip.tsx";
import { DiffStatLabel, hasNonZeroStat } from "./DiffStatLabel.tsx";
import { buildTurnDiffTree, type TurnDiffTreeNode } from "./turnDiffTree.ts";
import { Button } from "./ui.tsx";

interface ChangedFilesGroup {
  readonly key: string;
  readonly name: string;
  readonly files: ReadonlyArray<TurnDiffFileChange>;
  readonly totals: OrchestrationV2CheckpointFileTotals;
  /** Folder the group's paths are relative to. */
  readonly cwd: string | undefined;
  readonly note?: string;
}

const ROW_CLASS_NAME =
  "group flex h-7 w-full cursor-pointer items-center gap-2 rounded-md py-1.5 pr-2 text-left transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background";

/** AssistantChangedFilesSection: nothing when the turn changed nothing. */
export function AssistantChangedFilesSection({ turnSummary }: { turnSummary: TurnDiffSummary | undefined }) {
  if (!turnSummary || !turnHasChanges(turnSummary)) return null;
  return <ChangedFilesCard turnSummary={turnSummary} />;
}

function ChangedFilesCard({ turnSummary }: { turnSummary: TurnDiffSummary }) {
  const { threadId, workspaceRoot, onOpenTurnDiff } = useTimeline();
  const runId = turnSummary.runId;
  const projectTitle = useT3((s) => {
    const projectId = s.shell.threads.get(threadId)?.projectId;
    return projectId ? s.shell.projects.get(projectId)?.title : undefined;
  });
  const [allDirectoriesExpanded, setAllDirectoriesExpanded] = useState(false);
  const files = turnSummary.files;
  const totals = turnChanges(turnSummary).totals;
  const repositories = turnSummary.repositories;
  const groups: ReadonlyArray<ChangedFilesGroup> | undefined =
    repositories === undefined
      ? undefined
      : [
          ...(files.length === 0
            ? []
            : [{ key: ".", name: projectTitle ?? "Project folder", files, totals: checkpointFileTotals(turnSummary), cwd: workspaceRoot }]),
          ...repositories.map((repository) => ({
            key: repository.scopeId,
            name: repository.name,
            files: repository.files,
            totals: changedFileTotals(repository),
            cwd: repository.cwd,
            ...(repository.baselineMissing ? { note: "This turn's changes in this repository cannot be listed." } : {}),
          })),
        ];
  const listedFiles = groups ? groups.flatMap((group) => group.files) : files;
  const hiddenFileCount = totals.count - listedFiles.length;
  const hasDirectories = listedFiles.some((file) => /[/\\]/.test(file.path));
  const expandLabel = allDirectoriesExpanded ? "Collapse all folders" : "Expand all folders";

  return (
    <div className="@container/changed-files mt-4 rounded-lg bg-secondary dark:bg-input/20" data-changed-files-state="tree">
      <div
        data-changed-files-header=""
        className="sticky top-2 z-10 flex items-center justify-between gap-2 rounded-t-lg bg-secondary px-3 py-2 dark:bg-background dark:bg-linear-to-b dark:from-input/20 dark:to-input/20"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-foreground">
          <span>
            {totals.count.toLocaleString()} {totals.count === 1 ? "changed file" : "changed files"}
          </span>
          {hasNonZeroStat(totals) && <DiffStatLabel additions={totals.additions} deletions={totals.deletions} layout="inline" className="text-xs leading-4" />}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {hasDirectories && (
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={expandLabel}
              title={expandLabel}
              data-scroll-anchor-ignore
              onClick={() => setAllDirectoriesExpanded(!allDirectoriesExpanded)}
            >
              {allDirectoriesExpanded ? <ChevronsDownUpIcon className="size-3" /> : <ChevronsUpDownIcon className="size-3" />}
            </Button>
          )}
          <Button size="xs" variant="ghost-muted" aria-label="Open diff" title="Open the full diff" onClick={() => onOpenTurnDiff(runId)}>
            <FileDiffIcon className="size-3" />
            <span className="hidden @[24rem]/changed-files:inline">Open diff</span>
          </Button>
        </div>
      </div>
      <div className="p-2">
        {groups ? (
          groups.map((group) => <ChangedFilesGroupSection key={group.key} group={group} runId={runId} allDirectoriesExpanded={allDirectoriesExpanded} />)
        ) : (
          <ChangedFilesTree key={String(allDirectoriesExpanded)} files={files} runId={runId} cwd={workspaceRoot} allDirectoriesExpanded={allDirectoriesExpanded} />
        )}
      </div>
      {hiddenFileCount > 0 && (
        <div className="px-3 pb-2 text-muted-foreground text-xs">
          {hiddenFileCount.toLocaleString()} {hiddenFileCount === 1 ? "more file in the full diff" : "more files in the full diff"}
        </div>
      )}
    </div>
  );
}

function ChangedFilesGroupSection({ group, runId, allDirectoriesExpanded }: { group: ChangedFilesGroup; runId: RunId; allDirectoriesExpanded: boolean }) {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <section data-changed-files-group={group.name}>
      <button type="button" data-scroll-anchor-ignore aria-expanded={!collapsed} className={cn(ROW_CLASS_NAME, "pl-2")} onClick={() => setCollapsed(!collapsed)}>
        <ChevronRightIcon
          aria-hidden="true"
          className={cn("size-3.5 shrink-0 text-muted-foreground/70 transition-transform group-hover:text-foreground/80", !collapsed && "rotate-90")}
        />
        <FolderGit2Icon className="size-3.5 shrink-0 text-muted-foreground/75" />
        <span className="truncate font-mono text-2xs text-foreground/90">{group.name}</span>
        {hasNonZeroStat(group.totals) && (
          <span className="ml-auto shrink-0 font-mono text-3xs tabular-nums">
            <DiffStatLabel additions={group.totals.additions} deletions={group.totals.deletions} />
          </span>
        )}
      </button>
      {collapsed ? null : group.note !== undefined ? (
        <p className="py-1.5 pr-2 pl-9.5 text-2xs text-muted-foreground">{group.note}</p>
      ) : (
        <ChangedFilesTree key={String(allDirectoriesExpanded)} files={group.files} runId={runId} cwd={group.cwd} baseDepth={1} allDirectoriesExpanded={allDirectoriesExpanded} />
      )}
    </section>
  );
}

interface ChangedFileRow {
  readonly node: TurnDiffTreeNode;
  readonly depth: number;
}

function collectExpandedRows(
  nodes: ReadonlyArray<TurnDiffTreeNode>,
  overrides: Readonly<Record<string, boolean>>,
  allDirectoriesExpanded: boolean,
  depth = 0,
  rows: ChangedFileRow[] = [],
): ChangedFileRow[] {
  for (const node of nodes) {
    rows.push({ node, depth });
    if (node.kind === "directory" && (overrides[node.path] ?? allDirectoriesExpanded)) {
      collectExpandedRows(node.children, overrides, allDirectoriesExpanded, depth + 1, rows);
    }
  }
  return rows;
}

function ChangedFilesTree({
  files,
  runId,
  cwd,
  baseDepth = 0,
  allDirectoriesExpanded,
}: {
  files: ReadonlyArray<TurnDiffFileChange>;
  runId: RunId;
  cwd: string | undefined;
  baseDepth?: number;
  allDirectoriesExpanded: boolean;
}) {
  const { onOpenTurnDiff } = useTimeline();
  // Remounted (keyed) when "expand all" flips, which resets these per-folder overrides like T3.
  const [overrides, setOverrides] = useState<Readonly<Record<string, boolean>>>({});
  const treeNodes = buildTurnDiffTree(files);
  const hasDirectoryNodes = treeNodes.some((node) => node.kind === "directory");
  const rows = collectExpandedRows(treeNodes, overrides, allDirectoriesExpanded);

  return (
    <div className="relative">
      {rows.map(({ node, depth }) => {
        const leftPadding = 8 + (baseDepth + depth) * 14;
        if (node.kind === "directory") {
          const isExpanded = overrides[node.path] ?? allDirectoriesExpanded;
          return (
            <div key={`dir:${node.path}`} data-changed-file-row={node.path}>
              <button
                type="button"
                data-scroll-anchor-ignore
                aria-expanded={isExpanded}
                className={ROW_CLASS_NAME}
                style={{ paddingLeft: `${leftPadding}px` }}
                onClick={() => setOverrides((current) => ({ ...current, [node.path]: !isExpanded }))}
              >
                <ChevronRightIcon
                  aria-hidden="true"
                  className={cn("size-3.5 shrink-0 text-muted-foreground/70 transition-transform group-hover:text-foreground/80", isExpanded && "rotate-90")}
                />
                {isExpanded ? <FolderIcon className="size-3.5 shrink-0 text-muted-foreground/75" /> : <FolderClosedIcon className="size-3.5 shrink-0 text-muted-foreground/75" />}
                <span className="truncate font-mono text-2xs text-muted-foreground/90 group-hover:text-foreground/90">{node.name}</span>
                {hasNonZeroStat(node.stat) && (
                  <span className="ml-auto shrink-0 font-mono text-3xs tabular-nums">
                    <DiffStatLabel additions={node.stat.additions} deletions={node.stat.deletions} />
                  </span>
                )}
              </button>
            </div>
          );
        }
        return (
          <div key={`file:${node.path}`} data-changed-file-row={node.path}>
            <button
              type="button"
              title={node.path}
              className={ROW_CLASS_NAME}
              style={{ paddingLeft: `${leftPadding}px` }}
              onClick={() => onOpenTurnDiff(runId, cwd ? resolvePathLinkTarget(node.path, cwd) : node.path)}
            >
              {hasDirectoryNodes || baseDepth + depth > 0 ? <span aria-hidden="true" className="size-3.5 shrink-0" /> : null}
              <EntryIcon path={node.path} kind="file" className="size-3.5 shrink-0 text-muted-foreground/70" />
              <span className="flex min-w-0 font-mono text-xs text-foreground/85 group-hover:text-foreground">
                <span className="truncate">{node.name}</span>
              </span>
              {node.stat && (
                <span className="ml-auto shrink-0 font-mono text-3xs tabular-nums">
                  <DiffStatLabel additions={node.stat.additions} deletions={node.stat.deletions} />
                </span>
              )}
            </button>
          </div>
        );
      })}
    </div>
  );
}
