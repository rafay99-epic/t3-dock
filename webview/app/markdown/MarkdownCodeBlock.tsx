// T3 web's fenced code block (components/chat/MarkdownCodeBlock.tsx, MarkdownCodeBlockFrame): header
// with the language (or fence title) and wrap + copy actions, then the code. T3 highlights with Shiki;
// this client shows the code plain in the same frame.
import { CheckIcon, CopyIcon, WrapTextIcon } from "lucide-react";
import { useState } from "react";
import { Button, useCopyToClipboard } from "../timeline/messages/ui.tsx";

const CODE_FENCE_LANGUAGE_REGEX = /(?:^|\s)language-([^\s]+)/;
const FENCE_TITLE_ATTR_REGEX = /(?:^|\s)(?:title|file(?:name)?)=(?:"([^"]+)"|'([^']+)'|(\S+))/i;
const FENCE_FILENAME_TOKEN_REGEX = /^[\w@][\w@./-]*\.[A-Za-z0-9]+$/;

/** MarkdownCodeBlock.logic.ts extractFenceLanguage: `language-ts` -> "ts", none -> "text". */
export function extractFenceLanguage(className: string | undefined): string {
  const language = className?.match(CODE_FENCE_LANGUAGE_REGEX)?.[1] ?? "text";
  return language === "gitignore" ? "ini" : language;
}

/** MarkdownCodeBlock.logic.ts extractFenceTitle: ```ts title="a.ts" or ```ts a.ts. */
export function extractFenceTitle(meta: string | undefined): string | null {
  if (!meta) return null;
  const attr = FENCE_TITLE_ATTR_REGEX.exec(meta);
  const title = attr?.[1] ?? attr?.[2] ?? attr?.[3];
  if (title) return title;
  return meta.split(/\s+/).find((candidate) => FENCE_FILENAME_TOKEN_REGEX.test(candidate)) ?? null;
}

export function MarkdownCodeBlock({ code, language, fenceTitle }: { code: string; language: string; fenceTitle: string | null }) {
  const { copyToClipboard, isCopied: copied } = useCopyToClipboard(1200);
  // T3's wordWrap setting defaults on.
  const [wrapped, setWrapped] = useState(true);
  const wrapLabel = wrapped ? "Disable line wrap" : "Wrap lines";
  const copyLabel = copied ? "Copied" : "Copy code";
  const text = code.endsWith("\n") ? code.slice(0, -1) : code;

  return (
    <div
      dir="ltr"
      className="chat-markdown-codeblock my-[0.65rem] text-start overflow-hidden rounded-lg border border-border/70 bg-secondary leading-snug dark:border-transparent dark:bg-input/32"
      data-language={language}
      data-wrap={wrapped ? "true" : "false"}
    >
      <div data-thread-find-ignore="" className="chat-markdown-codeblock-header flex items-center justify-between gap-2 pt-1.5 pr-1.5 pb-0 pl-3 select-none">
        <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-2xs">
          <span className="truncate">{fenceTitle ?? language}</span>
        </span>
        <span className="flex items-center gap-0.5" role="toolbar" aria-label="Code block actions">
          <Button
            variant={wrapped ? "secondary" : "ghost-muted"}
            size="icon-xs"
            aria-pressed={wrapped}
            onClick={() => setWrapped(!wrapped)}
            aria-label={wrapLabel}
            title={wrapLabel}
          >
            <WrapTextIcon className="size-3" />
          </Button>
          <Button variant="ghost-muted" size="icon-xs" onClick={() => copyToClipboard(text)} aria-label={copyLabel} title={copyLabel}>
            {copied ? <CheckIcon className="size-3" /> : <CopyIcon className="size-3" />}
          </Button>
        </span>
      </div>
      <div className="chat-markdown-shiki">
        <pre>
          <code className={`language-${language}`}>{text}</code>
        </pre>
      </div>
    </div>
  );
}
