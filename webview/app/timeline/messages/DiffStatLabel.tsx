// T3 web's DiffStatLabel (components/chat/DiffStatLabel.tsx): green +additions, red -deletions.
import { memo } from "react";
import { cn } from "../../lib/cn.ts";

export function hasNonZeroStat(stat: { additions: number; deletions: number }): boolean {
  return stat.additions > 0 || stat.deletions > 0;
}

export function formatCompactDiffCount(value: number): string {
  const compact = (scaled: number, unit: string) => `${scaled < 10 ? scaled.toFixed(1).replace(/\.0$/, "") : Math.round(scaled)}${unit}`;
  if (value < 1000) return String(value);
  if (value < 999_500) return compact(value / 1000, "k");
  if (value < 999_500_000) return compact(value / 1_000_000, "m");
  return compact(value / 1_000_000_000, "b");
}

export const DiffStatLabel = memo(function DiffStatLabel({
  additions,
  deletions,
  className,
  layout = "aligned",
}: {
  additions: number;
  deletions: number;
  className?: string;
  layout?: "aligned" | "inline";
}) {
  return (
    <span
      role="group"
      aria-label={`${additions} additions, ${deletions} deletions`}
      className={cn(
        layout === "inline"
          ? "inline-flex items-center gap-1 tabular-nums align-middle"
          : "inline-grid grid-cols-[4ch_4ch] gap-2 text-right tabular-nums align-middle",
        className,
      )}
    >
      <span aria-hidden="true" className="font-mono text-diff-addition-foreground">
        +{formatCompactDiffCount(additions)}
      </span>
      <span aria-hidden="true" className="font-mono text-diff-deletion-foreground">
        -{formatCompactDiffCount(deletions)}
      </span>
    </span>
  );
});
