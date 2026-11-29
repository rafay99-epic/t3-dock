// Ports T3 web components/chat/ProposedPlanCard.tsx (+ shared/proposedPlanText.ts, proposedPlan.ts):
// a Plan badge and title, the plan as markdown, collapsed past 900 characters or 20 lines with
// "Expand plan". The actions menu keeps copy and download; "Save to workspace" writes files, so
// it is left to T3 web. Markdown is a plain react-markdown render until ChatMarkdown is ported.
import { useEffect, useRef, useState } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { EllipsisIcon } from "lucide-react";
import { cn } from "../../lib/cn.ts";
import { buttonClass, SECONDARY_BADGE_CLASS } from "./ui.ts";

const HEADING = /^\s{0,3}#{1,6}\s+(.+)$/;

function proposedPlanTitle(planMarkdown: string): string | null {
  const heading = planMarkdown.match(new RegExp(HEADING.source, "m"))?.[1]?.trim();
  return heading && heading.length > 0 ? heading : null;
}

function stripDisplayedPlanMarkdown(planMarkdown: string): string {
  const lines = planMarkdown.trimEnd().split(/\r?\n/);
  let start = lines[0] && /^\s{0,3}#{1,6}\s+/.test(lines[0]) ? 1 : 0;
  while (lines[start]?.trim().length === 0) start += 1;
  if (lines[start]?.match(HEADING)?.[1]?.trim().toLowerCase() === "summary") {
    start += 1;
    while (lines[start]?.trim().length === 0) start += 1;
  }
  return lines.slice(start).join("\n");
}

function buildCollapsedProposedPlanPreviewMarkdown(planMarkdown: string, maxLines: number): string {
  const lines = stripDisplayedPlanMarkdown(planMarkdown)
    .trimEnd()
    .split(/\r?\n/)
    .map((line) => line.trimEnd());
  const previewLines: string[] = [];
  let visibleLineCount = 0;
  let hasMoreContent = false;
  for (const line of lines) {
    const isVisibleLine = line.trim().length > 0;
    if (isVisibleLine && visibleLineCount >= maxLines) {
      hasMoreContent = true;
      break;
    }
    previewLines.push(line);
    if (isVisibleLine) visibleLineCount += 1;
  }
  while (previewLines.length > 0 && previewLines.at(-1)?.trim().length === 0) previewLines.pop();
  if (previewLines.length === 0) return proposedPlanTitle(planMarkdown) ?? "Plan preview unavailable.";
  if (hasMoreContent) previewLines.push("", "...");
  return previewLines.join("\n");
}

function buildProposedPlanMarkdownFilename(planMarkdown: string): string {
  const segment = (proposedPlanTitle(planMarkdown) ?? "plan")
    .toLowerCase()
    .replace(/[`'".,!?()[\]{}]+/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${segment.length > 0 ? segment : "plan"}.md`;
}

// T3 renders plans with headingLevelOffset={3}: a plan's # is an h4.
const PLAN_COMPONENTS: Components = {
  h1: ({ node: _node, ...props }) => <h4 {...props} />,
  h2: ({ node: _node, ...props }) => <h5 {...props} />,
  h3: ({ node: _node, ...props }) => <h6 {...props} />,
  h4: ({ node: _node, ...props }) => <h6 {...props} />,
  h5: ({ node: _node, ...props }) => <h6 {...props} />,
  a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
};

function PlanMarkdown({ text }: { text: string }) {
  return (
    <div className="chat-markdown w-full min-w-0 [overflow-wrap:anywhere] [word-break:break-word] text-sm leading-relaxed text-foreground/[calc(90%+var(--appearance-contrast-boost)/10)]">
      <Markdown remarkPlugins={[remarkGfm]} components={PLAN_COMPONENTS}>
        {text}
      </Markdown>
    </div>
  );
}

function PlanActionsMenu({ planMarkdown }: { planMarkdown: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const contents = `${planMarkdown.trimEnd()}\n`;
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  const itemClass = "flex w-full cursor-pointer items-center rounded-sm px-2 py-1 text-left text-sm text-foreground hover:bg-accent";
  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label="Plan actions"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={buttonClass("xs", "outline", "size-7 px-0 sm:size-6")}
      >
        <EllipsisIcon aria-hidden="true" className="size-4" />
      </button>
      {open ? (
        <div role="menu" className="absolute end-0 top-full z-50 mt-1 min-w-40 rounded-lg border bg-popover p-1 shadow-lg/5">
          <button
            type="button"
            role="menuitem"
            className={itemClass}
            onClick={async () => {
              await navigator.clipboard.writeText(contents);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            }}
          >
            {copied ? "Copied!" : "Copy to clipboard"}
          </button>
          <button
            type="button"
            role="menuitem"
            className={itemClass}
            onClick={() => {
              const url = URL.createObjectURL(new Blob([contents], { type: "text/markdown;charset=utf-8" }));
              const anchor = document.createElement("a");
              anchor.href = url;
              anchor.download = buildProposedPlanMarkdownFilename(planMarkdown);
              anchor.click();
              window.setTimeout(() => URL.revokeObjectURL(url), 0);
              setOpen(false);
            }}
          >
            Download as markdown
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function ProposedPlanCard({ planMarkdown }: { planMarkdown: string }) {
  const [expanded, setExpanded] = useState(false);
  const title = proposedPlanTitle(planMarkdown) ?? "Proposed plan";
  const canCollapse = planMarkdown.length > 900 || planMarkdown.split("\n").length > 20;
  const isCollapsed = canCollapse && !expanded;
  return (
    <div className="rounded-2xl border border-border/80 bg-card/70 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className={SECONDARY_BADGE_CLASS}>Plan</span>
          <h3 className="truncate text-sm font-medium text-foreground">{title}</h3>
        </div>
        <PlanActionsMenu planMarkdown={planMarkdown} />
      </div>
      <div className="mt-4">
        <div className={cn("relative", isCollapsed && "max-h-104 overflow-hidden")}>
          <PlanMarkdown text={isCollapsed ? buildCollapsedProposedPlanPreviewMarkdown(planMarkdown, 10) : stripDisplayedPlanMarkdown(planMarkdown)} />
          {isCollapsed ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-linear-to-t from-card/95 via-card/80 to-transparent" />
          ) : null}
        </div>
        {canCollapse ? (
          <div className="mt-4 flex justify-center">
            <button type="button" data-scroll-anchor-ignore className={buttonClass("sm", "outline")} onClick={() => setExpanded((value) => !value)}>
              {expanded ? "Collapse plan" : "Expand plan"}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
