// T3 web's ChatMarkdown (components/ChatMarkdown.tsx) on react-markdown + remark-gfm: the same root
// classes (`chat-markdown`, styled by T3's vendored index.css) and the same per-element choices:
// file links and file-path inline code become file chips that open in the editor, web links open
// externally, fenced code gets T3's code block frame, tables get T3's table wrapper, headings keep
// T3's aria-level offset. Not ported: Shiki highlighting, Mermaid, math, GitHub alerts, PR/issue
// previews, skill and model chips, citations.
import type { Element, ElementContent } from "hast";
import { createContext, memo, use, useMemo, type ComponentProps, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import ReactMarkdown, { type Components, type ExtraProps, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import { parseFileUrlHref } from "@t3tools/shared/fileLinks";
import { isMarkdownFileLinkLabel, isWindowsDrivePathHref, normalizeMarkdownLinkDestination } from "@t3tools/shared/markdownLinks";
import { parseComposerContextHref } from "@t3tools/shared/composerContextReferences";
import { cn } from "../lib/cn.ts";
import { ContextChip, ContextChipLabel, EntryIcon } from "./ContextChip.tsx";
import {
  fileLinkChipLabel,
  fileLinkParentSuffixes,
  resolveFileLinkMeta,
  resolveInlineCodeFileLinkMeta,
  type FileLinkMeta,
} from "./fileLinks.ts";
import { extractFenceLanguage, extractFenceTitle, MarkdownCodeBlock } from "./MarkdownCodeBlock.tsx";
import { MarkdownTable } from "./MarkdownTable.tsx";

/** A `t3-context://` link in a user message: an attached image, file, mention and so on. */
export interface ChatMarkdownContextReference {
  readonly kind: string;
  readonly contextId: string;
  readonly label: string;
}

interface ChatMarkdownState {
  readonly cwd: string | undefined;
  readonly onOpenFile: ((path: string, line?: number) => void) | undefined;
  readonly suffixes: ReadonlyMap<string, string>;
  readonly headingLevelOffset: number;
  readonly renderContextReference: ((reference: ChatMarkdownContextReference) => ReactNode) | undefined;
}

const ChatMarkdownContext = createContext<ChatMarkdownState>({
  cwd: undefined,
  onOpenFile: undefined,
  suffixes: new Map(),
  headingLevelOffset: 0,
  renderContextReference: undefined,
});

// --- remark: soft line breaks as <br>, T3's `lineBreaks` (remark-breaks) for user messages.

interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
}

function splitLineBreaks(node: MdNode): void {
  if (!node.children) return;
  node.children = node.children.flatMap((child): MdNode[] => {
    if (child.type !== "text" || !child.value?.includes("\n")) {
      splitLineBreaks(child);
      return [child];
    }
    return child.value.split(/\r?\n/).flatMap((part, index) => (index === 0 ? [{ type: "text", value: part }] : [{ type: "break" }, { type: "text", value: part }]));
  });
}

function remarkLineBreaks() {
  return (tree: MdNode) => splitLineBreaks(tree);
}

const PLUGINS: NonNullable<Options["remarkPlugins"]> = [remarkGfm];
const PLUGINS_WITH_BREAKS: NonNullable<Options["remarkPlugins"]> = [remarkGfm, remarkLineBreaks];

// --- URLs: react-markdown's safe-protocol filter, letting file links and T3 context links through
// (ChatMarkdown's markdownUrlTransform).

const SAFE_PROTOCOL = /^(?:https?|ircs?|mailto|xmpp)$/i;

function urlTransform(href: string): string {
  if (parseComposerContextHref(href) || isWindowsDrivePathHref(href)) return href;
  const fileUrl = parseFileUrlHref(normalizeMarkdownLinkDestination(href));
  if (fileUrl) return `${fileUrl.path}${fileUrl.hash}`;
  const colon = href.indexOf(":");
  const before = (character: string) => {
    const at = href.indexOf(character);
    return at !== -1 && colon > at;
  };
  return colon === -1 || before("/") || before("?") || before("#") || SAFE_PROTOCOL.test(href.slice(0, colon)) ? href : "";
}

// --- hast helpers

function hastText(node: ElementContent | Element | undefined): string {
  if (!node) return "";
  if (node.type === "text") return node.value;
  if (node.type === "element") return node.children.map(hastText).join("");
  return "";
}

function codeChild(node: Element | undefined): Element | undefined {
  const child = node?.children.find((candidate): candidate is Element => candidate.type === "element" && candidate.tagName === "code");
  return child;
}

function classNameOf(node: Element): string | undefined {
  const value = node.properties.className;
  return Array.isArray(value) ? value.join(" ") : typeof value === "string" ? value : undefined;
}

/** ChatMarkdown orderedListGutterStyle: widens the marker gutter for multi-digit lists. */
function orderedListGutter(node: Element | undefined, start: number | undefined): string | undefined {
  let number = start ?? 1;
  let width = String(number).length;
  for (const child of node?.children ?? []) {
    if (child.type !== "element" || child.tagName !== "li") continue;
    width = Math.max(width, String(number).length);
    number += 1;
  }
  return width <= 1 ? undefined : `${width + 2}ch`;
}

// --- file chips (MarkdownFileLink + FileTagChip)

function FileLinkChip({ meta, copyMarkdown }: { meta: FileLinkMeta; copyMarkdown: string }) {
  const { onOpenFile, suffixes } = use(ChatMarkdownContext);
  const open = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    onOpenFile?.(meta.filePath, meta.line);
  };
  return (
    <ContextChip
      as="a"
      kind="mention"
      dir="ltr"
      href={meta.targetPath}
      title={meta.targetPath}
      className="chat-markdown-file-link"
      data-markdown-copy={copyMarkdown}
      onClick={open}
    >
      <EntryIcon path={meta.filePath} />
      <ContextChipLabel>{fileLinkChipLabel(meta, suffixes)}</ContextChipLabel>
    </ContextChip>
  );
}

// --- element components

type Props<Tag extends keyof React.JSX.IntrinsicElements> = ComponentProps<Tag> & ExtraProps;

function headingComponent(level: 1 | 2 | 3 | 4 | 5 | 6) {
  const Tag = `h${level}` as const;
  return function MarkdownHeading({ node: _node, ...props }: Props<typeof Tag>) {
    const { headingLevelOffset } = use(ChatMarkdownContext);
    return <Tag {...props} aria-level={headingLevelOffset > 0 ? Math.min(level + headingLevelOffset, 6) : undefined} />;
  };
}

function MarkdownAnchor({ node, href, children, title: _title, ...props }: Props<"a">) {
  const { cwd, renderContextReference } = use(ChatMarkdownContext);
  const label = hastText(node);
  const contextReference = href ? parseComposerContextHref(href) : null;
  if (contextReference) {
    const reference = { ...contextReference, label: label || contextReference.contextId };
    return renderContextReference ? renderContextReference(reference) : <span>{reference.label}</span>;
  }
  const meta = href ? resolveFileLinkMeta(href, cwd) : null;
  if (meta && href) {
    const copyMarkdown = `[${label.replace(/[\\[\]]/g, "\\$&")}](${href})`;
    const chip = <FileLinkChip meta={meta} copyMarkdown={copyMarkdown} />;
    return isMarkdownFileLinkLabel(label, href) ? (
      chip
    ) : (
      <span data-markdown-copy={copyMarkdown}>
        <span className="whitespace-normal">{children} </span>
        {chip}
      </span>
    );
  }
  const sameDocument = href?.startsWith("#") ?? false;
  return (
    <a
      {...props}
      href={href}
      title={href}
      data-markdown-image-link={label.trim() === "" || undefined}
      target={sameDocument ? undefined : "_blank"}
      rel={sameDocument ? undefined : "noopener noreferrer"}
    >
      {children}
    </a>
  );
}

function MarkdownImage({ node: _node, src, alt, title: _title, ...props }: Props<"img">) {
  const { renderContextReference } = use(ChatMarkdownContext);
  const contextReference = typeof src === "string" ? parseComposerContextHref(src) : null;
  if (contextReference) {
    const reference = { ...contextReference, label: alt || contextReference.contextId };
    return renderContextReference ? renderContextReference(reference) : <span>{reference.label}</span>;
  }
  return <img {...props} src={src} alt={alt ?? ""} loading="lazy" decoding="async" className="max-w-full rounded-md" />;
}

function MarkdownCode({ node, children, ...props }: Props<"code">) {
  const { cwd } = use(ChatMarkdownContext);
  // Fenced code renders through `pre`; this is inline code.
  const text = hastText(node);
  const meta = resolveInlineCodeFileLinkMeta(text, cwd);
  if (meta) return <FileLinkChip meta={meta} copyMarkdown={`\`${text}\``} />;
  return <code {...props}>{children}</code>;
}

function MarkdownPre({ node, children, ...props }: Props<"pre">) {
  const code = codeChild(node);
  if (!code) return <pre {...props}>{children}</pre>;
  const meta = code.data && "meta" in code.data && typeof code.data.meta === "string" ? code.data.meta : undefined;
  return <MarkdownCodeBlock code={hastText(code)} language={extractFenceLanguage(classNameOf(code))} fenceTitle={extractFenceTitle(meta?.trim())} />;
}

function MarkdownOrderedList({ node, start, style, ...props }: Props<"ol">) {
  const gutter = orderedListGutter(node, start);
  const gutterStyle: CSSProperties & Record<"--list-gutter", string> | undefined = gutter ? { ...style, "--list-gutter": gutter } : undefined;
  return <ol {...props} start={start} style={gutterStyle ?? style} />;
}

function MarkdownListItem({ node, ...props }: Props<"li">) {
  return <li {...props} data-list-item-offset={String(props.className ?? "").includes("task-list-item") ? node?.position?.start.offset : undefined} />;
}

function MarkdownInput({ node: _node, type, checked, ...props }: Props<"input">) {
  return <input {...props} type={type} checked={type === "checkbox" ? checked === true : checked} readOnly={type === "checkbox"} />;
}

function MarkdownTableElement({ node: _node, ...props }: Props<"table">) {
  return <MarkdownTable {...props} />;
}

const COMPONENTS: Components = {
  h1: headingComponent(1),
  h2: headingComponent(2),
  h3: headingComponent(3),
  h4: headingComponent(4),
  h5: headingComponent(5),
  h6: headingComponent(6),
  a: MarkdownAnchor,
  img: MarkdownImage,
  code: MarkdownCode,
  pre: MarkdownPre,
  ol: MarkdownOrderedList,
  li: MarkdownListItem,
  input: MarkdownInput,
  table: MarkdownTableElement,
};

export interface ChatMarkdownProps {
  readonly text: string;
  readonly className?: string;
  /** Relative file links resolve against this folder. */
  readonly cwd: string | undefined;
  readonly onOpenFile?: (path: string, line?: number) => void;
  /** Single newlines become line breaks, as in user messages. */
  readonly lineBreaks?: boolean;
  /** T3's MESSAGE_HEADING_LEVEL offset, so message headings nest under the row heading. */
  readonly headingLevelOffset?: number;
  readonly renderContextReference?: (reference: ChatMarkdownContextReference) => ReactNode;
}

function ChatMarkdown({ text, className, cwd, onOpenFile, lineBreaks = false, headingLevelOffset = 0, renderContextReference }: ChatMarkdownProps) {
  const state = useMemo<ChatMarkdownState>(
    () => ({ cwd, onOpenFile, suffixes: fileLinkParentSuffixes(text, cwd), headingLevelOffset, renderContextReference }),
    [cwd, onOpenFile, text, headingLevelOffset, renderContextReference],
  );
  return (
    <div
      className={cn(
        "chat-markdown w-full min-w-0 [overflow-wrap:anywhere] [word-break:break-word]",
        "text-sm leading-relaxed text-foreground/[calc(90%+var(--appearance-contrast-boost)/10)]",
        className,
      )}
    >
      <ChatMarkdownContext value={state}>
        <ReactMarkdown remarkPlugins={lineBreaks ? PLUGINS_WITH_BREAKS : PLUGINS} components={COMPONENTS} urlTransform={urlTransform}>
          {text}
        </ReactMarkdown>
      </ChatMarkdownContext>
    </div>
  );
}

export default memo(ChatMarkdown);
