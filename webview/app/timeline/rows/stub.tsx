// Placeholder for a row kind that hasn't been ported from T3 web yet.
export function RowStub({ kind, text }: { kind: string; text?: string }) {
  return (
    <div className="px-1 py-0.5 font-mono text-muted-foreground text-xs">
      [{kind}] {text}
    </div>
  );
}
