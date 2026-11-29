// T3 web's markdown table (components/chat/MarkdownTable.tsx): the table in a sideways scroller, and a
// copy button under it whose menu copies the table as Markdown, CSV or HTML.
import { CheckIcon, CopyIcon } from "lucide-react";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Button, useCopyToClipboard } from "../timeline/messages/ui.tsx";

type TableCopyFormat = "markdown" | "csv" | "html";

function tableRows(table: HTMLTableElement): string[][] {
  return Array.from(table.rows, (row) => Array.from(row.cells, (cell) => (cell.textContent ?? "").trim()));
}

const SERIALIZERS: Record<TableCopyFormat, (table: HTMLTableElement) => string> = {
  markdown: (table) => {
    const [head = [], ...body] = tableRows(table);
    const line = (cells: string[]) => `| ${cells.map((cell) => cell.replaceAll("|", "\\|")).join(" | ")} |`;
    return [line(head), line(head.map(() => "---")), ...body.map(line)].join("\n");
  },
  csv: (table) =>
    tableRows(table)
      .map((cells) => cells.map((cell) => (/[",\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell)).join(","))
      .join("\n"),
  html: (table) => table.outerHTML,
};

const MENU_ITEMS: ReadonlyArray<{ format: TableCopyFormat; label: string }> = [
  { format: "markdown", label: "Copy as Markdown" },
  { format: "csv", label: "Copy as CSV" },
  { format: "html", label: "Copy as HTML" },
];

export function MarkdownTable({ children, ...props }: ComponentProps<"table">) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const { copyToClipboard, isCopied: copied } = useCopyToClipboard(1200);
  const copyLabel = copied ? "Copied" : "Copy table";

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !containerRef.current?.contains(event.target)) setMenuOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [menuOpen]);

  const handleCopy = (format: TableCopyFormat) => {
    setMenuOpen(false);
    const table = containerRef.current?.querySelector("table");
    if (table) copyToClipboard(SERIALIZERS[format](table));
  };

  return (
    <div ref={containerRef} className="chat-markdown-table-container">
      <div className="w-full max-w-full overflow-x-auto">
        <table {...props}>{children}</table>
      </div>
      {/* Stays within the row's px-1: the chat lane clips sideways overflow. */}
      <div className="relative mt-0.5 -mx-1 flex items-center justify-end select-none">
        <Button variant="ghost-muted" size="icon-xs" aria-label={copyLabel} title={copyLabel} aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
          {copied ? <CheckIcon className="size-3" /> : <CopyIcon className="size-3" />}
        </Button>
        {menuOpen ? (
          <div role="menu" className="absolute top-full right-0 z-50 mt-1 min-w-32 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg">
            {MENU_ITEMS.map(({ format, label }) => (
              <button
                key={format}
                type="button"
                role="menuitem"
                onClick={() => handleCopy(format)}
                className="flex w-full cursor-pointer items-center rounded-sm px-2 py-1 text-left text-sm hover:bg-accent hover:text-accent-foreground"
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
