// Decline / Approve / More for a pending approval. Ported from T3 web:
// components/chat/ComposerPendingApprovalActions.tsx, "inline" presentation only. The More menu is a
// plain popover with T3's menu classes (no base-ui), the option warning a native tooltip.
import type { ProviderApprovalDecision, ProviderApprovalOption, RuntimeRequestId } from "@t3tools/contracts";
import { TriangleAlertIcon } from "lucide-react";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { cn } from "../../lib/cn.ts";

const DEFAULT_APPROVAL_OPTIONS = [
  { decision: "cancel", label: "Cancel" },
  { decision: "decline", label: "Decline" },
  { decision: "acceptForSession", label: "Always allow this session" },
  { decision: "accept", label: "Approve" },
] satisfies ReadonlyArray<ProviderApprovalOption>;

// components/ui/button.tsx inlineButtonVariants.
export function InlineButton({ tone = "default", className, ...props }: ComponentProps<"button"> & { tone?: "default" | "muted" }) {
  return (
    <button
      type="button"
      data-slot="inline-button"
      {...props}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center gap-0.5 font-medium underline-offset-2 [text-align:var(--inline-button-text-align,center)] [white-space:var(--inline-button-white-space,nowrap)] hover:underline focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-64",
        tone === "muted" ? "text-muted-foreground hover:text-foreground" : "text-foreground",
        className,
      )}
    />
  );
}

export function ComposerPendingApprovalActions({
  requestId,
  isResponding,
  canRespond,
  disabled = false,
  options = DEFAULT_APPROVAL_OPTIONS,
  onRespondToApproval,
}: {
  requestId: RuntimeRequestId;
  isResponding: boolean;
  canRespond: boolean;
  disabled?: boolean;
  options?: ReadonlyArray<ProviderApprovalOption> | undefined;
  onRespondToApproval: (requestId: RuntimeRequestId, decision: ProviderApprovalDecision) => Promise<unknown>;
}) {
  const blocked = disabled || isResponding || !canRespond;
  const respond = (decision: ProviderApprovalDecision) => {
    if (!blocked) void onRespondToApproval(requestId, decision);
  };
  const primaryOptions = options.filter((option) => option.decision === "decline" || option.decision === "accept");
  const moreOptions = options.filter((option) => option.decision !== "decline" && option.decision !== "accept");

  return (
    <>
      {primaryOptions.map((option) => (
        <InlineButton
          key={option.decision}
          disabled={blocked}
          title={option.warning}
          aria-description={option.warning}
          tone={option.decision === "accept" ? "default" : "muted"}
          onClick={() => respond(option.decision)}
        >
          {option.warning ? <TriangleAlertIcon className="size-3 shrink-0" /> : null}
          <span className="whitespace-normal">{option.label}</span>
        </InlineButton>
      ))}
      {moreOptions.length > 0 ? <MoreMenu options={moreOptions} disabled={blocked} onPick={respond} /> : null}
    </>
  );
}

function MoreMenu({
  options,
  disabled,
  onPick,
}: {
  options: ReadonlyArray<ProviderApprovalOption>;
  disabled: boolean;
  onPick: (decision: ProviderApprovalDecision) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent | KeyboardEvent) => {
      const outside = event.target instanceof Node && !rootRef.current?.contains(event.target);
      if (event instanceof KeyboardEvent ? event.key === "Escape" : outside) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <span ref={rootRef} className="relative inline-flex">
      <InlineButton
        tone="muted"
        aria-label="More approval options"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
      >
        More
      </InlineButton>
      {open ? (
        <div
          role="menu"
          data-slot="menu-popup"
          className="dropdown-glass absolute end-0 bottom-full z-[130] mb-1 flex w-max min-w-0 max-w-[calc(100vw-2rem)] rounded-lg shadow-[0_16px_40px_-18px_rgb(0_0_0/55%)] outline-none dark:shadow-[0_18px_44px_-18px_rgb(0_0_0/80%)]"
        >
          <div className="w-full overflow-y-auto p-1">
            {options.map((option) => (
              <button
                key={option.decision}
                type="button"
                role="menuitem"
                data-slot="menu-item"
                disabled={disabled}
                title={option.warning}
                aria-description={option.warning}
                className="flex min-h-8 w-full cursor-pointer select-none items-center gap-2 rounded-sm px-2 py-1 text-start text-base text-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent disabled:pointer-events-none disabled:opacity-64 sm:min-h-7 sm:text-sm"
                onClick={() => {
                  setOpen(false);
                  onPick(option.decision);
                }}
              >
                {option.warning ? <TriangleAlertIcon className="size-3 text-warning" /> : null}
                <span className="min-w-0 whitespace-normal wrap-break-word">{option.label}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </span>
  );
}
