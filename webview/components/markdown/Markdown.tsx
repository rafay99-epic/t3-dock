import { Children, isValidElement, memo, useEffect, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { send } from "../../bridge.ts";

const FILE_EXTENSIONS: ReadonlySet<string> = new Set(
  "ts tsx js mjs cjs json md css html py rs go java kt swift yml yaml toml sh txt lock env sql vue svelte".split(" "),
);

export function fileTarget(raw: string): { path: string; line?: number } | null {
  let text = raw.trim();
  if (text.startsWith("file://")) text = decodeURIComponent(text.slice("file://".length));
  if (/\s/.test(text) || /^[a-z][\w+.-]*:\/\//i.test(text)) return null;
  const absolute = text.startsWith("/") || /^[A-Za-z]:[\\/]/.test(text);
  if (!absolute && !/^(?:\.{1,2}\/)?[\w@.-]+(?:\/[\w@.-]+)*\.[A-Za-z]\w*(?:(?::\d+){1,2}|#L\d+(?:-L?\d+)?)?$/.test(text)) return null;
  const match = /^(.*?)(?:#L(\d+)(?:-L?\d+)?|:(\d+)(?::\d+)?)?$/.exec(text);
  const path = match?.[1] ?? text;
  const line = Number(match?.[2] ?? match?.[3] ?? Number.NaN);
  if (!/\.[\w]+$|\/[\w.-]+$/.test(path)) return null;
  if (!absolute && !path.includes("/") && !FILE_EXTENSIONS.has(path.slice(path.lastIndexOf(".") + 1).toLowerCase())) return null;
  return Number.isFinite(line) ? { path, line } : { path };
}

const openFile = (target: { path: string; line?: number }) => send({ type: "openFile", ...target });

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

const COPIED_MS = 1500;

function CodeBlock({ children }: { children?: ReactNode }) {
  const child = Children.toArray(children)[0];
  const className = isValidElement<{ className?: string }>(child) ? (child.props.className ?? "") : "";
  const language = /language-([\w-]+)/.exec(className)?.[1] ?? null;
  const text = textOf(children).replace(/\n$/, "");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div className="codeblock">
      <div className="codeblock-bar">
        <span className="codeblock-lang">{language ?? ""}</span>
        <button type="button" className="icon" title="Insert at cursor" aria-label="Insert code at cursor" onClick={() => send({ type: "insertAtCursor", text })}>
          <i className="codicon codicon-insert" />
        </button>
        <button
          type="button"
          className="icon"
          title={copied ? "Copied" : "Copy"}
          aria-label={copied ? "Copied" : "Copy code"}
          onClick={() => {
            send({ type: "copy", text });
            setCopied(true);
          }}
        >
          <i className={`codicon codicon-${copied ? "check" : "copy"}`} />
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  );
}

type Props = { readonly children?: ReactNode };

const components = {
  pre: ({ children }: Props) => <CodeBlock>{children}</CodeBlock>,
  code: ({ className, children }: Props & { readonly className?: string | undefined }) => {
    const text = textOf(children);
    const target = className ? null : fileTarget(text);
    if (!target) return <code className={className}>{children}</code>;
    return (
      <button type="button" className="file-link" title={`Open ${target.path}`} onClick={() => openFile(target)}>
        <code>{children}</code>
      </button>
    );
  },
  a: ({ href, children }: Props & { readonly href?: string | undefined }) => {
    const target = href ? fileTarget(href) : null;
    if (target) {
      return (
        <button type="button" className="file-anchor" title={`Open ${target.path}`} onClick={() => openFile(target)}>
          {children}
        </button>
      );
    }
    return (
      <a href={href} title={href}>
        {children}
        {href && /^https?:\/\//i.test(href) ? <i className="codicon codicon-link-external" aria-hidden /> : null}
      </a>
    );
  },
  input: ({ type, checked }: { readonly type?: string | undefined; readonly checked?: boolean | undefined }) =>
    type === "checkbox" ? (
      <>
        <i className={`codicon codicon-${checked ? "pass-filled" : "circle-large-outline"} task-icon${checked ? " done" : ""}`} aria-hidden />
        <span className="sr-only">{checked ? "Done: " : "To do: "}</span>
      </>
    ) : null,
  img: ({ src, alt }: { readonly src?: unknown; readonly alt?: string | undefined }) => (typeof src === "string" ? <a href={src}>{alt || src}</a> : <span>{alt}</span>),
} as const;

const plugins = [remarkGfm];

export const Markdown = memo(function Markdown({ text, className }: { text: string; className?: string }) {
  return (
    <div className={className ? `markdown ${className}` : "markdown"}>
      <ReactMarkdown remarkPlugins={plugins} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
