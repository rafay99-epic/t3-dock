// Which markdown links and inline code spans name files, and how their chips are labeled. The same
// rules as T3 web's markdown-links.ts (resolveMarkdownFileLinkMeta, resolveInlineCodeFileLinkMeta),
// built on the vendored @t3tools/shared helpers T3 uses.
import { buildFileLinkParentSuffixByPath, fileLinkLabel } from "@t3tools/shared/fileLinks";
import {
  extractInlineCodeSpans,
  extractMarkdownLinkHrefs,
  inlineCodeFilePathCandidate,
  resolveMarkdownFileLink,
} from "@t3tools/shared/markdownLinks";

export interface FileLinkMeta {
  /** Absolute (or as-written absolute) path, without the position. */
  readonly filePath: string;
  /** filePath with its `:line:column` suffix, what T3 puts in the chip's href. */
  readonly targetPath: string;
  readonly line?: number;
  readonly column?: number;
  readonly endLine?: number;
}

/** A markdown link's file, or null for web links. Relative paths need `cwd`. */
export function resolveFileLinkMeta(href: string, cwd: string | undefined): FileLinkMeta | null {
  const resolved = resolveMarkdownFileLink(href, cwd);
  if (!resolved) return null;
  const { path, line, column, endLine } = resolved.position;
  return {
    filePath: path,
    targetPath: resolved.targetPath,
    ...(line !== undefined ? { line } : {}),
    ...(column !== undefined ? { column } : {}),
    ...(endLine !== undefined ? { endLine } : {}),
  };
}

/** An inline code span that is a file path, like `src/app.ts:12`. */
export function resolveInlineCodeFileLinkMeta(codeText: string, cwd: string | undefined): FileLinkMeta | null {
  const candidate = inlineCodeFilePathCandidate(codeText);
  return candidate === null ? null : resolveFileLinkMeta(candidate, cwd);
}

/** Parent folders that tell same-named files in one message apart, keyed by path. */
export function fileLinkParentSuffixes(text: string, cwd: string | undefined): ReadonlyMap<string, string> {
  const paths = [
    ...extractMarkdownLinkHrefs(text).map((href) => resolveFileLinkMeta(href, cwd)),
    ...extractInlineCodeSpans(text).map((span) => resolveInlineCodeFileLinkMeta(span, cwd)),
  ].flatMap((meta) => (meta ? [meta.filePath] : []));
  return buildFileLinkParentSuffixByPath(paths);
}

/** The chip's text: basename, a parent suffix when needed, and the line. */
export function fileLinkChipLabel(meta: FileLinkMeta, suffixes: ReadonlyMap<string, string>): string {
  return fileLinkLabel(
    {
      path: meta.filePath,
      ...(meta.line !== undefined ? { line: meta.line } : {}),
      ...(meta.column !== undefined ? { column: meta.column } : {}),
      ...(meta.endLine !== undefined ? { endLine: meta.endLine } : {}),
    },
    suffixes,
  );
}
