// T3 web's inline context chip (components/ContextChip.tsx): colored icon + label, used for file links
// in markdown and for context references in user messages. Same classes; the accent tokens T3's theme
// sets from JS (lib/contextChipAccents.ts) get a fallback here in case the tab has not set them.
import { FileIcon, FolderIcon, ImageIcon, type LucideIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { EXTENSIONLESS_FILE_NAMES } from "@t3tools/shared/markdownLinks";
import { fileBasename } from "@t3tools/shared/path";
import { cn } from "../lib/cn.ts";

const CONTEXT_CHIP_CLASS_NAME =
  "inline-flex max-w-full items-center gap-[0.2em] font-medium leading-[normal] text-(--context-chip-ink) [--context-chip-ink:var(--context-chip-message-ink,var(--context-chip-accent))] [--document-icon-stroke:var(--context-chip-ink)] [&_svg]:block [&_svg]:size-[1em] [&_svg]:shrink-0 [&_svg]:self-center [button&,a&,[data-popup-open]&]:cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current rounded-sm disabled:cursor-default";

// Dark-theme lightness of T3's CONTEXT_CHIP_ACCENTS hues.
const ACCENTS = {
  neutral: "[--context-chip-accent:currentColor]",
  mention: "[--context-chip-accent:var(--context-chip-mention,oklch(0.72_0.11_215))]",
  file: "[--context-chip-accent:var(--context-chip-file,oklch(0.72_0.136_237))]",
  image: "[--context-chip-accent:var(--context-chip-image,oklch(0.72_0.136_237))]",
} as const;

export type ContextChipKind = keyof typeof ACCENTS;

type ChipElement = ({ as: "a" } & ComponentProps<"a">) | ({ as: "button" } & ComponentProps<"button">) | ({ as: "span" } & ComponentProps<"span">);

export function ContextChip({ kind, className, children, ...props }: ChipElement & { kind: ContextChipKind; children: ReactNode }) {
  const chipClassName = cn(CONTEXT_CHIP_CLASS_NAME, ACCENTS[kind], className);
  if (props.as === "a") {
    const { as: _as, ...rest } = props;
    return (
      <a data-slot="context-chip" className={chipClassName} {...rest}>
        {children}
      </a>
    );
  }
  if (props.as === "button") {
    const { as: _as, type = "button", ...rest } = props;
    return (
      <button data-slot="context-chip" type={type} className={chipClassName} {...rest}>
        {children}
      </button>
    );
  }
  const { as: _as, ...rest } = props;
  return (
    <span data-slot="context-chip" className={chipClassName} {...rest}>
      {children}
    </span>
  );
}

export function ContextChipLabel({ children }: { children: ReactNode }) {
  return (
    <span
      className="block min-w-0 self-baseline overflow-x-clip text-ellipsis whitespace-nowrap underline decoration-transparent decoration-1 underline-offset-[0.2em] transition-colors motion-reduce:transition-none [:is(button:enabled,a):hover>&]:decoration-current"
      data-slot="context-chip-label"
    >
      {children}
    </span>
  );
}

/**
 * Stands in for T3's Pierre file icons (PierreEntryIcon), which this client does not bundle: a folder
 * for paths that look like folders, else a file.
 */
export function EntryIcon({ path, kind, className }: { path: string; kind?: "file" | "directory" | "image"; className?: string }) {
  const name = fileBasename(path);
  const looksLikeFolder = path.endsWith("/") || (!name.includes(".") && !EXTENSIONLESS_FILE_NAMES.has(name));
  const Icon: LucideIcon = kind === "image" ? ImageIcon : (kind ?? (looksLikeFolder ? "directory" : "file")) === "directory" ? FolderIcon : FileIcon;
  return <Icon aria-hidden className={cn("text-muted-foreground", className)} />;
}
